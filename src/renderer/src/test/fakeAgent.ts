import { act } from '@testing-library/react'
import type {
  ActivityEntry,
  AgentApi,
  AgentInfo,
  Decision,
  IncidentList,
  IncidentListQuery,
  InvestigationDetail,
  InvestigationSummary,
  ModelList,
  PostmortemExportMode,
  PostmortemExportResult,
  Provider,
  Result,
  RunEvent,
  RunEventParams,
  SecretName,
  SentryConfig,
  Settings
} from '../../../shared/ipc-contract'

const ok = <T>(value: T): Promise<Result<T>> => Promise.resolve({ ok: true, value })

/** A stand-in for the preload bridge: records calls, keeps settings, lets a test push run events. */
export class FakeAgent implements AgentApi {
  calls: Array<[string, ...unknown[]]> = []
  /** Next setSecret fails with this message, if set. */
  rejectSecret: string | null = null
  private secrets = new Set<SecretName>()
  /** Tools the user chose "Always allow" for. */
  always = new Set<string>()
  /** The model choice as the settings report it. */
  model: { provider: Provider; modelId: string | null; source: 'settings' | 'default' } = {
    provider: 'mock',
    modelId: null,
    source: 'default'
  }
  /** Today's usage as the settings report it. */
  usage: { tokensToday: number; limit: number | null } = { tokensToday: 1234, limit: 1_000_000 }
  /** Whether PII masking is enabled. */
  piiMasking = true
  /** Saved Sentry org/project/host. */
  sentry: SentryConfig = { org: '', project: '', host: 'sentry.io' }
  /** Next setSentryConfig fails with this message, if set. */
  rejectSentryConfig: string | null = null
  /** Allowed GitHub write repositories. */
  githubAllowedWriteRepos: string[] = []
  /** Next setGithubAllowedWriteRepos fails with this message, if set. */
  rejectGithubAllowedWriteRepos: string | null = null
  private listeners = new Set<(params: RunEventParams) => void>()
  private activityListeners = new Set<(entry: ActivityEntry) => void>()
  /** The saved log, oldest first, as main would return it. */
  activityLog: ActivityEntry[] = []
  /** What `listIncidents` returns. Defaults to offline demo incidents. */
  incidentsResult: IncidentList = {
    status: 'ok',
    demo: true,
    org: 'acme-shop',
    project: 'checkout-api',
    issues: [
      {
        id: '904218',
        shortId: 'CHECKOUT-412',
        title: "TypeError: Cannot read properties of undefined (reading 'idempotencyKey')",
        culprit: 'chargeCustomer (/app/dist/services/checkout/charge.js)',
        level: 'fatal',
        status: 'unresolved',
        count: 1482,
        userCount: 319,
        firstSeen: '2026-12-01T13:58:04Z',
        lastSeen: '2026-12-01T14:28:12Z',
        project: 'checkout-api',
        assignedTo: null,
        permalink: 'https://sentry.io/organizations/acme-shop/issues/904218/',
        unhandled: true,
        errorType: 'TypeError'
      },
      {
        id: '904199',
        shortId: 'CHECKOUT-409',
        title: 'GatewayTimeoutError: Payment provider timed out after 5000ms',
        culprit: 'withPaymentRetry (/app/dist/services/checkout/retry.js)',
        level: 'error',
        status: 'unresolved',
        count: 214,
        userCount: 68,
        firstSeen: '2026-12-01T13:57:40Z',
        lastSeen: '2026-12-01T14:27:45Z',
        project: 'checkout-api',
        assignedTo: null,
        permalink: 'https://sentry.io/organizations/acme-shop/issues/904199/',
        unhandled: false,
        errorType: 'GatewayTimeoutError'
      }
    ]
  }
  constructor(private configError: string | null = null) {}

  info(): Promise<Result<AgentInfo>> {
    return ok({ version: '0.0.0-test', configError: this.configError })
  }
  settings(): Promise<Result<Settings>> {
    if (this.configError)
      return Promise.resolve({
        ok: false,
        error: { code: 'unavailable', message: this.configError }
      })
    return ok({
      llmProvider: this.model.provider,
      llmModelId: this.model.modelId,
      modelSource: this.model.source,
      geminiApiKeySet: this.secrets.has('gemini_api_key'),
      githubTokenSet: this.secrets.has('github_token'),
      githubAllowedWriteRepos: [...this.githubAllowedWriteRepos],
      sentryTokenSet: this.secrets.has('sentry_token'),
      sentryOrg: this.sentry.org,
      sentryProject: this.sentry.project,
      sentryHost: this.sentry.host,
      usage: { ...this.usage },
      piiMasking: this.piiMasking,
      tools: [
        {
          name: 'github_list_pull_requests',
          description: 'List PRs.',
          effect: 'read',
          alwaysAllowed: false,
          networkHosts: ['api.github.com']
        },
        {
          name: 'github_create_issue',
          description: 'Create an incident issue.',
          effect: 'write',
          alwaysAllowed: this.always.has('github_create_issue'),
          networkHosts: []
        }
      ]
    })
  }
  setSecret(name: SecretName, value: string): Promise<Result<null>> {
    this.calls.push(['setSecret', name, value])
    if (this.rejectSecret) {
      const message = this.rejectSecret
      this.rejectSecret = null
      return Promise.resolve({ ok: false, error: { code: 'invalid_input', message } })
    }
    this.secrets.add(name)
    return ok(null)
  }
  deleteSecret(name: SecretName): Promise<Result<null>> {
    this.calls.push(['deleteSecret', name])
    this.secrets.delete(name)
    return ok(null)
  }
  startRun(conversationId: string, text: string): Promise<Result<{ runId: string }>> {
    this.calls.push(['startRun', conversationId, text])
    return ok({ runId: 'run-1' })
  }
  cancelRun(runId: string): Promise<Result<null>> {
    this.calls.push(['cancelRun', runId])
    return ok(null)
  }
  respond(runId: string, toolCallId: string, decision: Decision): Promise<Result<null>> {
    this.calls.push(['respond', runId, toolCallId, decision])
    return ok(null)
  }
  setModel(provider: Provider, modelId: string | null): Promise<Result<null>> {
    this.calls.push(['setModel', provider, modelId])
    const key: SecretName | null = provider === 'gemini' ? 'gemini_api_key' : null
    if (key && !this.secrets.has(key)) {
      return Promise.resolve({
        ok: false,
        error: { code: 'invalid_input', message: 'Save the key first.' }
      })
    }
    this.model = { provider, modelId: key ? modelId : null, source: 'settings' }
    return ok(null)
  }
  /** What listModels returns, per provider. */
  modelLists: Partial<Record<Provider, ModelList>> = {}
  listModels(provider: Provider): Promise<Result<ModelList>> {
    this.calls.push(['listModels', provider])
    return ok(this.modelLists[provider] ?? { status: 'ok', models: [] })
  }
  setTokenLimit(limit: number | null): Promise<Result<null>> {
    this.calls.push(['setTokenLimit', limit])
    if (limit !== null && limit < 10_000) {
      return Promise.resolve({
        ok: false,
        error: { code: 'invalid_input', message: 'The daily limit must be at least 10,000 tokens' }
      })
    }
    this.usage = { ...this.usage, limit }
    return ok(null)
  }
  setPiiMasking(enabled: boolean): Promise<Result<null>> {
    this.calls.push(['setPiiMasking', enabled])
    this.piiMasking = enabled
    return ok(null)
  }
  setSentryConfig(config: SentryConfig): Promise<Result<null>> {
    this.calls.push(['setSentryConfig', config])
    if (this.rejectSentryConfig) {
      const message = this.rejectSentryConfig
      this.rejectSentryConfig = null
      return Promise.resolve({ ok: false, error: { code: 'invalid_input', message } })
    }
    this.sentry = {
      org: config.org.trim(),
      project: config.project.trim(),
      host: config.host.trim().toLowerCase() || 'sentry.io'
    }
    return ok(null)
  }
  setGithubAllowedWriteRepos(repos: string[]): Promise<Result<null>> {
    this.calls.push(['setGithubAllowedWriteRepos', repos])
    if (this.rejectGithubAllowedWriteRepos) {
      const message = this.rejectGithubAllowedWriteRepos
      this.rejectGithubAllowedWriteRepos = null
      return Promise.resolve({ ok: false, error: { code: 'invalid_input', message } })
    }
    this.githubAllowedWriteRepos = repos.map((r) => r.trim()).filter(Boolean)
    return ok(null)
  }
  revokeAlways(toolName: string): Promise<Result<null>> {
    this.calls.push(['revokeAlways', toolName])
    this.always.delete(toolName)
    return ok(null)
  }
  /** Saved investigations keyed by id, returned by `listInvestigations` / `getInvestigation`. */
  investigations: InvestigationDetail[] = []
  /** Optional override returned by `exportPostmortem`. */
  postmortemResult: PostmortemExportResult | null = null
  /** Next `exportPostmortem` error message, if set. */
  rejectPostmortem: string | null = null

  listIncidents(options?: IncidentListQuery): Promise<Result<IncidentList>> {
    this.calls.push(['listIncidents', options])
    return ok(this.incidentsResult)
  }
  listInvestigations(limit?: number): Promise<Result<InvestigationSummary[]>> {
    const sorted = [...this.investigations]
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, limit ?? 50)
      .map((item) => {
        const summary: InvestigationSummary = {
          id: item.id,
          title: item.title,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          sentryIssue: item.sentryIssue,
          repo: item.repo,
          model: item.model,
          redactedCount: item.redactedCount,
          redactedLabels: [...item.redactedLabels],
          untrustedSources: [...item.untrustedSources],
          messageCount: item.messageCount
        }
        return summary
      })
    return ok(sorted)
  }
  getInvestigation(id: string): Promise<Result<InvestigationDetail | null>> {
    this.calls.push(['getInvestigation', id])
    const found = this.investigations.find((item) => item.id === id) ?? null
    return ok(found)
  }
  deleteInvestigation(id: string): Promise<Result<null>> {
    this.calls.push(['deleteInvestigation', id])
    this.investigations = this.investigations.filter((item) => item.id !== id)
    return ok(null)
  }
  exportPostmortem(
    conversationId: string,
    mode?: PostmortemExportMode
  ): Promise<Result<PostmortemExportResult>> {
    this.calls.push(['exportPostmortem', conversationId, mode])
    if (this.rejectPostmortem) {
      const message = this.rejectPostmortem
      this.rejectPostmortem = null
      return Promise.resolve({ ok: false, error: { code: 'invalid_input', message } })
    }
    if (this.postmortemResult) return ok(this.postmortemResult)
    const found = this.investigations.find((item) => item.id === conversationId)
    const title = found?.title ?? 'Incident Triage'
    return ok({
      investigationId: conversationId,
      title,
      filename: `postmortem-2026-12-02-${conversationId}.md`,
      markdown: `# Incident Postmortem: ${title}\n\n## Audit Timeline\n`,
      saved: (mode ?? 'save') === 'save',
      filePath: (mode ?? 'save') === 'save' ? `/tmp/postmortem-${conversationId}.md` : undefined
    })
  }
  onRunEvent(listener: (params: RunEventParams) => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  activity(): Promise<Result<ActivityEntry[]>> {
    return ok([...this.activityLog].reverse())
  }
  onActivity(listener: (entry: ActivityEntry) => void): () => void {
    this.activityListeners.add(listener)
    return () => void this.activityListeners.delete(listener)
  }
  /** Records an entry and pushes it to the window, like main does. */
  record(entry: ActivityEntry): void {
    this.activityLog.push(entry)
    act(() => this.activityListeners.forEach((l) => l(entry)))
  }
  emit(event: RunEvent, runId = 'run-1'): void {
    act(() => this.listeners.forEach((l) => l({ runId, event })))
  }
}
