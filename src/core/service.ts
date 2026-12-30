/**
 * The agent service: conversations, runs, approvals, settings and secrets, for one user.
 *
 * The Electron main process calls it and forwards its events to the window. It has no
 * Electron dependency, so another host could put any transport in front of it.
 */
import { generateText, type LanguageModel, type ModelMessage } from 'ai'
import {
  MemoryActivityStore,
  clipDetail,
  type ActivityEntry,
  type ActivityStore,
  type ActivityTone
} from './activity'
import { RunCancelledError, runAgent, type AgentEvent } from './agent/loop'
import { DEMO_SENTRY_ORG, DEMO_SENTRY_PROJECT, demoIncidentSummaries } from './incident/demo'
import {
  buildPostmortem,
  extractInvestigationTranscript,
  type PostmortemDocument,
  type RestoredMessage
} from './incident/postmortem'
import {
  GITHUB_ALLOWED_WRITE_REPOS_KEY,
  GITHUB_TOKEN,
  isValidRepo,
  readAllowedWriteRepos,
  validateAllowedWriteRepos
} from './integrations/github'
import {
  MAX_LIMIT as MAX_SENTRY_LIMIT,
  SENTRY_CONFIG_KEY,
  SENTRY_TOKEN,
  SentryApi,
  SentryError,
  readSentryConfig,
  validateSentryConfig,
  type IncidentList,
  type IncidentListQuery,
  type SentryConfig
} from './integrations/sentry'
import type { JsonValue } from './json'
import {
  GEMINI_API_KEY,
  MODEL_ID_PATTERN,
  PROVIDER_HOSTS,
  PROVIDER_NAMES,
  createModel,
  isProvider,
  type LlmConfig,
  type Provider
} from './llm/config'
import { ModelError } from './llm/errors'
import { LIST_TIMEOUT_MS, ModelListError, listGeminiModels, type ModelList } from './llm/models'
import { guardedFetch } from './safety/network'
import { Redactor } from './safety/redact'
import {
  MAX_DAILY_TOKEN_LIMIT,
  MIN_DAILY_TOKEN_LIMIT,
  UsageMeter,
  type UsageToday
} from './safety/usage'
import {
  INVESTIGATION_ID_PATTERN,
  MemoryInvestigationStore,
  MemoryPreferenceStore,
  summarizeInvestigation,
  type ApprovalScope,
  type Clock,
  type Confirmation,
  type ConfirmationRequest,
  type Decision,
  type InvestigationRecord,
  type InvestigationStore,
  type InvestigationSummary,
  type Logger,
  type PreferenceStore,
  type SecretStore
} from './ports'
import {
  LINEAR_ALLOWED_WRITE_TEAMS_KEY,
  LINEAR_TOKEN,
  readAllowedLinearTeams,
  validateAllowedLinearTeams
} from './integrations/linear'
import {
  SLACK_ALLOWED_WRITE_CHANNELS_KEY,
  SLACK_TOKEN,
  readAllowedSlackChannels,
  validateAllowedSlackChannels
} from './integrations/slack'
import {
  PLAYBOOKS_KEY,
  readPlaybooks,
  serializePlaybooks,
  validatePlaybooks,
  type TriagePlaybook
} from './playbooks'
import {
  WATCHDOG_CONFIG_KEY,
  readWatchdogConfig,
  serializeWatchdogConfig,
  validateWatchdogConfig,
  type WatchdogConfig
} from './watchdog'
import { ApprovalPolicy, TaskSafety, type ToolEffect, type ToolRegistry } from './tools'

export type { ApprovalScope, Decision, InvestigationSummary } from './ports'
export type { PostmortemDocument, RestoredMessage, RestoredToolCall } from './incident/postmortem'
export type { TriagePlaybook } from './playbooks'
export type {
  WatchdogAlert,
  WatchdogAlertReason,
  WatchdogConfig,
  WatchdogRunState,
  WatchdogStatus
} from './watchdog'

export interface InvestigationDetail extends InvestigationSummary {
  messages: RestoredMessage[]
}

export const MAX_INVESTIGATIONS_LIST = 100

export const MAX_TEXT_CHARS = 32_000
export const MAX_ID_CHARS = 128
export const MAX_SECRET_CHARS = 512
export const MAX_AUDIO_BASE64_CHARS = 7_000_000

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg'
])

export type DoneReason = 'stop' | 'max_steps' | 'token_limit' | 'cancelled'

export type { UsageToday } from './safety/usage'
export type { Provider } from './llm/config'
export type { ModelList, ModelOption } from './llm/models'
export type {
  IncidentList,
  IncidentListQuery,
  IncidentSummary,
  SentryConfig,
  SentrySort,
  SentryStatsPeriod
} from './integrations/sentry'

/** How long a provider's model list is reused before asking again. */
export const MODEL_LIST_TTL_MS = 10 * 60 * 1000
export type { ActivityEntry, ActivityTone } from './activity'

/** Most entries `activity()` returns. */
export const MAX_ACTIVITY_ENTRIES = 500

/** Everything a run reports, in order. `done` or `error` is always last. */
export type RunEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; toolCallId: string; toolName: string; input: JsonValue }
  | { type: 'tool_result'; toolCallId: string; toolName: string; result: JsonValue }
  | {
      type: 'confirmation_request'
      toolCallId: string
      toolName: string
      description: string
      input: JsonValue
      /** The scopes the user may grant; only `once` after an untrusted read. */
      scopes: ApprovalScope[]
      untrustedSources: string[]
    }
  /** Today's token count after a model step. */
  | ({ type: 'usage' } & UsageToday)
  /** Secrets were replaced with labels before the model saw your message or a tool result. */
  | {
      type: 'redacted'
      source: 'message' | 'tool'
      toolName?: string
      toolCallId?: string
      hidden: string[]
    }
  /** A write ran without asking because of an earlier "this task" or "always" grant. */
  | { type: 'auto_approved'; toolCallId: string; toolName: string; scope: 'task' | 'always' }
  | { type: 'done'; reason: DoneReason }
  | { type: 'error'; message: string }

export interface RunEventParams {
  runId: string
  event: RunEvent
}

export interface ToolInfo {
  name: string
  description: string
  effect: ToolEffect
  /** The user chose "Always allow" for this write tool. */
  alwaysAllowed: boolean
  /** Hosts the tool may reach; empty means no network access. */
  networkHosts: string[]
}

/** Non-secret view of the configuration. Secrets are only reported as set or not. */
export interface Settings {
  llmProvider: Provider
  llmModelId: string | null
  /** `settings` when the user picked the model in Settings, `default` when it comes from .env. */
  modelSource: 'settings' | 'default'
  geminiApiKeySet: boolean
  githubTokenSet: boolean
  /** Optional allowlist of `owner/name` repos for GitHub write tools; empty = any repo (still asks first). */
  githubAllowedWriteRepos: string[]
  sentryTokenSet: boolean
  sentryOrg: string
  sentryProject: string
  sentryHost: string
  slackTokenSet: boolean
  /** Optional allowlist of Slack channels (`#name` or channel ID) that `slack_post_message` may target. */
  slackAllowedWriteChannels: string[]
  linearTokenSet: boolean
  /** Optional allowlist of Linear team keys (e.g. `ENG`, `OPS`) that Linear write tools may target. */
  linearAllowedWriteTeams: string[]
  tools: ToolInfo[]
  /** Tokens used today and the daily limit. */
  usage: UsageToday
  /** Whether emails and IP addresses are masked in addition to always-on secret redaction. */
  piiMasking: boolean
  /** Reusable local triage playbooks / runbooks. */
  playbooks: TriagePlaybook[]
  /** Background Sentry watchdog & notification configuration. */
  watchdog: WatchdogConfig
}

export type SecretName =
  'gemini_api_key' | 'github_token' | 'sentry_token' | 'slack_token' | 'linear_token'

const SECRET_KEYS: Record<SecretName, string> = {
  gemini_api_key: GEMINI_API_KEY,
  github_token: GITHUB_TOKEN,
  sentry_token: SENTRY_TOKEN,
  slack_token: SLACK_TOKEN,
  linear_token: LINEAR_TOKEN
}

const MODEL_CHOICE_KEY = 'model_choice'
const PII_MASKING_KEY = 'pii_masking'

/** e.g. "Gemini · <model id>" or "Offline demo". */
function describeModel(config: LlmConfig): string {
  const name = PROVIDER_NAMES[config.provider]
  return config.provider === 'mock' || !config.modelId ? name : `${name} · ${config.modelId}`
}

/** How each saved secret is named when it's hidden from the model. */
const SECRET_LABELS: Record<SecretName, string> = {
  gemini_api_key: 'Gemini API key',
  github_token: 'GitHub token',
  sentry_token: 'Sentry token',
  slack_token: 'Slack bot token',
  linear_token: 'Linear API key'
}

const INVALID_SECRET: Record<SecretName, string> = {
  gemini_api_key: "That doesn't look like an API key",
  github_token: "That doesn't look like a GitHub token",
  sentry_token: "That doesn't look like a Sentry auth token",
  slack_token: "That doesn't look like a Slack bot token",
  linear_token: "That doesn't look like a Linear API key"
}

/** Why a request was refused. Messages are fit to show the user and never contain secrets. */
export class ServiceError extends Error {
  constructor(
    readonly code:
      'invalid_input' | 'conversation_busy' | 'run_not_found' | 'confirmation_not_found',
    message: string
  ) {
    super(message)
  }
}

export interface ServiceDeps {
  config: LlmConfig
  registry: ToolRegistry
  secrets: SecretStore
  clock: Clock
  logger: Logger
  onEvent: (params: RunEventParams) => void
  /** Where "Always allow" choices are kept. In memory (forgotten on quit) if not given. */
  preferences?: PreferenceStore
  /** Where the activity log is kept. In memory if not given. */
  activity?: ActivityStore
  /** Where investigations (history + triage metadata) are kept. In memory if not given. */
  investigations?: InvestigationStore
  /** Told about each new activity entry, e.g. to update the window. */
  onActivity?: (entry: ActivityEntry) => void
  /** Told whenever watchdog settings change so the host can reschedule polling/tray. */
  onWatchdogConfigChanged?: (config: WatchdogConfig) => void
  /** Tests can replace the network for model lists; normally it's the guarded fetch. */
  modelListFetch?: (provider: 'gemini') => typeof fetch
  /** Tests can replace the Sentry client used by `listIncidents`. */
  sentryApi?: SentryApi
  /** Tests can fix the model; normally it's built from `config` on first use. */
  model?: LanguageModel
  newId?: () => string
}

interface ActiveRun {
  conversationId: string
  controller: AbortController
  confirmation: ChannelConfirmation
}

export class AgentService {
  private readonly conversations = new Map<string, ModelMessage[]>()
  private readonly runs = new Map<string, ActiveRun>()
  private model: LanguageModel | undefined
  private readonly approvals: ApprovalPolicy
  private readonly usage: UsageMeter
  private readonly activityStore: ActivityStore
  private readonly investigationStore: InvestigationStore
  private readonly preferences: PreferenceStore
  private readonly sentryApi: SentryApi
  private readonly modelLists = new Map<'gemini', { at: number; list: ModelList }>()

  constructor(private readonly deps: ServiceDeps) {
    this.model = deps.model
    const preferences = deps.preferences ?? new MemoryPreferenceStore()
    this.preferences = preferences
    this.sentryApi = deps.sentryApi ?? new SentryApi()
    this.approvals = new ApprovalPolicy(preferences)
    this.usage = new UsageMeter(preferences, deps.clock)
    this.activityStore = deps.activity ?? new MemoryActivityStore()
    this.investigationStore = deps.investigations ?? new MemoryInvestigationStore()
  }

  /** The model to use now: the user's choice in Settings, else the .env default. */
  private async modelConfig(): Promise<LlmConfig & { source: 'settings' | 'default' }> {
    const saved = await this.preferences.get(MODEL_CHOICE_KEY)
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      const { provider, modelId } = saved as { provider?: unknown; modelId?: unknown }
      if (typeof provider === 'string' && isProvider(provider)) {
        if (provider === 'mock') return { provider, source: 'settings' }
        if (typeof modelId === 'string' && MODEL_ID_PATTERN.test(modelId)) {
          return { provider, modelId, source: 'settings' }
        }
      }
    }
    return { ...this.deps.config, source: 'default' }
  }

  /**
   * Switches provider and model for the next message. A provider needs its key saved first,
   * so a switch never leaves the agent unable to answer.
   */
  async setModel(provider: string, modelId: string | null): Promise<void> {
    if (!isProvider(provider)) throw new ServiceError('invalid_input', 'Unknown provider')
    if (provider === 'mock') {
      await this.preferences.set(MODEL_CHOICE_KEY, { provider, modelId: null })
    } else {
      const id = (modelId ?? '').trim()
      if (!MODEL_ID_PATTERN.test(id)) {
        throw new ServiceError(
          'invalid_input',
          'Enter a model ID: letters, digits and . _ : / - only, no spaces'
        )
      }
      if (!(await this.deps.secrets.get(GEMINI_API_KEY))) {
        throw new ServiceError(
          'invalid_input',
          `Save your ${SECRET_LABELS.gemini_api_key} first, then switch to ${PROVIDER_NAMES[provider]}.`
        )
      }
      await this.preferences.set(MODEL_CHOICE_KEY, { provider, modelId: id })
    }
    this.forgetModel()
    const now = await this.modelConfig()
    this.deps.logger.info('model switched', { provider: now.provider, model: now.modelId ?? null })
    this.record('neutral', 'Switched model', describeModel(now))
  }

  /**
   * The models a provider offers to the saved key, read from its API (cached for a while).
   * Failures come back as a message, so Settings can fall back to typing an ID.
   */
  async listModels(provider: string): Promise<ModelList> {
    if (provider === 'mock') return { status: 'ok', models: [] }
    if (provider !== 'gemini') throw new ServiceError('invalid_input', 'Unknown provider')
    const apiKey = await this.deps.secrets.get(GEMINI_API_KEY)
    if (!apiKey) return { status: 'no_key' }
    const cached = this.modelLists.get(provider)
    if (cached && this.deps.clock.now().getTime() - cached.at < MODEL_LIST_TTL_MS)
      return cached.list
    const fetchFn =
      this.deps.modelListFetch?.(provider) ??
      guardedFetch({ allowedHosts: PROVIDER_HOSTS[provider], responseTimeoutMs: LIST_TIMEOUT_MS })
    try {
      const models = await listGeminiModels(apiKey, fetchFn)
      const list: ModelList = { status: 'ok', models }
      this.modelLists.set(provider, { at: this.deps.clock.now().getTime(), list })
      return list
    } catch (error) {
      if (error instanceof ModelListError) return { status: 'error', message: error.message }
      this.deps.logger.warn('model list failed', {
        provider,
        error: error instanceof Error ? error.message : String(error)
      })
      return {
        status: 'error',
        message: `Couldn't list ${PROVIDER_NAMES[provider]} models. See logs.`
      }
    }
  }

  /**
   * Lists active Sentry incidents for the Incidents Queue view.
   * Uses live Sentry when token + org are configured; otherwise returns offline demo incidents
   * when running with the `mock` provider, or a setup status in live mode.
   */
  async listIncidents(options: IncidentListQuery = {}): Promise<IncidentList> {
    const query = (options.query ?? 'is:unresolved').trim() || 'is:unresolved'
    const statsPeriod = options.statsPeriod ?? '24h'
    const sort = options.sort ?? 'freq'
    const limit = Math.min(Math.max(1, options.limit ?? 15), MAX_SENTRY_LIMIT)

    const [token, sentry, config] = await Promise.all([
      this.deps.secrets.get(SENTRY_TOKEN),
      readSentryConfig(this.preferences),
      this.modelConfig()
    ])

    if (!token || !sentry.org) {
      if (config.provider === 'mock') {
        return {
          status: 'ok',
          demo: true,
          org: DEMO_SENTRY_ORG,
          project: DEMO_SENTRY_PROJECT,
          issues: demoIncidentSummaries(sort).slice(0, limit)
        }
      }
      if (!token) {
        return {
          status: 'not_connected',
          message:
            "Sentry isn't connected yet. Add a Sentry auth token in Settings to load live issues."
        }
      }
      return {
        status: 'not_configured',
        message: "Sentry organization isn't configured yet. Set your organization slug in Settings."
      }
    }

    try {
      const issues = await this.sentryApi.listIncidentSummaries(token, {
        host: sentry.host,
        org: sentry.org,
        project: sentry.project || undefined,
        query,
        statsPeriod,
        sort,
        limit
      })
      return {
        status: 'ok',
        demo: false,
        org: sentry.org,
        project: sentry.project || null,
        issues
      }
    } catch (error) {
      if (error instanceof SentryError) {
        return { status: 'error', message: error.message }
      }
      this.deps.logger.warn('incident list failed', {
        error: error instanceof Error ? error.message : String(error)
      })
      return {
        status: 'error',
        message: "Couldn't load Sentry incidents. See logs."
      }
    }
  }

  /** The activity log, newest first. */
  activity(limit = MAX_ACTIVITY_ENTRIES): Promise<ActivityEntry[]> {
    return this.activityStore.recent(Math.min(Math.max(1, limit), MAX_ACTIVITY_ENTRIES))
  }

  /** Saved investigations, newest (`updatedAt`) first. */
  listInvestigations(limit = 50): Promise<InvestigationSummary[]> {
    return this.investigationStore.list(Math.min(Math.max(1, limit), MAX_INVESTIGATIONS_LIST))
  }

  /** Loads one saved investigation (metadata + UI-ready transcript), or null if not found. */
  async getInvestigation(id: string): Promise<InvestigationDetail | null> {
    if (!INVESTIGATION_ID_PATTERN.test(id)) {
      throw new ServiceError('invalid_input', 'Invalid investigation id')
    }
    const record = await this.investigationStore.get(id)
    if (!record) return null
    if (!this.conversations.has(id)) {
      this.conversations.set(id, [...record.messages])
    }
    return {
      ...summarizeInvestigation(record),
      messages: extractInvestigationTranscript(record.messages)
    }
  }

  /** Removes a saved investigation. Refuses while a run is active in it. */
  async deleteInvestigation(id: string): Promise<void> {
    if (!INVESTIGATION_ID_PATTERN.test(id)) {
      throw new ServiceError('invalid_input', 'Invalid investigation id')
    }
    for (const run of this.runs.values()) {
      if (run.conversationId === id) {
        throw new ServiceError(
          'conversation_busy',
          'Stop the active run before deleting this investigation'
        )
      }
    }
    const existing = await this.investigationStore.get(id)
    this.conversations.delete(id)
    await this.investigationStore.delete(id)
    if (existing) {
      this.record('neutral', 'Deleted investigation', existing.title)
    }
  }

  /** Builds a Markdown postmortem for a saved investigation, including its audit timeline. */
  async exportPostmortem(conversationId: string): Promise<PostmortemDocument> {
    if (!INVESTIGATION_ID_PATTERN.test(conversationId)) {
      throw new ServiceError('invalid_input', 'Invalid investigation id')
    }
    const record = await this.investigationStore.get(conversationId)
    if (!record) {
      throw new ServiceError('invalid_input', 'No saved investigation found to export.')
    }
    const entries = await this.activityStore.recent(MAX_ACTIVITY_ENTRIES)
    const doc = buildPostmortem(record, entries, this.deps.clock.now())
    this.record('neutral', 'Exported postmortem', doc.filename, conversationId)
    return doc
  }

  /** Adds an entry. Failures are logged; they never break the action being recorded. */
  private record(
    tone: ActivityTone,
    label: string,
    detail?: string,
    investigationId?: string
  ): void {
    const entry: ActivityEntry = {
      id: crypto.randomUUID(),
      at: this.deps.clock.now().toISOString(),
      tone,
      label,
      ...(detail ? { detail: clipDetail(detail) } : {}),
      ...(investigationId ? { investigationId } : {})
    }
    this.activityStore.append(entry).then(
      () => this.deps.onActivity?.(entry),
      (error: unknown) =>
        this.deps.logger.warn('activity not saved', {
          error: error instanceof Error ? error.message : String(error)
        })
    )
  }

  /** The log entry for a run event, if it is worth keeping. */
  private recordEvent(event: RunEvent, investigationId?: string): void {
    switch (event.type) {
      case 'tool_result': {
        const result = event.result
        const rejected =
          typeof result === 'object' &&
          result !== null &&
          !Array.isArray(result) &&
          result['status'] === 'rejected'
        if (rejected) this.record('neutral', 'Rejected', event.toolName, investigationId)
        else this.record('ok', 'Used a tool', event.toolName, investigationId)
        break
      }
      case 'auto_approved':
        this.record(
          'accent',
          event.scope === 'always'
            ? 'Ran without asking (always allowed)'
            : 'Ran without asking (allowed for this task)',
          event.toolName,
          investigationId
        )
        break
      case 'redacted':
        this.record(
          'neutral',
          'Hid sensitive data from the model',
          `${event.hidden.join(', ')} in ${event.source === 'message' ? 'your message' : (event.toolName ?? 'a tool result')}`,
          investigationId
        )
        break
      case 'done':
        if (event.reason === 'stop') this.record('ok', 'Replied', undefined, investigationId)
        else if (event.reason === 'cancelled')
          this.record('neutral', 'Stopped', undefined, investigationId)
        else if (event.reason === 'max_steps')
          this.record('warn', 'Stopped at the step limit', undefined, investigationId)
        else this.record('warn', "Stopped at today's token limit", undefined, investigationId)
        break
      case 'error':
        this.record('danger', 'Failed', event.message, investigationId)
        break
      default:
        break
    }
  }

  async settings(): Promise<Settings> {
    const { registry, secrets } = this.deps
    const always = await this.approvals.alwaysAllowed()
    const config = await this.modelConfig()
    const sentry = await readSentryConfig(this.preferences)
    const githubAllowedWriteRepos = await readAllowedWriteRepos(this.preferences)
    const [slackAllowedWriteChannels, linearAllowedWriteTeams, playbooks, watchdog] =
      await Promise.all([
        readAllowedSlackChannels(this.preferences),
        readAllowedLinearTeams(this.preferences),
        readPlaybooks(this.preferences),
        readWatchdogConfig(this.preferences)
      ])
    return {
      llmProvider: config.provider,
      llmModelId: config.provider === 'mock' ? null : (config.modelId ?? null),
      modelSource: config.source,
      geminiApiKeySet: Boolean(await secrets.get(GEMINI_API_KEY)),
      githubTokenSet: Boolean(await secrets.get(GITHUB_TOKEN)),
      githubAllowedWriteRepos,
      sentryTokenSet: Boolean(await secrets.get(SENTRY_TOKEN)),
      sentryOrg: sentry.org,
      sentryProject: sentry.project,
      sentryHost: sentry.host,
      slackTokenSet: Boolean(await secrets.get(SLACK_TOKEN)),
      slackAllowedWriteChannels,
      linearTokenSet: Boolean(await secrets.get(LINEAR_TOKEN)),
      linearAllowedWriteTeams,
      tools: registry.specs().map(({ name, description, effect, networkHosts }) => ({
        name,
        description,
        effect,
        alwaysAllowed: effect === 'write' && always.includes(name),
        networkHosts: name.startsWith('sentry_') ? [sentry.host] : [...networkHosts]
      })),
      usage: await this.usage.today(),
      piiMasking: await this.piiMasking(),
      playbooks,
      watchdog
    }
  }

  /** Saves custom/edited triage playbooks after validation. */
  async setPlaybooks(playbooks: TriagePlaybook[]): Promise<void> {
    const parsed = validatePlaybooks(playbooks)
    if (!parsed.ok) throw new ServiceError('invalid_input', parsed.message)
    await this.preferences.set(PLAYBOOKS_KEY, serializePlaybooks(parsed.value))
    this.deps.logger.info('playbooks updated', { count: parsed.value.length })
    this.record(
      'neutral',
      'Updated triage playbooks',
      `${parsed.value.length} ${parsed.value.length === 1 ? 'playbook' : 'playbooks'}`
    )
  }

  /** Reads the current Sentry watchdog configuration. */
  getWatchdogConfig(): Promise<WatchdogConfig> {
    return readWatchdogConfig(this.preferences)
  }

  /** Saves Sentry watchdog configuration and notifies the host scheduler. */
  async setWatchdogConfig(config: WatchdogConfig): Promise<void> {
    const parsed = validateWatchdogConfig(config)
    if (!parsed.ok) throw new ServiceError('invalid_input', parsed.message)
    await this.preferences.set(WATCHDOG_CONFIG_KEY, serializeWatchdogConfig(parsed.value))
    this.deps.logger.info('watchdog config changed', {
      enabled: parsed.value.enabled,
      intervalMinutes: parsed.value.intervalMinutes,
      keepInTray: parsed.value.keepInTray
    })
    this.record(
      'neutral',
      parsed.value.enabled ? 'Enabled Sentry watchdog' : 'Paused Sentry watchdog',
      parsed.value.enabled
        ? `Every ${parsed.value.intervalMinutes}m · Spike ≥ ${parsed.value.spikeThreshold}`
        : undefined
    )
    this.deps.onWatchdogConfigChanged?.(parsed.value)
  }

  /**
   * Transcribes a short user-recorded voice clip via the configured Gemini model so voice typing
   * works reliably in Electron without relying on Chrome-only Web Speech API keys.
   */
  async transcribeAudio(audioBase64: string, mimeType: string): Promise<string> {
    const cleanBase64 = audioBase64.trim()
    const baseMime = mimeType.split(';', 1)[0]?.trim().toLowerCase() ?? ''
    if (!cleanBase64 || cleanBase64.length > MAX_AUDIO_BASE64_CHARS) {
      throw new ServiceError('invalid_input', 'Audio clip is empty or exceeds the size limit.')
    }
    if (!ALLOWED_AUDIO_MIME_TYPES.has(baseMime)) {
      throw new ServiceError('invalid_input', 'Unsupported audio format for voice transcription.')
    }

    const remaining = await this.usage.remaining()
    if (remaining === 0) {
      throw new ServiceError(
        'invalid_input',
        "You've reached today's token limit. Raise it in Settings to use voice transcription."
      )
    }

    let model: LanguageModel
    if (this.deps.model) {
      model = this.deps.model
    } else {
      const apiKey = await this.deps.secrets.get(GEMINI_API_KEY)
      if (!apiKey) {
        throw new ServiceError(
          'invalid_input',
          'Save a Gemini API key in Settings to use voice typing.'
        )
      }
      const config = await this.modelConfig()
      let modelId = config.provider === 'gemini' ? config.modelId : undefined
      if (!modelId) {
        const listed = await this.listModels('gemini')
        modelId = listed.status === 'ok' ? listed.models[0]?.id : undefined
      }
      if (!modelId) {
        throw new ServiceError(
          'invalid_input',
          'Select a Gemini model in Settings to use voice typing.'
        )
      }
      model = await createModel({ provider: 'gemini', modelId }, this.deps.secrets)
    }

    try {
      const result = await generateText({
        model,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Transcribe the spoken audio verbatim into plain text. Return only the transcript with no commentary, markdown, or surrounding quotes.'
              },
              {
                type: 'file',
                data: Buffer.from(cleanBase64, 'base64'),
                mediaType: baseMime
              }
            ]
          }
        ]
      })
      const totalTokens = (result.usage?.inputTokens ?? 0) + (result.usage?.outputTokens ?? 0)
      if (totalTokens > 0) {
        await this.usage.add(totalTokens)
      }
      return result.text.trim()
    } catch (error) {
      if (error instanceof ServiceError) throw error
      if (error instanceof ModelError) {
        throw new ServiceError('invalid_input', error.message)
      }
      this.deps.logger.warn('audio transcription failed', {
        error: error instanceof Error ? error.message : String(error)
      })
      throw new ServiceError('invalid_input', 'Could not transcribe audio. Try again.')
    }
  }

  /** Saves non-secret Sentry settings (`org`, `project`, `host`) after strict validation. */
  async setSentryConfig(config: SentryConfig): Promise<void> {
    const parsed = validateSentryConfig(config)
    if (!parsed.ok) throw new ServiceError('invalid_input', parsed.message)
    const { org, project, host } = parsed.value
    await this.preferences.set(SENTRY_CONFIG_KEY, { org, project, host })
    this.deps.logger.info('sentry config changed', {
      host,
      hasOrg: Boolean(org),
      hasProject: Boolean(project)
    })
    const target = org ? (project ? `${org}/${project}` : org) : 'no org set'
    this.record('neutral', 'Updated Sentry settings', `${target} (${host})`)
  }

  /** Saves the optional allowlist of `owner/name` repos GitHub write tools may target. */
  async setGithubAllowedWriteRepos(repos: string[]): Promise<void> {
    const parsed = validateAllowedWriteRepos(repos)
    if (!parsed.ok) throw new ServiceError('invalid_input', parsed.message)
    await this.preferences.set(GITHUB_ALLOWED_WRITE_REPOS_KEY, parsed.value)
    this.deps.logger.info('github allowed write repos changed', { count: parsed.value.length })
    this.record(
      'neutral',
      'Updated GitHub write allowlist',
      parsed.value.length > 0 ? parsed.value.join(', ') : 'Any repository'
    )
  }

  /** Saves the optional allowlist of Slack channels (`#name` or channel ID) write tools may target. */
  async setSlackAllowedWriteChannels(channels: string[]): Promise<void> {
    const parsed = validateAllowedSlackChannels(channels)
    if (!parsed.ok) throw new ServiceError('invalid_input', parsed.message)
    await this.preferences.set(SLACK_ALLOWED_WRITE_CHANNELS_KEY, parsed.value)
    this.deps.logger.info('slack allowed write channels changed', { count: parsed.value.length })
    this.record(
      'neutral',
      'Updated Slack write allowlist',
      parsed.value.length > 0 ? parsed.value.join(', ') : 'Any channel'
    )
  }

  /** Saves the optional allowlist of Linear team keys (e.g. `ENG`, `OPS`) write tools may target. */
  async setLinearAllowedWriteTeams(teams: string[]): Promise<void> {
    const parsed = validateAllowedLinearTeams(teams)
    if (!parsed.ok) throw new ServiceError('invalid_input', parsed.message)
    await this.preferences.set(LINEAR_ALLOWED_WRITE_TEAMS_KEY, parsed.value)
    this.deps.logger.info('linear allowed write teams changed', { count: parsed.value.length })
    this.record(
      'neutral',
      'Updated Linear write allowlist',
      parsed.value.length > 0 ? parsed.value.join(', ') : 'Any team'
    )
  }

  /** PII masking (emails and IP addresses) defaults to on; secret redaction is always on. */
  private async piiMasking(): Promise<boolean> {
    const saved = await this.preferences.get(PII_MASKING_KEY)
    return typeof saved === 'boolean' ? saved : true
  }

  /** Turns PII masking (emails and IP addresses) on or off. Secret redaction stays always on. */
  async setPiiMasking(enabled: boolean): Promise<void> {
    await this.preferences.set(PII_MASKING_KEY, enabled)
    this.deps.logger.info('pii masking changed', { enabled })
    this.record('neutral', enabled ? 'Turned on PII masking' : 'Turned off PII masking')
  }

  /** Write-only: the value goes to the secret store and is never returned. */
  async setSecret(name: SecretName, value: string): Promise<void> {
    const trimmed = value.trim()
    const valid =
      trimmed.length > 0 && trimmed.length <= MAX_SECRET_CHARS && /^[\x21-\x7e]+$/.test(trimmed)
    // Never echo the value back: it is (or contains) a secret.
    if (!valid) throw new ServiceError('invalid_input', INVALID_SECRET[name])
    await this.deps.secrets.set(SECRET_KEYS[name], trimmed)
    this.forgetModel()
    this.modelLists.clear()
    this.deps.logger.info('secret stored', { secret: name })
    this.record('neutral', `Saved the ${SECRET_LABELS[name]}`)
  }

  async deleteSecret(name: SecretName): Promise<void> {
    await this.deps.secrets.delete(SECRET_KEYS[name])
    this.forgetModel()
    this.modelLists.clear()
    this.deps.logger.info('secret deleted', { secret: name })
    this.record('neutral', `Removed the ${SECRET_LABELS[name]}`)
  }

  /** Sets the daily token limit; `null` turns it off. */
  async setDailyTokenLimit(limit: number | null): Promise<void> {
    if (
      limit !== null &&
      (!Number.isInteger(limit) || limit < MIN_DAILY_TOKEN_LIMIT || limit > MAX_DAILY_TOKEN_LIMIT)
    ) {
      throw new ServiceError(
        'invalid_input',
        `The daily limit must be a whole number from ${MIN_DAILY_TOKEN_LIMIT.toLocaleString('en')} to ${MAX_DAILY_TOKEN_LIMIT.toLocaleString('en')} tokens`
      )
    }
    await this.usage.setLimit(limit)
    this.deps.logger.info('daily token limit changed', { limit })
    this.record(
      'neutral',
      'Changed the daily token limit',
      limit === null ? 'No limit' : `${limit.toLocaleString('en')} tokens`
    )
  }

  /** Undoes an "Always allow": the tool asks for approval again. */
  async revokeAlways(toolName: string): Promise<void> {
    if (this.deps.registry.get(toolName)?.effect !== 'write') {
      throw new ServiceError('invalid_input', 'No write tool with that name')
    }
    await this.approvals.revoke(toolName)
    this.deps.logger.info('always-allow revoked', { tool: toolName })
    this.record('neutral', 'Revoked "Always allow"', toolName)
  }

  /** The next run builds the model again, e.g. with a new API key. */
  private forgetModel(): void {
    if (!this.deps.model) this.model = undefined
  }

  /** Starts a run and returns its id. Events follow through `onEvent`. */
  startRun(conversationId: string, text: string): string {
    if (
      conversationId.length === 0 ||
      conversationId.length > MAX_ID_CHARS ||
      !INVESTIGATION_ID_PATTERN.test(conversationId)
    ) {
      throw new ServiceError('invalid_input', 'Invalid conversation id')
    }
    if (text.length === 0 || text.length > MAX_TEXT_CHARS) {
      throw new ServiceError('invalid_input', `Messages must be 1 to ${MAX_TEXT_CHARS} characters`)
    }
    for (const run of this.runs.values()) {
      if (run.conversationId === conversationId) {
        throw new ServiceError('conversation_busy', 'A run is already active in this conversation')
      }
    }

    const runId = (this.deps.newId ?? (() => crypto.randomUUID()))()
    const controller = new AbortController()
    const confirmation = new ChannelConfirmation((event) => this.emit(runId, event, conversationId))
    this.runs.set(runId, { conversationId, controller, confirmation })
    void this.run(runId, conversationId, text, controller.signal, confirmation).then((terminal) => {
      this.runs.delete(runId)
      this.emit(runId, terminal, conversationId)
    })
    return runId
  }

  cancelRun(runId: string): void {
    const run = this.runs.get(runId)
    if (!run) throw new ServiceError('run_not_found', 'No active run with that id')
    run.controller.abort()
  }

  /** Answers a pending approval. Only an explicit user action should call this. */
  respondConfirmation(runId: string, toolCallId: string, decision: Decision): void {
    const run = this.runs.get(runId)
    if (!run) throw new ServiceError('run_not_found', 'No active run with that id')
    const toolName = run.confirmation.respond(toolCallId, decision)
    if (!toolName) {
      throw new ServiceError('confirmation_not_found', 'No pending confirmation for that call')
    }
    if (decision.approved) {
      const scope = decision.scope ?? 'once'
      const how = { once: 'once', task: 'for this task', always: 'always' }[scope]
      this.record('accent', `Approved ${how}`, toolName, run.conversationId)
    }
  }

  /** Stops every run (e.g. when the app quits). Pending approvals are never executed. */
  cancelAll(): void {
    for (const run of this.runs.values()) run.controller.abort()
  }

  private emit(runId: string, event: RunEvent, investigationId?: string): void {
    this.deps.onEvent({ runId, event })
    this.recordEvent(event, investigationId)
  }

  private async run(
    runId: string,
    conversationId: string,
    text: string,
    signal: AbortSignal,
    confirmation: Confirmation
  ): Promise<RunEvent> {
    const { registry, secrets, clock, logger } = this.deps
    const existingRecord = await this.investigationStore.get(conversationId)
    let history = this.conversations.get(conversationId)
    if (!history) {
      history = existingRecord ? [...existingRecord.messages] : []
      this.conversations.set(conversationId, history)
    }

    let runRedactedCount = 0
    const runRedactedLabels = new Set<string>()
    let detectedSentryIssue: string | null = existingRecord?.sentryIssue ?? null
    let detectedRepo: string | null = existingRecord?.repo ?? null

    const emit = (event: RunEvent): void => {
      if (event.type === 'redacted') {
        runRedactedCount += event.hidden.length
        for (const label of event.hidden) runRedactedLabels.add(label)
      } else if (event.type === 'tool_call') {
        const meta = extractMetadataFromToolCall(event.toolName, event.input)
        if (meta.sentryIssue) {
          detectedSentryIssue = preferSentryIssue(meta.sentryIssue, detectedSentryIssue)
        }
        if (meta.repo) detectedRepo = meta.repo
      } else if (event.type === 'tool_result') {
        const meta = extractMetadataFromToolResult(event.toolName, event.result)
        if (meta.sentryIssue) {
          detectedSentryIssue = preferSentryIssue(meta.sentryIssue, detectedSentryIssue)
        }
        if (meta.repo) detectedRepo = meta.repo
      }
      this.emit(runId, event, conversationId)
    }

    try {
      // Built per run, so a key or PII setting changed a moment ago is picked up too.
      const redactor = await Redactor.fromStore(
        secrets,
        (Object.keys(SECRET_KEYS) as SecretName[]).map((name) => ({
          label: SECRET_LABELS[name],
          key: SECRET_KEYS[name]
        })),
        { maskPii: await this.piiMasking() }
      )
      const message = redactor.text(text)
      const promptSentry = extractSentryIssueFromText(message.text)
      if (promptSentry) detectedSentryIssue = preferSentryIssue(promptSentry, detectedSentryIssue)
      const promptRepo = extractRepoFromText(message.text)
      if (promptRepo && !detectedRepo) detectedRepo = promptRepo

      this.record('neutral', 'You asked', message.text, conversationId)
      if (message.hidden.length > 0) {
        emit({ type: 'redacted', source: 'message', hidden: message.hidden })
      }
      // Work on a copy: only a completed run changes the conversation.
      const working: ModelMessage[] = [...history, { role: 'user', content: message.text }]
      const remaining = await this.usage.remaining()
      if (remaining === 0) {
        const { tokensToday, limit } = await this.usage.today()
        return {
          type: 'error',
          message: `You've reached today's token limit (${tokensToday.toLocaleString('en')} of ${(limit ?? 0).toLocaleString('en')}). Raise it in Settings, or try again tomorrow.`
        }
      }
      const config = await this.modelConfig()
      this.model ??= await createModel(config, secrets)
      if (signal.aborted) return { type: 'done', reason: 'cancelled' }
      const task = new TaskSafety()
      const reason = await runAgent({
        model: this.model,
        modelId: config.modelId ?? 'mock',
        provider: config.provider,
        registry,
        // A task is one run: its grants and untrusted reads end with it.
        runtime: {
          confirmation,
          secrets,
          preferences: this.preferences,
          clock,
          logger,
          approvals: this.approvals,
          task,
          demoMode: config.provider === 'mock',
          redact: (toolName, result, toolCallId) => {
            const redacted = redactor.json(result)
            if (redacted.hidden.length > 0) {
              emit({
                type: 'redacted',
                source: 'tool',
                toolName,
                ...(toolCallId ? { toolCallId } : {}),
                hidden: redacted.hidden
              })
            }
            return redacted.value
          }
        },
        history: working,
        signal,
        tokenBudget: remaining ?? undefined,
        onUsage: async (tokens) => emit({ type: 'usage', ...(await this.usage.add(tokens)) }),
        onEvent: (event: AgentEvent) => emit(event)
      })
      history.splice(0, history.length, ...working)

      const nowIso = clock.now().toISOString()
      const record: InvestigationRecord = {
        id: conversationId,
        title: existingRecord?.title || deriveInvestigationTitle(message.text, detectedSentryIssue),
        createdAt: existingRecord?.createdAt ?? nowIso,
        updatedAt: nowIso,
        sentryIssue: detectedSentryIssue,
        repo: detectedRepo,
        model: describeModel(config),
        redactedCount: (existingRecord?.redactedCount ?? 0) + runRedactedCount,
        redactedLabels: uniqueStrings([
          ...(existingRecord?.redactedLabels ?? []),
          ...runRedactedLabels
        ]),
        untrustedSources: uniqueStrings([
          ...(existingRecord?.untrustedSources ?? []),
          ...task.untrustedSources
        ]),
        messageCount: history.length,
        messages: [...history]
      }
      try {
        await this.investigationStore.save(record)
      } catch (error) {
        logger.warn('investigation not saved', {
          conversationId,
          error: error instanceof Error ? error.message : String(error)
        })
      }
      return { type: 'done', reason }
    } catch (error) {
      if (error instanceof RunCancelledError || signal.aborted)
        return { type: 'done', reason: 'cancelled' }
      if (error instanceof ModelError) return { type: 'error', message: error.message }
      logger.error('run failed', {
        runId,
        error: error instanceof Error ? error.message : String(error)
      })
      return { type: 'error', message: 'The run failed. See logs.' }
    }
  }
}

const SENTRY_SHORT_ID_RE = /\b([A-Z][A-Z0-9_]{1,19}-\d{1,8})\b/
const REPO_MENTION_RE = /\b([A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100})\b/

function extractSentryIssueFromText(text: string): string | null {
  const match = SENTRY_SHORT_ID_RE.exec(text)
  return match ? match[1] : null
}

function extractRepoFromText(text: string): string | null {
  for (const match of text.matchAll(new RegExp(REPO_MENTION_RE.source, 'g'))) {
    const candidate = match[1]
    if (candidate && isValidRepo(candidate) && !candidate.includes('://')) return candidate
  }
  return null
}

function extractMetadataFromToolCall(
  toolName: string,
  input: JsonValue
): { sentryIssue?: string; repo?: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const obj = input as Record<string, unknown>
  const meta: { sentryIssue?: string; repo?: string } = {}
  if (
    toolName.startsWith('github_') &&
    typeof obj['repo'] === 'string' &&
    isValidRepo(obj['repo'])
  ) {
    meta.repo = obj['repo']
  }
  if (toolName.startsWith('sentry_') && typeof obj['issue_id'] === 'string' && obj['issue_id']) {
    meta.sentryIssue = obj['issue_id']
  }
  return meta
}

function extractMetadataFromToolResult(
  toolName: string,
  result: JsonValue
): { sentryIssue?: string; repo?: string } {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return {}
  const obj = result as Record<string, unknown>
  const meta: { sentryIssue?: string; repo?: string } = {}
  if (
    toolName.startsWith('github_') &&
    typeof obj['repo'] === 'string' &&
    isValidRepo(obj['repo'])
  ) {
    meta.repo = obj['repo']
  }
  if (toolName.startsWith('sentry_')) {
    if (typeof obj['short_id'] === 'string' && obj['short_id']) {
      meta.sentryIssue = obj['short_id']
    } else if (
      obj['issue'] &&
      typeof obj['issue'] === 'object' &&
      !Array.isArray(obj['issue']) &&
      typeof (obj['issue'] as Record<string, unknown>)['short_id'] === 'string'
    ) {
      meta.sentryIssue = String((obj['issue'] as Record<string, unknown>)['short_id'])
    }
  }
  return meta
}

/** Prefers human-readable Sentry short IDs (e.g. CHECKOUT-412) over numeric issue IDs. */
function preferSentryIssue(candidate: string, current: string | null): string {
  if (!current) return candidate
  const candidateIsShort = SENTRY_SHORT_ID_RE.test(candidate)
  const currentIsShort = SENTRY_SHORT_ID_RE.test(current)
  if (candidateIsShort && !currentIsShort) return candidate
  if (!candidateIsShort && currentIsShort) return current
  return candidate
}

function deriveInvestigationTitle(redactedPrompt: string, sentryIssue: string | null): string {
  const firstLine = redactedPrompt.split(/\r?\n/, 1)[0]?.replace(/\s+/g, ' ').trim() ?? ''
  const max = 80
  if (firstLine.length > 0) {
    return firstLine.length > max ? `${firstLine.slice(0, max - 1)}…` : firstLine
  }
  return sentryIssue ? `Incident ${sentryIssue}` : 'Untitled investigation'
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)]
}

/**
 * The approval port for one run: emits `confirmation_request` and waits for
 * `respondConfirmation`. If the run is stopped, the wait settles as a rejection and the
 * registry never runs the tool.
 */
class ChannelConfirmation implements Confirmation {
  private readonly pending = new Map<
    string,
    { toolName: string; settle: (decision: Decision) => void }
  >()

  constructor(private readonly emit: (event: RunEvent) => void) {}

  request(request: ConfirmationRequest, signal?: AbortSignal): Promise<Decision> {
    return new Promise((resolve) => {
      const settle = (decision: Decision): void => {
        this.pending.delete(request.toolCallId)
        resolve(decision)
      }
      this.pending.set(request.toolCallId, { toolName: request.toolName, settle })
      signal?.addEventListener(
        'abort',
        () => settle({ approved: false, reason: 'The run was stopped.' }),
        {
          once: true
        }
      )
      this.emit({ type: 'confirmation_request', ...request })
    })
  }

  notifyAutoApproved(toolCallId: string, toolName: string, scope: 'task' | 'always'): void {
    this.emit({ type: 'auto_approved', toolCallId, toolName, scope })
  }

  /** Settles a pending approval; returns its tool name, or undefined if none was pending. */
  respond(toolCallId: string, decision: Decision): string | undefined {
    const pending = this.pending.get(toolCallId)
    if (!pending) return undefined
    pending.settle(decision)
    return pending.toolName
  }
}
