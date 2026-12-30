/**
 * The only bridge between the renderer and the agent: channel names and payload types shared
 * by main, preload and renderer. The renderer is untrusted; main validates every payload.
 */
import type {
  ActivityEntry,
  Decision,
  IncidentList,
  IncidentListQuery,
  InvestigationDetail,
  InvestigationSummary,
  ModelList,
  PostmortemDocument,
  Provider,
  RunEventParams,
  SecretName,
  SentryConfig,
  Settings,
  TriagePlaybook,
  WatchdogConfig,
  WatchdogStatus
} from '../core/service'

export type {
  ActivityEntry,
  ActivityTone,
  ApprovalScope,
  Decision,
  DoneReason,
  IncidentList,
  IncidentListQuery,
  IncidentSummary,
  InvestigationDetail,
  InvestigationSummary,
  ModelList,
  ModelOption,
  PostmortemDocument,
  Provider,
  RestoredMessage,
  RestoredToolCall,
  RunEvent,
  RunEventParams,
  SecretName,
  SentryConfig,
  SentrySort,
  SentryStatsPeriod,
  Settings,
  ToolInfo,
  TriagePlaybook,
  UsageToday,
  WatchdogAlert,
  WatchdogAlertReason,
  WatchdogConfig,
  WatchdogRunState,
  WatchdogStatus
} from '../core/service'

export type PostmortemExportMode = 'save' | 'markdown'

export interface PostmortemExportResult extends PostmortemDocument {
  /** True when saved to disk via the native Save dialog. */
  saved: boolean
  /** Chosen destination path when `saved` is true. */
  filePath?: string
}

export const Channels = {
  info: 'agent:info',
  settings: 'agent:settings',
  setSecret: 'agent:set-secret',
  deleteSecret: 'agent:delete-secret',
  startRun: 'agent:start-run',
  cancelRun: 'agent:cancel-run',
  respond: 'agent:respond',
  revokeAlways: 'agent:revoke-always',
  setTokenLimit: 'agent:set-token-limit',
  setPiiMasking: 'agent:set-pii-masking',
  setSentryConfig: 'agent:set-sentry-config',
  setGithubAllowedWriteRepos: 'agent:set-github-allowed-write-repos',
  setSlackAllowedWriteChannels: 'agent:set-slack-allowed-write-channels',
  setLinearAllowedWriteTeams: 'agent:set-linear-allowed-write-teams',
  setPlaybooks: 'agent:set-playbooks',
  setWatchdogConfig: 'agent:set-watchdog-config',
  watchdogStatus: 'agent:watchdog-status',
  checkWatchdogNow: 'agent:check-watchdog-now',
  markWatchdogRead: 'agent:mark-watchdog-read',
  listIncidents: 'agent:list-incidents',
  listInvestigations: 'agent:list-investigations',
  getInvestigation: 'agent:get-investigation',
  deleteInvestigation: 'agent:delete-investigation',
  exportPostmortem: 'agent:export-postmortem',
  activity: 'agent:activity',
  setModel: 'agent:set-model',
  listModels: 'agent:list-models',
  transcribeAudio: 'agent:transcribe-audio',
  /** main → renderer */
  runEvent: 'agent:run-event',
  /** main → renderer: a new activity entry */
  activityEvent: 'agent:activity-event',
  /** main → renderer: watchdog status / unread alert update */
  watchdogEvent: 'agent:watchdog-event',
  /** main → renderer: open Triage queue (optionally focused on an issue ID) */
  openIncidentEvent: 'agent:open-incident-event'
} as const

/** Errors cross IPC as data, so the user-facing message survives. */
export type Result<T> =
  { ok: true; value: T } | { ok: false; error: { code: string; message: string } }

export interface AgentInfo {
  version: string
  /** Set when the configuration is invalid; the UI shows it and runs are refused. */
  configError: string | null
}

/** What `window.agent` offers the renderer. Nothing else from Electron or Node is exposed. */
export interface AgentApi {
  info(): Promise<Result<AgentInfo>>
  settings(): Promise<Result<Settings>>
  /** Write-only: the value is stored in the OS keychain and never sent back. */
  setSecret(name: SecretName, value: string): Promise<Result<null>>
  deleteSecret(name: SecretName): Promise<Result<null>>
  startRun(conversationId: string, text: string): Promise<Result<{ runId: string }>>
  cancelRun(runId: string): Promise<Result<null>>
  /** Answers an approval card. Only an explicit click may call this. */
  respond(runId: string, toolCallId: string, decision: Decision): Promise<Result<null>>
  /** Makes an always-allowed write tool ask again. */
  revokeAlways(toolName: string): Promise<Result<null>>
  /** Sets the daily token limit; `null` turns it off. */
  setTokenLimit(limit: number | null): Promise<Result<null>>
  /** Turns PII masking (emails and IP addresses) on or off. Secret redaction stays always on. */
  setPiiMasking(enabled: boolean): Promise<Result<null>>
  /** Saves Sentry organization, project, and HTTPS hostname. */
  setSentryConfig(config: SentryConfig): Promise<Result<null>>
  /** Saves the optional allowlist of `owner/name` repos GitHub write tools may target. */
  setGithubAllowedWriteRepos(repos: string[]): Promise<Result<null>>
  /** Saves the optional allowlist of Slack channels (`#name` or ID) write tools may target. */
  setSlackAllowedWriteChannels(channels: string[]): Promise<Result<null>>
  /** Saves the optional allowlist of Linear team keys (e.g. `ENG`, `OPS`) write tools may target. */
  setLinearAllowedWriteTeams(teams: string[]): Promise<Result<null>>
  /** Saves reusable local triage playbooks. */
  setPlaybooks(playbooks: TriagePlaybook[]): Promise<Result<null>>
  /** Saves background Sentry watchdog & notification settings. */
  setWatchdogConfig(config: WatchdogConfig): Promise<Result<null>>
  /** Current background watchdog status and unread alerts. */
  watchdogStatus(): Promise<Result<WatchdogStatus>>
  /** Runs an immediate read-only Sentry watchdog poll and returns the updated status. */
  checkWatchdogNow(): Promise<Result<WatchdogStatus>>
  /** Marks all (or a specific) watchdog alerts as read. */
  markWatchdogRead(issueId?: string): Promise<Result<WatchdogStatus>>
  /** Active Sentry incidents for the Incidents Queue (or offline demo issues in mock mode). */
  listIncidents(options?: IncidentListQuery): Promise<Result<IncidentList>>
  /** Saved investigations, newest first. */
  listInvestigations(limit?: number): Promise<Result<InvestigationSummary[]>>
  /** Loads one saved investigation and its restored chat messages. */
  getInvestigation(id: string): Promise<Result<InvestigationDetail | null>>
  /** Deletes a saved investigation (fails if a run is active in it). */
  deleteInvestigation(id: string): Promise<Result<null>>
  /** Builds (and optionally saves via native dialog) a Markdown postmortem for an investigation. */
  exportPostmortem(
    conversationId: string,
    mode?: PostmortemExportMode
  ): Promise<Result<PostmortemExportResult>>
  /** The activity log, newest first. */
  activity(): Promise<Result<ActivityEntry[]>>
  /** Switches provider and model for the next message. `modelId` is ignored for `mock`. */
  setModel(provider: Provider, modelId: string | null): Promise<Result<null>>
  /** The models a provider offers to the saved key, read from its API. */
  listModels(provider: Provider): Promise<Result<ModelList>>
  /** Transcribes a short recorded audio clip for voice typing in Chat. */
  transcribeAudio?(audioBase64: string, mimeType: string): Promise<Result<{ text: string }>>
  /** Returns an unsubscribe function. */
  onRunEvent(listener: (params: RunEventParams) => void): () => void
  /** New activity entries as they're recorded. Returns an unsubscribe function. */
  onActivity(listener: (entry: ActivityEntry) => void): () => void
  /** Watchdog status updates pushed from main. Returns an unsubscribe function. */
  onWatchdogStatus?(listener: (status: WatchdogStatus) => void): () => void
  /** Requests from tray/notification clicks to open an incident in Triage queue. */
  onOpenIncident?(listener: (issueId: string | null) => void): () => void
}
