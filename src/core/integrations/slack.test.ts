import { describe, expect, it, vi } from 'vitest'
import { MemoryPreferenceStore, MemorySecretStore } from '../ports'
import { ApprovalPolicy, TaskSafety, ToolRegistry } from '../tools'
import {
  SLACK_ALLOWED_WRITE_CHANNELS_KEY,
  SLACK_TOKEN,
  SlackApi,
  isSlackChannelAllowed,
  slackTools,
  validateAllowedSlackChannels
} from './slack'

const silentLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined
}

function makeFetch(handler: (url: string, init?: RequestInit) => unknown): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    const body = handler(url, init)
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })
  }) as unknown as typeof fetch
}

describe('Slack integration', () => {
  it('validates and normalizes allowed Slack write channels', () => {
    const ok = validateAllowedSlackChannels([
      'incidents',
      '#Ops-Alerts',
      'C08INCIDENTS',
      'incidents'
    ])
    expect(ok).toEqual({ ok: true, value: ['#incidents', '#ops-alerts', 'C08INCIDENTS'] })

    expect(validateAllowedSlackChannels(['bad channel with spaces']).ok).toBe(false)
    expect(
      isSlackChannelAllowed(['#incidents'], {
        id: 'C08INCIDENTS',
        name: '#incidents',
        raw: '#incidents'
      })
    ).toBe(true)
    expect(
      isSlackChannelAllowed(['#incidents'], { id: 'C09GENERAL', name: '#general', raw: '#general' })
    ).toBe(false)
  })

  it('lists channels, reads history, and posts messages via SlackApi with Bearer auth', async () => {
    const requests: Array<{ url: string; auth: string | null; method: string }> = []
    const fetchFn = makeFetch((url, init) => {
      const headers = new Headers(init?.headers)
      requests.push({
        url,
        auth: headers.get('authorization'),
        method: init?.method ?? 'GET'
      })
      if (url.includes('conversations.list')) {
        return {
          ok: true,
          channels: [
            {
              id: 'C01INCIDENTS',
              name: 'incidents',
              is_private: false,
              num_members: 25,
              topic: { value: 'Prod incidents' },
              purpose: { value: 'Triage' }
            }
          ]
        }
      }
      if (url.includes('conversations.history')) {
        return {
          ok: true,
          messages: [
            {
              ts: '1764599295.000180',
              user: 'U123',
              text: 'Deploy rolled out 2m ago',
              reply_count: 1
            }
          ]
        }
      }
      if (url.includes('chat.postMessage')) {
        return { ok: true, channel: 'C01INCIDENTS', ts: '1764599400.000200' }
      }
      if (url.includes('chat.getPermalink')) {
        return {
          ok: true,
          permalink: 'https://acme.slack.com/archives/C01INCIDENTS/p1764599400000200'
        }
      }
      return { ok: false, error: 'unknown' }
    })

    const api = new SlackApi(fetchFn)
    const registry = new ToolRegistry().register(...slackTools(api))
    const secrets = new MemorySecretStore()
    await secrets.set(SLACK_TOKEN, 'xoxb-test-token-123456')
    const preferences = new MemoryPreferenceStore()
    await preferences.set(SLACK_ALLOWED_WRITE_CHANNELS_KEY, ['#incidents'])

    const runtime = {
      secrets,
      preferences,
      clock: { now: () => new Date('2026-12-01T14:30:00Z') },
      logger: silentLogger,
      approvals: new ApprovalPolicy(preferences),
      task: new TaskSafety(),
      confirmation: {
        request: vi.fn(async () => ({ approved: true as const, scope: 'once' as const })),
        notifyAutoApproved: vi.fn()
      }
    }

    const listed = await registry.call('slack_list_channels', { query: 'inc' }, 'call-1', runtime)
    expect(listed).toMatchObject({
      total: 1,
      channels: [{ id: 'C01INCIDENTS', name: 'incidents' }]
    })

    const read = await registry.call(
      'slack_read_channel',
      { channel: '#incidents', limit: 5 },
      'call-2',
      runtime
    )
    expect(read).toMatchObject({
      channel: 'C01INCIDENTS',
      channel_name: '#incidents',
      messages: [{ user: 'U123', text: 'Deploy rolled out 2m ago' }]
    })

    const posted = await registry.call(
      'slack_post_message',
      { channel: '#incidents', text: 'Root cause isolated.' },
      'call-3',
      runtime
    )
    expect(posted).toEqual({
      status: 'posted',
      channel: 'C01INCIDENTS',
      channel_name: '#incidents',
      ts: '1764599400.000200',
      permalink: 'https://acme.slack.com/archives/C01INCIDENTS/p1764599400000200'
    })
    expect(runtime.confirmation.request).toHaveBeenCalledTimes(1)
    expect(requests.every((r) => r.auth === 'Bearer xoxb-test-token-123456')).toBe(true)
  })

  it('serves offline demo Slack data and enforces write allowlist in demo mode', async () => {
    const registry = new ToolRegistry().register(...slackTools())
    const secrets = new MemorySecretStore()
    const preferences = new MemoryPreferenceStore()
    await preferences.set(SLACK_ALLOWED_WRITE_CHANNELS_KEY, ['#incidents'])

    const runtime = {
      secrets,
      preferences,
      demoMode: true,
      clock: { now: () => new Date('2026-12-01T14:30:00Z') },
      logger: silentLogger,
      approvals: new ApprovalPolicy(preferences),
      task: new TaskSafety(),
      confirmation: {
        request: vi.fn(async () => ({ approved: true as const, scope: 'once' as const })),
        notifyAutoApproved: vi.fn()
      }
    }

    const demoRead = await registry.call(
      'slack_read_channel',
      { channel: '#incidents' },
      'call-4',
      runtime
    )
    expect(demoRead).toMatchObject({
      demo: true,
      channel_name: '#incidents'
    })

    const blocked = await registry.call(
      'slack_post_message',
      { channel: '#deployments', text: 'Should be blocked' },
      'call-5',
      runtime
    )
    expect(blocked).toMatchObject({ status: 'blocked' })

    const allowed = await registry.call(
      'slack_post_message',
      { channel: '#incidents', text: 'Allowed update' },
      'call-6',
      runtime
    )
    expect(allowed).toMatchObject({
      status: 'posted',
      demo: true,
      channel_name: '#incidents'
    })
  })
})
