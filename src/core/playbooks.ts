/**
 * Reusable triage playbooks (runbooks): local prompt templates saved in preferences and
 * launchable in one click from Chat, the Incident Inspector, or the Command Palette.
 */
import type { IncidentSummary } from './integrations/sentry'
import type { JsonValue } from './json'
import type { PreferenceStore } from './ports'

export const PLAYBOOKS_KEY = 'triage_playbooks'
export const MAX_PLAYBOOKS = 30
export const MAX_PLAYBOOK_NAME = 80
export const MAX_PLAYBOOK_DESCRIPTION = 200
export const MAX_PLAYBOOK_TAG = 24
export const MAX_PLAYBOOK_PROMPT = 4000
export const PLAYBOOK_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/

export interface TriagePlaybook {
  id: string
  name: string
  description: string
  prompt: string
  tag: string
  builtIn?: boolean
}

export const DEFAULT_PLAYBOOKS: readonly TriagePlaybook[] = [
  {
    id: 'post-deploy-rollback',
    name: 'Post-deploy rollback check',
    description: 'Compare recent Sentry spikes against the latest merged PRs and commits.',
    tag: 'Deploy',
    builtIn: true,
    prompt:
      'Run a post-deploy rollback check: inspect the top unresolved Sentry errors from the last hour, compare their stack traces against recently merged GitHub PRs and commits, state whether a rollback is warranted with a confidence level, and draft a concise rollback or mitigation checklist.'
  },
  {
    id: 'latency-5xx-spike',
    name: '5xx latency & timeout spike',
    description: 'Trace upstream timeouts, failing workflows, and retry storms.',
    tag: 'Latency',
    builtIn: true,
    prompt:
      'Investigate recent 5xx and timeout errors in Sentry: inspect the latest stack trace and affected routes, check recent GitHub Actions workflows and dependency or timeout config changes, isolate the likely bottleneck, and propose concrete mitigations.'
  },
  {
    id: 'auth-webhook-regression',
    name: 'Auth & webhook regression',
    description: 'Audit signature failures, token expiry, and route regressions.',
    tag: 'Auth',
    builtIn: true,
    prompt:
      'Triage authentication, permission, or webhook delivery failures: fetch the latest Sentry event details, correlate the failing handlers with recent GitHub commits, verify whether any tokens or headers changed, and recommend a safe fix without exposing secrets.'
  }
]

export function defaultPlaybooks(): TriagePlaybook[] {
  return DEFAULT_PLAYBOOKS.map((p) => ({ ...p }))
}

export function validatePlaybooks(
  input: unknown
): { ok: true; value: TriagePlaybook[] } | { ok: false; message: string } {
  if (!Array.isArray(input)) {
    return { ok: false, message: 'Playbooks must be a list.' }
  }
  if (input.length > MAX_PLAYBOOKS) {
    return { ok: false, message: `You can save up to ${MAX_PLAYBOOKS} playbooks.` }
  }

  const seen = new Set<string>()
  const result: TriagePlaybook[] = []

  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, message: 'Invalid playbook entry.' }
    }
    const obj = raw as Record<string, unknown>
    const id = typeof obj['id'] === 'string' ? obj['id'].trim().toLowerCase() : ''
    const name = typeof obj['name'] === 'string' ? obj['name'].trim() : ''
    const description = typeof obj['description'] === 'string' ? obj['description'].trim() : ''
    const prompt = typeof obj['prompt'] === 'string' ? obj['prompt'].trim() : ''
    const tag = typeof obj['tag'] === 'string' ? obj['tag'].trim() : ''
    const builtIn = obj['builtIn'] === true

    if (!PLAYBOOK_ID_PATTERN.test(id)) {
      return { ok: false, message: 'Playbook ID must use lowercase letters, digits, - or _.' }
    }
    if (seen.has(id)) {
      return { ok: false, message: `Duplicate playbook ID "${id}".` }
    }
    if (name.length === 0 || name.length > MAX_PLAYBOOK_NAME) {
      return {
        ok: false,
        message: `Playbook name must be 1 to ${MAX_PLAYBOOK_NAME} characters.`
      }
    }
    if (description.length > MAX_PLAYBOOK_DESCRIPTION) {
      return {
        ok: false,
        message: `Playbook description must be at most ${MAX_PLAYBOOK_DESCRIPTION} characters.`
      }
    }
    if (tag.length > MAX_PLAYBOOK_TAG) {
      return {
        ok: false,
        message: `Playbook tag must be at most ${MAX_PLAYBOOK_TAG} characters.`
      }
    }
    if (prompt.length === 0 || prompt.length > MAX_PLAYBOOK_PROMPT) {
      return {
        ok: false,
        message: `Playbook prompt must be 1 to ${MAX_PLAYBOOK_PROMPT} characters.`
      }
    }

    seen.add(id)
    result.push({
      id,
      name,
      description,
      prompt,
      tag: tag || 'Runbook',
      ...(builtIn ? { builtIn: true } : {})
    })
  }

  return { ok: true, value: result }
}

export async function readPlaybooks(preferences: PreferenceStore): Promise<TriagePlaybook[]> {
  const saved = await preferences.get(PLAYBOOKS_KEY)
  if (saved === undefined) return defaultPlaybooks()
  const parsed = validatePlaybooks(saved)
  return parsed.ok ? parsed.value : defaultPlaybooks()
}

export function serializePlaybooks(playbooks: TriagePlaybook[]): JsonValue {
  return playbooks.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    prompt: p.prompt,
    tag: p.tag,
    ...(p.builtIn ? { builtIn: true } : {})
  }))
}

/**
 * Combines a playbook prompt with a specific Sentry incident's context.
 * Supports optional `{{issue}}`, `{{title}}`, `{{project}}`, and `{{culprit}}` placeholders;
 * if none are used, prepends the incident target so the agent runs the checklist against it.
 */
export function applyPlaybookToIncident(
  playbook: TriagePlaybook,
  issue: IncidentSummary,
  org: string,
  project: string | null
): string {
  const issueLabel = issue.shortId ? `${issue.shortId} (ID ${issue.id})` : `ID ${issue.id}`
  const scope = issue.project ? `${org}/${issue.project}` : project ? `${org}/${project}` : org
  const culprit = issue.culprit ?? 'unknown'

  const hasPlaceholders = /\{\{(issue|title|project|culprit)\}\}/.test(playbook.prompt)
  if (hasPlaceholders) {
    return playbook.prompt
      .replaceAll('{{issue}}', issueLabel)
      .replaceAll('{{title}}', issue.title)
      .replaceAll('{{project}}', scope)
      .replaceAll('{{culprit}}', culprit)
  }

  return `Playbook "${playbook.name}" for Sentry incident ${issueLabel} in ${scope} ("${issue.title}"):\n\n${playbook.prompt}`
}
