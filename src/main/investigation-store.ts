/**
 * Durable investigation storage on disk: one JSON file per investigation in
 * `userData/investigations/<id>.json`, written atomically with mode 0600.
 *
 * Only already-redacted conversation history and non-secret triage metadata are persisted.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import type { ModelMessage } from 'ai'
import {
  INVESTIGATION_ID_PATTERN,
  summarizeInvestigation,
  type InvestigationRecord,
  type InvestigationStore,
  type InvestigationSummary
} from '../core/ports'

export const DEFAULT_INVESTIGATION_LIST_LIMIT = 50
const VALID_ROLES = new Set(['system', 'user', 'assistant', 'tool'])

export class JsonInvestigationStore implements InvestigationStore {
  private readonly root: string
  /** Serialises disk mutations so concurrent saves/deletes never interleave. */
  private queue: Promise<void> = Promise.resolve()

  constructor(dir: string) {
    this.root = resolve(dir)
  }

  async list(limit = DEFAULT_INVESTIGATION_LIST_LIMIT): Promise<InvestigationSummary[]> {
    await this.queue
    let names: string[]
    try {
      names = await readdir(this.root)
    } catch {
      return []
    }
    const records: InvestigationRecord[] = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const id = name.slice(0, -'.json'.length)
      if (!INVESTIGATION_ID_PATTERN.test(id)) continue
      const parsed = await this.readFileSafe(this.pathFor(id))
      if (parsed && parsed.id === id) records.push(parsed)
    }
    return records
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.id.localeCompare(a.id))
      .slice(0, Math.max(0, limit))
      .map(summarizeInvestigation)
  }

  async get(id: string): Promise<InvestigationRecord | undefined> {
    if (!INVESTIGATION_ID_PATTERN.test(id)) return undefined
    await this.queue
    const parsed = await this.readFileSafe(this.pathFor(id))
    return parsed && parsed.id === id ? parsed : undefined
  }

  save(record: InvestigationRecord): Promise<void> {
    if (!INVESTIGATION_ID_PATTERN.test(record.id)) {
      return Promise.reject(new Error(`Invalid investigation id: ${record.id}`))
    }
    const target = this.pathFor(record.id)
    const snapshot = JSON.stringify(record, null, 2)
    const next = this.queue.then(async () => {
      await mkdir(this.root, { recursive: true, mode: 0o700 })
      const temp = `${target}.${randomUUID()}.tmp`
      try {
        await writeFile(temp, snapshot, { mode: 0o600 })
        await rename(temp, target)
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined)
        throw error
      }
    })
    this.queue = next.catch(() => undefined)
    return next
  }

  delete(id: string): Promise<void> {
    if (!INVESTIGATION_ID_PATTERN.test(id)) return Promise.resolve()
    const target = this.pathFor(id)
    const next = this.queue.then(async () => {
      await rm(target, { force: true })
    })
    this.queue = next.catch(() => undefined)
    return next
  }

  private pathFor(id: string): string {
    const file = resolve(this.root, `${id}.json`)
    if (!file.startsWith(`${this.root}${sep}`)) {
      throw new Error(`Investigation path escaped storage directory: ${id}`)
    }
    return file
  }

  private async readFileSafe(file: string): Promise<InvestigationRecord | undefined> {
    try {
      const raw = await readFile(file, 'utf8')
      return parseRecord(JSON.parse(raw))
    } catch {
      return undefined
    }
  }
}

function parseRecord(value: unknown): InvestigationRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const obj = value as Record<string, unknown>
  if (
    typeof obj['id'] !== 'string' ||
    !INVESTIGATION_ID_PATTERN.test(obj['id']) ||
    typeof obj['title'] !== 'string' ||
    typeof obj['createdAt'] !== 'string' ||
    Number.isNaN(Date.parse(obj['createdAt'])) ||
    typeof obj['updatedAt'] !== 'string' ||
    Number.isNaN(Date.parse(obj['updatedAt'])) ||
    !Array.isArray(obj['messages'])
  ) {
    return undefined
  }
  const messages = obj['messages'].filter(isModelMessage)
  return {
    id: obj['id'],
    title: obj['title'],
    createdAt: obj['createdAt'],
    updatedAt: obj['updatedAt'],
    sentryIssue: typeof obj['sentryIssue'] === 'string' ? obj['sentryIssue'] : null,
    repo: typeof obj['repo'] === 'string' ? obj['repo'] : null,
    model: typeof obj['model'] === 'string' ? obj['model'] : null,
    redactedCount:
      typeof obj['redactedCount'] === 'number' &&
      Number.isFinite(obj['redactedCount']) &&
      obj['redactedCount'] >= 0
        ? Math.floor(obj['redactedCount'])
        : 0,
    redactedLabels: stringArray(obj['redactedLabels']),
    untrustedSources: stringArray(obj['untrustedSources']),
    messageCount:
      typeof obj['messageCount'] === 'number' && Number.isFinite(obj['messageCount'])
        ? Math.max(0, Math.floor(obj['messageCount']))
        : messages.length,
    messages
  }
}

function isModelMessage(value: unknown): value is ModelMessage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const role = (value as Record<string, unknown>)['role']
  return typeof role === 'string' && VALID_ROLES.has(role) && 'content' in value
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}
