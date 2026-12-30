/**
 * IPC request handlers, with every payload validated by zod. No Electron imports, so they can
 * be tested directly; `ipc.ts` registers them with `ipcMain`.
 */
import { z } from 'zod'
import { ServiceError, type AgentService, type PostmortemDocument } from '../core/service'
import { initialWatchdogStatus } from '../core/watchdog'
import {
  Channels,
  type AgentInfo,
  type PostmortemExportResult,
  type Result,
  type WatchdogStatus
} from '../shared/ipc-contract'

const Id = z.string().min(1).max(128)
const InvestigationId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const SecretName = z.enum([
  'gemini_api_key',
  'github_token',
  'sentry_token',
  'slack_token',
  'linear_token'
])
const ToolName = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/)
const Decision = z.discriminatedUnion('approved', [
  z
    .object({ approved: z.literal(true), scope: z.enum(['once', 'task', 'always']).optional() })
    .strict(),
  z.object({ approved: z.literal(false), reason: z.string().max(500).optional() }).strict()
])

const schemas = {
  [Channels.info]: z.undefined(),
  [Channels.settings]: z.undefined(),
  [Channels.activity]: z.undefined(),
  [Channels.setModel]: z
    .object({
      provider: z.enum(['mock', 'gemini']),
      modelId: z.string().max(200).nullable()
    })
    .strict(),
  [Channels.listModels]: z.object({ provider: z.enum(['mock', 'gemini']) }).strict(),
  [Channels.transcribeAudio]: z
    .object({
      audioBase64: z.string().min(1).max(7_000_000),
      mimeType: z.string().min(1).max(100)
    })
    .strict(),
  [Channels.setSecret]: z.object({ name: SecretName, value: z.string().max(4096) }).strict(),
  [Channels.deleteSecret]: z.object({ name: SecretName }).strict(),
  [Channels.startRun]: z
    .object({ conversationId: Id, text: z.string().min(1).max(32_000) })
    .strict(),
  [Channels.cancelRun]: z.object({ runId: Id }).strict(),
  [Channels.respond]: z.object({ runId: Id, toolCallId: Id, decision: Decision }).strict(),
  [Channels.revokeAlways]: z.object({ toolName: ToolName }).strict(),
  [Channels.setTokenLimit]: z
    .object({ limit: z.number().int().positive().max(1_000_000_000).nullable() })
    .strict(),
  [Channels.setPiiMasking]: z.object({ enabled: z.boolean() }).strict(),
  [Channels.setSentryConfig]: z
    .object({
      org: z.string().max(128),
      project: z.string().max(128),
      host: z.string().max(255)
    })
    .strict(),
  [Channels.setGithubAllowedWriteRepos]: z
    .object({
      repos: z.array(z.string().max(150)).max(50)
    })
    .strict(),
  [Channels.setSlackAllowedWriteChannels]: z
    .object({
      channels: z.array(z.string().max(100)).max(50)
    })
    .strict(),
  [Channels.setLinearAllowedWriteTeams]: z
    .object({
      teams: z.array(z.string().max(24)).max(50)
    })
    .strict(),
  [Channels.setPlaybooks]: z
    .object({
      playbooks: z
        .array(
          z
            .object({
              id: z.string().min(1).max(64),
              name: z.string().min(1).max(80),
              description: z.string().max(200),
              prompt: z.string().min(1).max(4000),
              tag: z.string().max(24),
              builtIn: z.boolean().optional()
            })
            .strict()
        )
        .max(30)
    })
    .strict(),
  [Channels.setWatchdogConfig]: z
    .object({
      enabled: z.boolean(),
      intervalMinutes: z.number().int().min(1).max(60),
      notifyOnFatal: z.boolean(),
      notifyOnSpike: z.boolean(),
      spikeThreshold: z.number().int().min(10).max(1_000_000),
      quietHoursEnabled: z.boolean(),
      quietHoursStart: z.number().int().min(0).max(23),
      quietHoursEnd: z.number().int().min(0).max(23),
      keepInTray: z.boolean()
    })
    .strict(),
  [Channels.watchdogStatus]: z.undefined(),
  [Channels.checkWatchdogNow]: z.undefined(),
  [Channels.markWatchdogRead]: z
    .object({ issueId: z.string().min(1).max(128).optional() })
    .strict()
    .optional(),
  [Channels.listIncidents]: z
    .object({
      query: z.string().max(200).optional(),
      statsPeriod: z.enum(['1h', '24h', '7d', '14d', '30d']).optional(),
      sort: z.enum(['date', 'new', 'freq', 'user']).optional(),
      limit: z.number().int().min(1).max(25).optional()
    })
    .strict()
    .optional(),
  [Channels.listInvestigations]: z
    .object({ limit: z.number().int().min(1).max(100).optional() })
    .strict()
    .optional(),
  [Channels.getInvestigation]: z.object({ id: InvestigationId }).strict(),
  [Channels.deleteInvestigation]: z.object({ id: InvestigationId }).strict(),
  [Channels.exportPostmortem]: z
    .object({
      conversationId: InvestigationId,
      mode: z.enum(['save', 'markdown']).optional()
    })
    .strict()
} as const

export type Handler = (payload: unknown) => Promise<Result<unknown>>

export interface WatchdogController {
  status(): WatchdogStatus
  checkNow(): Promise<WatchdogStatus>
  markRead(issueId?: string): WatchdogStatus
}

export interface HandlerOptions {
  /** Optional host hook to show a Save dialog and write the postmortem `.md` file to disk. */
  savePostmortem?: (doc: PostmortemDocument) => Promise<{ saved: boolean; filePath?: string }>
  /** Optional background Sentry watchdog controller hosted by the main process. */
  watchdog?: WatchdogController
}

export function createHandlers(
  service: AgentService | null,
  info: AgentInfo,
  options: HandlerOptions = {}
): Record<string, Handler> {
  const handle =
    <S extends z.ZodType>(
      schema: S,
      run: (input: z.output<S>, agent: AgentService) => unknown | Promise<unknown>
    ) =>
    async (payload: unknown): Promise<Result<unknown>> => {
      const parsed = schema.safeParse(payload)
      // Never echo the payload back: it may contain a secret.
      if (!parsed.success) return fail('invalid_input', 'Invalid request')
      if (!service) return fail('unavailable', info.configError ?? 'The agent is not running')
      try {
        const value = await run(parsed.data, service)
        return { ok: true, value: value ?? null }
      } catch (error) {
        if (error instanceof ServiceError) return fail(error.code, error.message)
        return fail('internal', 'Something went wrong. See logs.')
      }
    }

  return {
    [Channels.info]: async (payload) =>
      schemas[Channels.info].safeParse(payload).success
        ? { ok: true, value: info }
        : fail('invalid_input', 'Invalid request'),
    [Channels.settings]: handle(schemas[Channels.settings], (_, s) => s.settings()),
    [Channels.activity]: handle(schemas[Channels.activity], (_, s) => s.activity()),
    [Channels.setModel]: handle(schemas[Channels.setModel], ({ provider, modelId }, s) =>
      s.setModel(provider, modelId)
    ),
    [Channels.listModels]: handle(schemas[Channels.listModels], ({ provider }, s) =>
      s.listModels(provider)
    ),
    [Channels.transcribeAudio]: handle(
      schemas[Channels.transcribeAudio],
      async ({ audioBase64, mimeType }, s) => ({
        text: await s.transcribeAudio(audioBase64, mimeType)
      })
    ),
    [Channels.setSecret]: handle(schemas[Channels.setSecret], ({ name, value }, s) =>
      s.setSecret(name, value)
    ),
    [Channels.deleteSecret]: handle(schemas[Channels.deleteSecret], ({ name }, s) =>
      s.deleteSecret(name)
    ),
    [Channels.startRun]: handle(schemas[Channels.startRun], ({ conversationId, text }, s) => ({
      runId: s.startRun(conversationId, text)
    })),
    [Channels.cancelRun]: handle(schemas[Channels.cancelRun], ({ runId }, s) => s.cancelRun(runId)),
    [Channels.respond]: handle(schemas[Channels.respond], ({ runId, toolCallId, decision }, s) =>
      s.respondConfirmation(runId, toolCallId, decision)
    ),
    [Channels.revokeAlways]: handle(schemas[Channels.revokeAlways], ({ toolName }, s) =>
      s.revokeAlways(toolName)
    ),
    [Channels.setTokenLimit]: handle(schemas[Channels.setTokenLimit], ({ limit }, s) =>
      s.setDailyTokenLimit(limit)
    ),
    [Channels.setPiiMasking]: handle(schemas[Channels.setPiiMasking], ({ enabled }, s) =>
      s.setPiiMasking(enabled)
    ),
    [Channels.setSentryConfig]: handle(schemas[Channels.setSentryConfig], (config, s) =>
      s.setSentryConfig(config)
    ),
    [Channels.setGithubAllowedWriteRepos]: handle(
      schemas[Channels.setGithubAllowedWriteRepos],
      ({ repos }, s) => s.setGithubAllowedWriteRepos(repos)
    ),
    [Channels.setSlackAllowedWriteChannels]: handle(
      schemas[Channels.setSlackAllowedWriteChannels],
      ({ channels }, s) => s.setSlackAllowedWriteChannels(channels)
    ),
    [Channels.setLinearAllowedWriteTeams]: handle(
      schemas[Channels.setLinearAllowedWriteTeams],
      ({ teams }, s) => s.setLinearAllowedWriteTeams(teams)
    ),
    [Channels.setPlaybooks]: handle(schemas[Channels.setPlaybooks], ({ playbooks }, s) =>
      s.setPlaybooks(playbooks)
    ),
    [Channels.setWatchdogConfig]: handle(schemas[Channels.setWatchdogConfig], (config, s) =>
      s.setWatchdogConfig(config)
    ),
    [Channels.watchdogStatus]: handle(schemas[Channels.watchdogStatus], () =>
      options.watchdog ? options.watchdog.status() : initialWatchdogStatus(false)
    ),
    [Channels.checkWatchdogNow]: handle(schemas[Channels.checkWatchdogNow], async () =>
      options.watchdog ? options.watchdog.checkNow() : initialWatchdogStatus(false)
    ),
    [Channels.markWatchdogRead]: handle(schemas[Channels.markWatchdogRead], (input) =>
      options.watchdog ? options.watchdog.markRead(input?.issueId) : initialWatchdogStatus(false)
    ),
    [Channels.listIncidents]: handle(schemas[Channels.listIncidents], (options, s) =>
      s.listIncidents(options)
    ),
    [Channels.listInvestigations]: handle(schemas[Channels.listInvestigations], (input, s) =>
      s.listInvestigations(input?.limit)
    ),
    [Channels.getInvestigation]: handle(schemas[Channels.getInvestigation], ({ id }, s) =>
      s.getInvestigation(id)
    ),
    [Channels.deleteInvestigation]: handle(schemas[Channels.deleteInvestigation], ({ id }, s) =>
      s.deleteInvestigation(id)
    ),
    [Channels.exportPostmortem]: handle(
      schemas[Channels.exportPostmortem],
      async ({ conversationId, mode }, s): Promise<PostmortemExportResult> => {
        const doc = await s.exportPostmortem(conversationId)
        if ((mode ?? 'save') === 'save' && options.savePostmortem) {
          const outcome = await options.savePostmortem(doc)
          return {
            ...doc,
            saved: outcome.saved,
            ...(outcome.filePath ? { filePath: outcome.filePath } : {})
          }
        }
        return { ...doc, saved: false }
      }
    )
  }
}

function fail(code: string, message: string): Result<never> {
  return { ok: false, error: { code, message } }
}
