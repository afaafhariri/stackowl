/**
 * What the core needs from its host. The Electron main process provides the implementations;
 * tests use the fakes in `testing.ts`.
 */
import type { ModelMessage } from 'ai'
import type { JsonValue } from './json'

/** Encrypted key/value storage for credentials. Values never reach logs or the model. */
export interface SecretStore {
  get(key: string): Promise<string | undefined>
  set(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
}

/** Keeps secrets in memory only. For tests and PRODUCTIVITY_AGENT_SECRETS=memory. */
export class MemorySecretStore implements SecretStore {
  private readonly values = new Map<string, string>()

  async get(key: string): Promise<string | undefined> {
    return this.values.get(key)
  }

  async set(key: string, value: string): Promise<void> {
    this.values.set(key, value)
  }

  async delete(key: string): Promise<void> {
    this.values.delete(key)
  }
}

export interface Clock {
  now(): Date
}

export const systemClock: Clock = { now: () => new Date() }

/**
 * How far an approval reaches: this call only, the rest of this task (run), or every future
 * call of the tool (until revoked in Settings).
 */
export type ApprovalScope = 'once' | 'task' | 'always'

export const APPROVAL_SCOPES: readonly ApprovalScope[] = ['once', 'task', 'always']

/** What the user is asked to approve before a `write` tool runs. */
export interface ConfirmationRequest {
  toolCallId: string
  toolName: string
  /** The tool's description, so the user knows what the action does. */
  description: string
  /** The exact, validated arguments the tool will be called with. */
  input: JsonValue
  /** The scopes the user may grant. Only `once` after the task has read untrusted content. */
  scopes: ApprovalScope[]
  /** Tools whose untrusted output this task has read (why only `once` is offered). */
  untrustedSources: string[]
}

export type Decision =
  { approved: true; scope?: ApprovalScope } | { approved: false; reason?: string }

/**
 * Asks the user to approve or reject a state-changing action. When `signal` aborts (the run
 * was stopped), implementations must settle with a rejection so the tool never runs.
 */
export interface Confirmation {
  request(request: ConfirmationRequest, signal?: AbortSignal): Promise<Decision>
  /** Tells the user a write ran without asking because of an earlier grant. */
  notifyAutoApproved?(toolCallId: string, toolName: string, scope: 'task' | 'always'): void
}

/** Small, non-secret JSON values kept between app restarts (e.g. always-allowed tools). */
export interface PreferenceStore {
  get(key: string): Promise<JsonValue | undefined>
  set(key: string, value: JsonValue): Promise<void>
}

export class MemoryPreferenceStore implements PreferenceStore {
  private readonly values = new Map<string, JsonValue>()

  async get(key: string): Promise<JsonValue | undefined> {
    return this.values.get(key)
  }

  async set(key: string, value: JsonValue): Promise<void> {
    this.values.set(key, value)
  }
}

/** Valid investigation identifier: URL/filename safe, no path separators. */
export const INVESTIGATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

/** Metadata for one saved incident investigation (returned by listings and postmortem headers). */
export interface InvestigationSummary {
  id: string
  title: string
  /** ISO 8601 timestamps. */
  createdAt: string
  updatedAt: string
  /** Linked Sentry issue short ID or numeric ID, if observed during the investigation. */
  sentryIssue: string | null
  /** Linked GitHub repository (`owner/name`), if observed during the investigation. */
  repo: string | null
  /** Human-readable model description used in the latest run (e.g. "Offline demo"). */
  model: string | null
  /** Total number of sensitive values scrubbed from messages/tool results in this investigation. */
  redactedCount: number
  /** Distinct secret/PII categories scrubbed in this investigation. */
  redactedLabels: string[]
  /** Distinct untrusted external tools read during this investigation. */
  untrustedSources: string[]
  /** Number of messages stored in `messages`. */
  messageCount: number
}

/** Full persisted investigation, including the already-redacted AI SDK message history. */
export interface InvestigationRecord extends InvestigationSummary {
  messages: ModelMessage[]
}

/** Durable storage for incident investigations (conversations + triage metadata). */
export interface InvestigationStore {
  /** Lists saved investigations, newest (`updatedAt`) first. */
  list(limit?: number): Promise<InvestigationSummary[]>
  /** Loads one investigation by ID, or undefined when not found. */
  get(id: string): Promise<InvestigationRecord | undefined>
  /** Creates or updates an investigation. */
  save(record: InvestigationRecord): Promise<void>
  /** Removes an investigation by ID (no-op if not found). */
  delete(id: string): Promise<void>
}

export class MemoryInvestigationStore implements InvestigationStore {
  private readonly records = new Map<string, InvestigationRecord>()

  async list(limit = 50): Promise<InvestigationSummary[]> {
    return [...this.records.values()]
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.id.localeCompare(a.id))
      .slice(0, Math.max(0, limit))
      .map((record) => summarizeInvestigation(record))
  }

  async get(id: string): Promise<InvestigationRecord | undefined> {
    const found = this.records.get(id)
    return found ? cloneInvestigation(found) : undefined
  }

  async save(record: InvestigationRecord): Promise<void> {
    this.records.set(record.id, cloneInvestigation(record))
  }

  async delete(id: string): Promise<void> {
    this.records.delete(id)
  }
}

export function summarizeInvestigation(record: InvestigationRecord): InvestigationSummary {
  return {
    id: record.id,
    title: record.title,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    sentryIssue: record.sentryIssue,
    repo: record.repo,
    model: record.model,
    redactedCount: record.redactedCount,
    redactedLabels: [...record.redactedLabels],
    untrustedSources: [...record.untrustedSources],
    messageCount: record.messageCount
  }
}

function cloneInvestigation(record: InvestigationRecord): InvestigationRecord {
  return JSON.parse(JSON.stringify(record)) as InvestigationRecord
}

/** Minimal structured logger. Callers must never pass secrets or raw tokens. */
export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void
  info(message: string, fields?: Record<string, unknown>): void
  warn(message: string, fields?: Record<string, unknown>): void
  error(message: string, fields?: Record<string, unknown>): void
}

export const silentLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined
}
