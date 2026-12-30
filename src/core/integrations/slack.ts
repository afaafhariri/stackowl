/**
 * Slack incident triage tools over the Slack Web API, using the user's Bot User OAuth Token.
 *
 * Read tools (`slack_list_channels`, `slack_read_channel`) return untrusted workspace content:
 * responses are validated with zod and strictly size-bounded before reaching the model.
 *
 * Write tool (`slack_post_message`) is approval-gated (`effect: 'write'`), enforces the
 * optional allowed-write-channels list from preferences, and returns only safe receipt fields
 * (`trustedOutput: true`).
 *
 * The token is sent exclusively in the Authorization header and is never logged or returned.
 */
import { z } from 'zod'
import { demoSlackListChannels, demoSlackPostMessage, demoSlackReadChannel } from '../incident/demo'
import type { JsonValue } from '../json'
import type { PreferenceStore } from '../ports'
import { NetworkPolicyError, guardedFetch } from '../safety/network'
import { defineTool, type AgentTool, type ToolContext } from '../tools'

/** Secret store key for the user's Slack Bot User OAuth token (`xoxb-...`). */
export const SLACK_TOKEN = 'slack_token'
/** Preference store key for optional allowed Slack write channels (names or IDs). */
export const SLACK_ALLOWED_WRITE_CHANNELS_KEY = 'slack_allowed_write_channels'

export const SLACK_API_URL = 'https://slack.com/api'
/** The only host the Slack tools may reach. */
export const SLACK_HOSTS = ['slack.com'] as const

const TIMEOUT_MS = 15_000
export const MAX_CHANNEL_LIMIT = 50
export const MAX_MESSAGE_LIMIT = 30
const MAX_MESSAGE_TEXT_CHARS = 800
const MAX_TOPIC_CHARS = 160
export const MAX_ALLOWED_WRITE_CHANNELS = 50

const SLACK_CHANNEL_ID_RE = /^[CGD][A-Z0-9]{6,20}$/
const SLACK_CHANNEL_NAME_RE = /^#?[a-z0-9][a-z0-9_-]{0,79}$/i
const SLACK_TS_RE = /^\d{6,16}\.\d{3,9}$/

export function isValidSlackChannelEntry(value: string): boolean {
  const trimmed = value.trim()
  return SLACK_CHANNEL_ID_RE.test(trimmed) || SLACK_CHANNEL_NAME_RE.test(trimmed)
}

export function normalizeSlackChannelEntry(value: string): string {
  const trimmed = value.trim()
  if (SLACK_CHANNEL_ID_RE.test(trimmed)) return trimmed
  const clean = trimmed.replace(/^#/, '').toLowerCase()
  return `#${clean}`
}

export type AllowedSlackChannelsValidation =
  { ok: true; value: string[] } | { ok: false; message: string }

/** Validates and normalizes an optional list of Slack channels (`#name` or channel IDs) allowed for writes. */
export function validateAllowedSlackChannels(raw: string[]): AllowedSlackChannelsValidation {
  const result: string[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const trimmed = entry.trim()
    if (!trimmed) continue
    if (!isValidSlackChannelEntry(trimmed)) {
      return {
        ok: false,
        message:
          'Each channel must be a #channel-name or Slack channel ID (for example #incidents or C01234567).'
      }
    }
    const normalized = normalizeSlackChannelEntry(trimmed)
    const key = normalized.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      result.push(normalized)
    }
  }
  if (result.length > MAX_ALLOWED_WRITE_CHANNELS) {
    return {
      ok: false,
      message: `You can allow at most ${MAX_ALLOWED_WRITE_CHANNELS} Slack channels.`
    }
  }
  return { ok: true, value: result }
}

export async function readAllowedSlackChannels(preferences: PreferenceStore): Promise<string[]> {
  const saved = await preferences.get(SLACK_ALLOWED_WRITE_CHANNELS_KEY)
  if (!Array.isArray(saved) || !saved.every((v): v is string => typeof v === 'string')) {
    return []
  }
  const parsed = validateAllowedSlackChannels(saved)
  return parsed.ok ? parsed.value : []
}

/** Checks whether a target channel (by ID and/or `#name`) is permitted by the allowlist. */
export function isSlackChannelAllowed(
  allowlist: string[],
  target: { id?: string | null; name?: string | null; raw: string }
): boolean {
  if (allowlist.length === 0) return true
  const candidates = new Set<string>()
  const add = (value?: string | null): void => {
    if (!value) return
    const trimmed = value.trim()
    if (!trimmed) return
    candidates.add(trimmed.toLowerCase())
    if (SLACK_CHANNEL_ID_RE.test(trimmed)) {
      candidates.add(trimmed.toLowerCase())
    } else {
      const bare = trimmed.replace(/^#/, '').toLowerCase()
      candidates.add(bare)
      candidates.add(`#${bare}`)
    }
  }
  add(target.id)
  add(target.name)
  add(target.raw)

  return allowlist.some((allowed) => candidates.has(allowed.toLowerCase()))
}

export class SlackError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

const RawChannel = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  is_private: z.boolean().optional(),
  num_members: z.number().optional(),
  topic: z.object({ value: z.string().optional() }).optional(),
  purpose: z.object({ value: z.string().optional() }).optional()
})

const ChannelsListResponse = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  channels: z.array(RawChannel).optional()
})

const RawMessage = z.object({
  ts: z.string(),
  user: z.string().optional(),
  bot_id: z.string().optional(),
  subtype: z.string().optional(),
  text: z.string().optional(),
  thread_ts: z.string().optional(),
  reply_count: z.number().optional()
})

const MessagesResponse = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  messages: z.array(RawMessage).optional()
})

const PostMessageResponse = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  channel: z.string().optional(),
  ts: z.string().optional()
})

const PermalinkResponse = z.object({
  ok: z.boolean(),
  permalink: z.string().optional()
})

export interface SlackChannelSummary {
  id: string
  name: string
  is_private: boolean
  num_members: number | null
  topic: string
  purpose: string
}

export interface SlackMessageSummary {
  ts: string
  timestamp: string | null
  user: string
  text: string
  thread_ts: string | null
  reply_count: number
}

export interface SlackPostReceipt {
  channel: string
  ts: string
  permalink: string | null
}

function clip(text: string | undefined, max: number): string {
  const clean = (text ?? '').trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, Math.max(0, max - 1))}…`
}

function slackTsToIso(ts: string): string | null {
  const seconds = Number.parseFloat(ts)
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  return new Date(Math.floor(seconds * 1000)).toISOString()
}

function mapSlackError(code: string): SlackError {
  switch (code) {
    case 'invalid_auth':
    case 'token_revoked':
    case 'account_inactive':
    case 'not_authed':
      return new SlackError(
        'auth',
        'Slack rejected the bot token. Check it in Settings (requires a valid xoxb- bot token).'
      )
    case 'missing_scope':
      return new SlackError(
        'missing_scope',
        'Slack bot token is missing required scopes (channels:read, channels:history, groups:read, groups:history, chat:write).'
      )
    case 'channel_not_found':
      return new SlackError(
        'not_found',
        'Slack channel not found. Verify the channel name/ID and make sure the bot is invited to private channels.'
      )
    case 'not_in_channel':
      return new SlackError(
        'not_in_channel',
        'The Slack bot is not a member of that channel. Invite it with /invite @StackOwl first.'
      )
    case 'ratelimited':
      return new SlackError('rate_limited', 'Slack rate limit reached. Try again in a moment.')
    default:
      return new SlackError(code, `Slack API error: ${code}`)
  }
}

export class SlackApi {
  private readonly fetch: typeof fetch

  constructor(
    fetchFn?: typeof fetch,
    private readonly baseUrl = SLACK_API_URL
  ) {
    this.fetch =
      fetchFn ?? guardedFetch({ allowedHosts: SLACK_HOSTS, responseTimeoutMs: TIMEOUT_MS })
  }

  async listChannels(
    token: string,
    options: { query?: string; limit?: number; includePrivate?: boolean } = {},
    signal?: AbortSignal
  ): Promise<SlackChannelSummary[]> {
    const types =
      options.includePrivate === false ? 'public_channel' : 'public_channel,private_channel'
    const params = new URLSearchParams({
      types,
      exclude_archived: 'true',
      limit: '200'
    })
    const raw = await this.getJson(`${this.baseUrl}/conversations.list?${params}`, token, signal)
    const parsed = ChannelsListResponse.safeParse(raw)
    if (!parsed.success) {
      throw new SlackError('bad_response', 'Slack returned an unexpected channels response.')
    }
    if (!parsed.data.ok) {
      throw mapSlackError(parsed.data.error ?? 'unknown_error')
    }
    const q = options.query?.trim().toLowerCase() ?? ''
    const limit = Math.min(Math.max(1, options.limit ?? 20), MAX_CHANNEL_LIMIT)
    return (parsed.data.channels ?? [])
      .map((c) => ({
        id: c.id,
        name: c.name,
        is_private: Boolean(c.is_private),
        num_members: typeof c.num_members === 'number' ? c.num_members : null,
        topic: clip(c.topic?.value, MAX_TOPIC_CHARS),
        purpose: clip(c.purpose?.value, MAX_TOPIC_CHARS)
      }))
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.topic.toLowerCase().includes(q) ||
          c.purpose.toLowerCase().includes(q)
      )
      .slice(0, limit)
  }

  async resolveChannel(
    token: string,
    channelInput: string,
    signal?: AbortSignal
  ): Promise<{ id: string; name: string | null }> {
    const trimmed = channelInput.trim()
    if (SLACK_CHANNEL_ID_RE.test(trimmed)) {
      return { id: trimmed, name: null }
    }
    const targetName = trimmed.replace(/^#/, '').toLowerCase()
    const channels = await this.listChannels(token, { limit: MAX_CHANNEL_LIMIT }, signal)
    const match = channels.find((c) => c.name.toLowerCase() === targetName)
    if (!match) {
      throw new SlackError(
        'not_found',
        `Slack channel "#${targetName}" not found. Make sure the bot has access or pass the channel ID.`
      )
    }
    return { id: match.id, name: `#${match.name}` }
  }

  async readChannel(
    token: string,
    options: { channelId: string; limit?: number; threadTs?: string },
    signal?: AbortSignal
  ): Promise<SlackMessageSummary[]> {
    const limit = Math.min(Math.max(1, options.limit ?? 15), MAX_MESSAGE_LIMIT)
    const endpoint = options.threadTs ? 'conversations.replies' : 'conversations.history'
    const params = new URLSearchParams({
      channel: options.channelId,
      limit: String(limit)
    })
    if (options.threadTs) params.set('ts', options.threadTs)

    const raw = await this.getJson(`${this.baseUrl}/${endpoint}?${params}`, token, signal)
    const parsed = MessagesResponse.safeParse(raw)
    if (!parsed.success) {
      throw new SlackError('bad_response', 'Slack returned an unexpected messages response.')
    }
    if (!parsed.data.ok) {
      throw mapSlackError(parsed.data.error ?? 'unknown_error')
    }
    return (parsed.data.messages ?? []).slice(0, limit).map((m) => ({
      ts: m.ts,
      timestamp: slackTsToIso(m.ts),
      user: m.user ?? m.bot_id ?? m.subtype ?? 'unknown',
      text: clip(m.text, MAX_MESSAGE_TEXT_CHARS),
      thread_ts: m.thread_ts ?? null,
      reply_count: typeof m.reply_count === 'number' ? m.reply_count : 0
    }))
  }

  async postMessage(
    token: string,
    options: { channelId: string; text: string; threadTs?: string },
    signal?: AbortSignal
  ): Promise<SlackPostReceipt> {
    const body: Record<string, string> = {
      channel: options.channelId,
      text: options.text
    }
    if (options.threadTs) body['thread_ts'] = options.threadTs

    const raw = await this.postJson(`${this.baseUrl}/chat.postMessage`, token, body, signal)
    const parsed = PostMessageResponse.safeParse(raw)
    if (!parsed.success) {
      throw new SlackError('bad_response', 'Slack returned an unexpected postMessage response.')
    }
    if (!parsed.data.ok) {
      throw mapSlackError(parsed.data.error ?? 'unknown_error')
    }
    const channel = parsed.data.channel ?? options.channelId
    const ts = parsed.data.ts ?? ''

    let permalink: string | null = null
    if (channel && ts) {
      try {
        const linkRaw = await this.getJson(
          `${this.baseUrl}/chat.getPermalink?${new URLSearchParams({ channel, message_ts: ts })}`,
          token,
          signal
        )
        const linkParsed = PermalinkResponse.safeParse(linkRaw)
        if (linkParsed.success && linkParsed.data.ok && linkParsed.data.permalink) {
          permalink = linkParsed.data.permalink
        }
      } catch {
        // Permalink is optional; posting already succeeded.
      }
    }

    return { channel, ts, permalink }
  }

  private async getJson(url: string, token: string, signal?: AbortSignal): Promise<unknown> {
    return this.request(url, { method: 'GET' }, token, signal)
  }

  private async postJson(
    url: string,
    token: string,
    body: Record<string, string>,
    signal?: AbortSignal
  ): Promise<unknown> {
    return this.request(
      url,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify(body)
      },
      token,
      signal
    )
  }

  private async request(
    url: string,
    init: RequestInit,
    token: string,
    signal?: AbortSignal
  ): Promise<unknown> {
    let response: Response
    try {
      response = await this.fetch(url, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/json',
          ...(init.headers ?? {})
        },
        signal
      })
    } catch (error) {
      if (error instanceof NetworkPolicyError) {
        throw new SlackError('network', error.message)
      }
      if (signal?.aborted) throw error
      throw new SlackError('network', "Couldn't reach Slack. Check your network connection.")
    }

    if (response.status === 429) {
      throw new SlackError('rate_limited', 'Slack rate limit reached. Try again in a moment.')
    }
    if (!response.ok) {
      throw new SlackError('http', `Slack responded with HTTP ${response.status}.`)
    }
    try {
      return await response.json()
    } catch {
      throw new SlackError('bad_response', 'Slack returned unreadable JSON.')
    }
  }
}

async function requireToken(ctx: ToolContext): Promise<string | null> {
  return (await ctx.secrets.get(SLACK_TOKEN)) ?? null
}

function notConnected(): JsonValue {
  return {
    status: 'not_connected',
    message:
      "Slack isn't connected yet. Add a Slack bot token (xoxb-...) in Settings to inspect channels or post incident updates."
  }
}

function formatError(error: unknown): JsonValue {
  if (error instanceof SlackError) {
    return { status: 'error', code: error.code, message: error.message }
  }
  return { status: 'error', message: "Couldn't complete the Slack request. See logs." }
}

/** Registers the Slack read and approval-gated write tools. */
export function slackTools(api: SlackApi = new SlackApi()): AgentTool[] {
  const listChannels = defineTool({
    name: 'slack_list_channels',
    description:
      'List Slack channels the StackOwl bot can access (for example #incidents or #deployments) to find where incident context lives.',
    effect: 'read',
    networkHosts: SLACK_HOSTS,
    inputSchema: z.object({
      query: z
        .string()
        .max(100)
        .optional()
        .describe('Optional filter matched against channel name or topic.'),
      limit: z.number().int().min(1).max(MAX_CHANNEL_LIMIT).default(20)
    }),
    execute: async (input, ctx) => {
      const token = await requireToken(ctx)
      if (!token) {
        if (ctx.demoMode) return demoSlackListChannels(input.query)
        return notConnected()
      }
      try {
        const channels = await api.listChannels(
          token,
          { query: input.query, limit: input.limit },
          ctx.signal
        )
        return {
          total: channels.length,
          channels: channels.map((c) => ({ ...c }))
        }
      } catch (error) {
        if (ctx.signal?.aborted) throw error
        return formatError(error)
      }
    }
  })

  const readChannel = defineTool({
    name: 'slack_read_channel',
    description:
      'Read recent messages from a Slack channel (by #channel-name or channel ID) or an incident thread to gather deployment and on-call context.',
    effect: 'read',
    networkHosts: SLACK_HOSTS,
    inputSchema: z.object({
      channel: z
        .string()
        .min(1)
        .max(100)
        .describe('Channel name (e.g. "#incidents") or Slack channel ID (e.g. "C01234567").'),
      limit: z.number().int().min(1).max(MAX_MESSAGE_LIMIT).default(15),
      thread_ts: z
        .string()
        .regex(SLACK_TS_RE, 'Expected a Slack message timestamp like 1764599295.000180')
        .optional()
        .describe('Optional thread timestamp to read replies in a specific incident thread.')
    }),
    execute: async (input, ctx) => {
      if (!isValidSlackChannelEntry(input.channel)) {
        return {
          status: 'invalid_input',
          message: 'Pass a valid Slack #channel-name or channel ID (for example #incidents).'
        }
      }
      const token = await requireToken(ctx)
      if (!token) {
        if (ctx.demoMode) return demoSlackReadChannel(input.channel, input.limit)
        return notConnected()
      }
      try {
        const resolved = await api.resolveChannel(token, input.channel, ctx.signal)
        const messages = await api.readChannel(
          token,
          {
            channelId: resolved.id,
            limit: input.limit,
            threadTs: input.thread_ts
          },
          ctx.signal
        )
        return {
          channel: resolved.id,
          channel_name: resolved.name ?? input.channel,
          ...(input.thread_ts ? { thread_ts: input.thread_ts } : {}),
          messages: messages.map((m) => ({ ...m }))
        }
      } catch (error) {
        if (ctx.signal?.aborted) throw error
        return formatError(error)
      }
    }
  })

  const postMessage = defineTool({
    name: 'slack_post_message',
    description:
      'Post an incident status update, root-cause summary, or postmortem to a Slack channel or thread. Always asks the user for approval first.',
    effect: 'write',
    trustedOutput: true,
    networkHosts: SLACK_HOSTS,
    inputSchema: z.object({
      channel: z
        .string()
        .min(1)
        .max(100)
        .describe('Target Slack channel name (e.g. "#incidents") or channel ID.'),
      text: z
        .string()
        .min(1)
        .max(4000)
        .describe('Redacted message body to post in Slack (Markdown/mrkdwn supported).'),
      thread_ts: z
        .string()
        .regex(SLACK_TS_RE, 'Expected a Slack message timestamp like 1764599295.000180')
        .optional()
        .describe('Optional thread timestamp to reply inside an existing incident thread.')
    }),
    execute: async (input, ctx) => {
      if (!isValidSlackChannelEntry(input.channel)) {
        return {
          status: 'invalid_input',
          message: 'Pass a valid Slack #channel-name or channel ID (for example #incidents).'
        }
      }

      const allowlist = await readAllowedSlackChannels(ctx.preferences)
      const token = await requireToken(ctx)

      if (!token) {
        if (ctx.demoMode) {
          const demoReceipt = demoSlackPostMessage(input.channel, input.thread_ts) as Record<
            string,
            JsonValue
          >
          if (
            !isSlackChannelAllowed(allowlist, {
              id: typeof demoReceipt['channel'] === 'string' ? demoReceipt['channel'] : null,
              name:
                typeof demoReceipt['channel_name'] === 'string'
                  ? demoReceipt['channel_name']
                  : null,
              raw: input.channel
            })
          ) {
            return {
              status: 'blocked',
              message: `Posting to ${input.channel} is blocked by your Allowed Slack write channels setting (${allowlist.join(', ')}).`
            }
          }
          return demoReceipt
        }
        return notConnected()
      }

      try {
        const resolved = await api.resolveChannel(token, input.channel, ctx.signal)
        if (
          !isSlackChannelAllowed(allowlist, {
            id: resolved.id,
            name: resolved.name,
            raw: input.channel
          })
        ) {
          return {
            status: 'blocked',
            message: `Posting to ${resolved.name ?? resolved.id} is blocked by your Allowed Slack write channels setting (${allowlist.join(', ')}).`
          }
        }
        const receipt = await api.postMessage(
          token,
          {
            channelId: resolved.id,
            text: input.text,
            threadTs: input.thread_ts
          },
          ctx.signal
        )
        return {
          status: 'posted',
          channel: receipt.channel,
          channel_name: resolved.name ?? input.channel,
          ts: receipt.ts,
          ...(input.thread_ts ? { thread_ts: input.thread_ts } : {}),
          ...(receipt.permalink ? { permalink: receipt.permalink } : {})
        }
      } catch (error) {
        if (ctx.signal?.aborted) throw error
        return formatError(error)
      }
    }
  })

  return [listChannels, readChannel, postMessage]
}
