import { describe, expect, it } from 'vitest'
import { MockModel } from '../core/llm/mock'
import { MemorySecretStore, silentLogger } from '../core/ports'
import { AgentService, type RunEventParams } from '../core/service'
import { fixedClock } from '../core/testing'
import { ToolRegistry } from '../core/tools'
import { Channels } from '../shared/ipc-contract'
import { createHandlers } from './handlers'

function setup(): { handlers: ReturnType<typeof createHandlers>; events: RunEventParams[] } {
  const events: RunEventParams[] = []
  const service = new AgentService({
    config: { provider: 'mock' },
    registry: new ToolRegistry(),
    secrets: new MemorySecretStore(),
    clock: fixedClock,
    logger: silentLogger,
    model: MockModel.echo({ delayMs: 0 }),
    onEvent: (e) => events.push(e)
  })
  return { handlers: createHandlers(service, { version: '1.2.3', configError: null }), events }
}

describe('IPC handlers', () => {
  it('reject malformed payloads without echoing them', async () => {
    const { handlers } = setup()
    const bad = [
      [Channels.startRun, { conversationId: 'c' }],
      [Channels.startRun, { conversationId: 'c', text: 'hi', extra: true }],
      [Channels.setSecret, { name: 'aws_key', value: 'secret-value' }],
      [Channels.respond, { runId: 'r', toolCallId: 't', approved: 'yes' }],
      [
        Channels.respond,
        { runId: 'r', toolCallId: 't', decision: { approved: true, scope: 'forever' } }
      ],
      [
        Channels.respond,
        { runId: 'r', toolCallId: 't', decision: { approved: false, scope: 'always' } }
      ],
      [Channels.revokeAlways, { toolName: '../etc' }],
      [Channels.activity, { limit: 5 }],
      [Channels.setModel, { provider: 'openai', modelId: 'x' }],
      [Channels.setModel, { provider: 'claude', modelId: 'x' }],
      [Channels.setModel, { provider: 'gemini' }],
      [Channels.setModel, { provider: 'gemini', modelId: 'x'.repeat(201) }],
      [Channels.listModels, { provider: 'openai' }],
      [Channels.listModels, { provider: 'claude' }],
      [Channels.listModels, {}],
      [Channels.setTokenLimit, { limit: -1 }],
      [Channels.setTokenLimit, { limit: '1000000' }],
      [Channels.setTokenLimit, { limit: 1.5 }],
      [Channels.setPiiMasking, { enabled: 'yes' }],
      [Channels.setPiiMasking, {}],
      [Channels.setSentryConfig, { org: 'acme' }],
      [Channels.setSentryConfig, { org: 'acme', project: 'web', host: 'sentry.io', extra: true }],
      [Channels.setSentryConfig, { org: 123, project: 'web', host: 'sentry.io' }],
      [Channels.setGithubAllowedWriteRepos, { repos: 'acme/web' }],
      [Channels.setGithubAllowedWriteRepos, { repos: ['acme/web'], extra: true }],
      [
        Channels.setGithubAllowedWriteRepos,
        { repos: Array.from({ length: 51 }, () => 'acme/web') }
      ],
      [Channels.listIncidents, { statsPeriod: '99d' }],
      [Channels.listIncidents, { sort: 'invalid' }],
      [Channels.listIncidents, { limit: 100 }],
      [Channels.listIncidents, { extra: true }],
      [Channels.listInvestigations, { limit: 0 }],
      [Channels.listInvestigations, { limit: 101 }],
      [Channels.listInvestigations, { extra: true }],
      [Channels.getInvestigation, { id: '../escape' }],
      [Channels.getInvestigation, {}],
      [Channels.deleteInvestigation, { id: 'a/b' }],
      [Channels.exportPostmortem, { conversationId: '../bad' }],
      [Channels.exportPostmortem, { conversationId: 'c1', mode: 'pdf' }],
      [Channels.settings, { unexpected: 1 }],
      [Channels.cancelRun, 'r']
    ] as const
    for (const [channel, payload] of bad) {
      const result = await handlers[channel](payload)
      expect(result).toEqual({
        ok: false,
        error: { code: 'invalid_input', message: 'Invalid request' }
      })
      expect(JSON.stringify(result)).not.toContain('secret-value')
    }
  })

  it('start runs and stream events', async () => {
    const { handlers, events } = setup()
    const result = await handlers[Channels.startRun]({ conversationId: 'c', text: 'hi' })
    expect(result).toMatchObject({ ok: true, value: { runId: expect.any(String) } })
    await new Promise((r) => setTimeout(r, 50))
    expect(events.at(-1)?.event).toEqual({ type: 'done', reason: 'stop' })
  })

  it('pass service errors through as data', async () => {
    const { handlers } = setup()
    expect(await handlers[Channels.cancelRun]({ runId: 'missing' })).toEqual({
      ok: false,
      error: { code: 'run_not_found', message: 'No active run with that id' }
    })
    expect(
      await handlers[Channels.setSecret]({ name: 'github_token', value: 'has space' })
    ).toEqual({
      ok: false,
      error: { code: 'invalid_input', message: "That doesn't look like a GitHub token" }
    })
  })

  it('report settings without secret values', async () => {
    const { handlers } = setup()
    await handlers[Channels.setSecret]({ name: 'gemini_api_key', value: 'super-secret' })
    await handlers[Channels.setSecret]({ name: 'sentry_token', value: 'sentry-secret-val' })
    await handlers[Channels.setSentryConfig]({
      org: 'acme',
      project: 'checkout',
      host: 'us.sentry.io'
    })
    await handlers[Channels.setGithubAllowedWriteRepos]({
      repos: ['acme/web', 'acme/checkout']
    })
    await handlers[Channels.setPiiMasking]({ enabled: false })
    const result = await handlers[Channels.settings](undefined)
    expect(result).toMatchObject({
      ok: true,
      value: {
        geminiApiKeySet: true,
        githubAllowedWriteRepos: ['acme/web', 'acme/checkout'],
        sentryTokenSet: true,
        sentryOrg: 'acme',
        sentryProject: 'checkout',
        sentryHost: 'us.sentry.io',
        piiMasking: false
      }
    })
    expect(JSON.stringify(result)).not.toContain('super-secret')
    expect(JSON.stringify(result)).not.toContain('sentry-secret-val')
  })

  it('lists incidents with validated query options', async () => {
    const { handlers } = setup()
    const result = await handlers[Channels.listIncidents]({ statsPeriod: '24h', sort: 'freq' })
    expect(result).toMatchObject({
      ok: true,
      value: {
        status: 'ok',
        demo: true,
        org: 'acme-shop',
        project: 'checkout-api'
      }
    })
  })

  it('lists, loads, deletes investigations and exports postmortems with optional save hook', async () => {
    const savedDocs: string[] = []
    const events: RunEventParams[] = []
    const service = new AgentService({
      config: { provider: 'mock' },
      registry: new ToolRegistry(),
      secrets: new MemorySecretStore(),
      clock: fixedClock,
      logger: silentLogger,
      model: MockModel.echo({ delayMs: 0 }),
      onEvent: (e) => events.push(e)
    })
    const handlers = createHandlers(
      service,
      { version: '1.2.3', configError: null },
      {
        savePostmortem: async (doc) => {
          savedDocs.push(doc.filename)
          return { saved: true, filePath: `/tmp/${doc.filename}` }
        }
      }
    )

    await handlers[Channels.startRun]({
      conversationId: 'inv-ipc-1',
      text: 'Investigate CHECKOUT-412'
    })
    await new Promise((r) => setTimeout(r, 50))

    const listed = await handlers[Channels.listInvestigations](undefined)
    expect(listed).toMatchObject({
      ok: true,
      value: [expect.objectContaining({ id: 'inv-ipc-1', sentryIssue: 'CHECKOUT-412' })]
    })

    const detail = await handlers[Channels.getInvestigation]({ id: 'inv-ipc-1' })
    expect(detail).toMatchObject({
      ok: true,
      value: expect.objectContaining({
        id: 'inv-ipc-1',
        messages: [
          expect.objectContaining({ role: 'user', text: 'Investigate CHECKOUT-412' }),
          expect.objectContaining({ role: 'assistant' })
        ]
      })
    })

    const exported = await handlers[Channels.exportPostmortem]({
      conversationId: 'inv-ipc-1',
      mode: 'save'
    })
    expect(exported).toMatchObject({
      ok: true,
      value: expect.objectContaining({
        investigationId: 'inv-ipc-1',
        saved: true,
        filePath: expect.stringContaining('checkout-412.md')
      })
    })
    expect(savedDocs).toHaveLength(1)

    const mdOnly = await handlers[Channels.exportPostmortem]({
      conversationId: 'inv-ipc-1',
      mode: 'markdown'
    })
    expect(mdOnly).toMatchObject({ ok: true, value: expect.objectContaining({ saved: false }) })
    expect(savedDocs).toHaveLength(1)

    const del = await handlers[Channels.deleteInvestigation]({ id: 'inv-ipc-1' })
    expect(del).toEqual({ ok: true, value: null })
    expect(await handlers[Channels.listInvestigations](undefined)).toEqual({ ok: true, value: [] })
  })

  it('explain why when the agent could not start', async () => {
    const handlers = createHandlers(null, {
      version: '1',
      configError: 'LLM_PROVIDER=gemini needs LLM_MODEL_ID'
    })
    expect(await handlers[Channels.info](undefined)).toEqual({
      ok: true,
      value: { version: '1', configError: 'LLM_PROVIDER=gemini needs LLM_MODEL_ID' }
    })
    expect(await handlers[Channels.startRun]({ conversationId: 'c', text: 'hi' })).toEqual({
      ok: false,
      error: { code: 'unavailable', message: 'LLM_PROVIDER=gemini needs LLM_MODEL_ID' }
    })
  })
})
