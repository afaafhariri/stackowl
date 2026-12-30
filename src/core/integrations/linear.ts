/**
 * Linear incident triage tools over the Linear GraphQL API, using the user's personal API key.
 *
 * Read tools (`linear_list_teams`, `linear_search_issues`) return untrusted workspace content:
 * responses are strictly validated with zod and size-bounded before reaching the model.
 *
 * Write tools (`linear_create_issue`, `linear_add_comment`) are approval-gated (`effect: 'write'`),
 * enforce the optional allowed-write-teams list from preferences, and return only safe receipt
 * fields (`trustedOutput: true`).
 *
 * The API key is sent exclusively in the Authorization header and is never logged or returned.
 */
import { z } from 'zod'
import {
  demoLinearAddComment,
  demoLinearCreateIssue,
  demoLinearListTeams,
  demoLinearSearchIssues
} from '../incident/demo'
import type { JsonValue } from '../json'
import type { PreferenceStore } from '../ports'
import { NetworkPolicyError, guardedFetch } from '../safety/network'
import { defineTool, type AgentTool, type ToolContext } from '../tools'

/** Secret store key for the user's Linear API key (`lin_api_...`). */
export const LINEAR_TOKEN = 'linear_token'
/** Preference store key for optional allowed Linear write team keys (`ENG`, `OPS`, ...). */
export const LINEAR_ALLOWED_WRITE_TEAMS_KEY = 'linear_allowed_write_teams'

export const LINEAR_API_URL = 'https://api.linear.app/graphql'
/** The only host the Linear tools may reach. */
export const LINEAR_HOSTS = ['api.linear.app'] as const

const TIMEOUT_MS = 15_000
export const MAX_ISSUE_LIMIT = 25
export const MAX_ALLOWED_WRITE_TEAMS = 50
const MAX_TITLE_CHARS = 200
const MAX_DESCRIPTION_CHARS = 800

const LINEAR_TEAM_KEY_RE = /^[A-Z][A-Z0-9]{0,14}$/
const LINEAR_IDENTIFIER_RE = /^([A-Z][A-Z0-9]{0,14})-(\d{1,8})$/i
const LINEAR_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const PRIORITY_LABELS: Record<number, string> = {
  0: 'None',
  1: 'Urgent',
  2: 'High',
  3: 'Medium',
  4: 'Low'
}

export function isValidLinearTeamKey(value: string): boolean {
  return LINEAR_TEAM_KEY_RE.test(value.trim().toUpperCase())
}

export type AllowedLinearTeamsValidation =
  { ok: true; value: string[] } | { ok: false; message: string }

/** Validates and normalizes an optional list of Linear team keys (e.g. `ENG`, `OPS`). */
export function validateAllowedLinearTeams(raw: string[]): AllowedLinearTeamsValidation {
  const result: string[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const trimmed = entry.trim().toUpperCase()
    if (!trimmed) continue
    if (!LINEAR_TEAM_KEY_RE.test(trimmed)) {
      return {
        ok: false,
        message: 'Each team key must be uppercase letters/digits (for example ENG or OPS).'
      }
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed)
      result.push(trimmed)
    }
  }
  if (result.length > MAX_ALLOWED_WRITE_TEAMS) {
    return {
      ok: false,
      message: `You can allow at most ${MAX_ALLOWED_WRITE_TEAMS} Linear teams.`
    }
  }
  return { ok: true, value: result }
}

export async function readAllowedLinearTeams(preferences: PreferenceStore): Promise<string[]> {
  const saved = await preferences.get(LINEAR_ALLOWED_WRITE_TEAMS_KEY)
  if (!Array.isArray(saved) || !saved.every((v): v is string => typeof v === 'string')) {
    return []
  }
  const parsed = validateAllowedLinearTeams(saved)
  return parsed.ok ? parsed.value : []
}

export function isLinearTeamAllowed(allowlist: string[], teamKey: string | null): boolean {
  if (allowlist.length === 0) return true
  if (!teamKey) return false
  const upper = teamKey.trim().toUpperCase()
  return allowlist.some((allowed) => allowed.toUpperCase() === upper)
}

export class LinearError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

const GraphQlEnvelope = z.object({
  data: z.record(z.string(), z.unknown()).nullable().optional(),
  errors: z.array(z.object({ message: z.string() })).optional()
})

const RawTeam = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable().optional()
})

const TeamsData = z.object({
  teams: z.object({
    nodes: z.array(RawTeam)
  })
})

const RawIssue = z.object({
  id: z.string().min(1),
  identifier: z.string().min(1),
  title: z.string(),
  description: z.string().nullable().optional(),
  priority: z.number().optional(),
  url: z.string().optional(),
  updatedAt: z.string().optional(),
  state: z.object({ name: z.string() }).nullable().optional(),
  team: z.object({ id: z.string(), key: z.string() }).nullable().optional(),
  assignee: z.object({ name: z.string() }).nullable().optional(),
  labels: z.object({ nodes: z.array(z.object({ name: z.string() })) }).optional()
})

const SearchIssuesData = z.object({
  issues: z.object({
    nodes: z.array(RawIssue)
  })
})

const IssueLookupData = z.object({
  issue: z
    .object({
      id: z.string(),
      identifier: z.string(),
      url: z.string().optional(),
      team: z.object({ key: z.string() }).nullable().optional()
    })
    .nullable()
    .optional()
})

const CreateIssueData = z.object({
  issueCreate: z.object({
    success: z.boolean(),
    issue: z
      .object({
        id: z.string(),
        identifier: z.string(),
        title: z.string(),
        url: z.string(),
        team: z.object({ key: z.string() }).nullable().optional()
      })
      .nullable()
      .optional()
  })
})

const CreateCommentData = z.object({
  commentCreate: z.object({
    success: z.boolean(),
    comment: z
      .object({
        id: z.string(),
        url: z.string().optional()
      })
      .nullable()
      .optional()
  })
})

export interface LinearTeamSummary {
  id: string
  key: string
  name: string
  description: string
}

export interface LinearIssueSummary {
  id: string
  identifier: string
  title: string
  state: string
  priority: number
  priority_label: string
  team_key: string | null
  assignee: string | null
  labels: string[]
  url: string | null
  updated_at: string | null
  description: string
}

function clip(text: string | null | undefined, max: number): string {
  const clean = (text ?? '').trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, Math.max(0, max - 1))}…`
}

export class LinearApi {
  private readonly fetch: typeof fetch

  constructor(
    fetchFn?: typeof fetch,
    private readonly endpoint = LINEAR_API_URL
  ) {
    this.fetch =
      fetchFn ?? guardedFetch({ allowedHosts: LINEAR_HOSTS, responseTimeoutMs: TIMEOUT_MS })
  }

  async listTeams(token: string, signal?: AbortSignal): Promise<LinearTeamSummary[]> {
    const query = `query ListTeams {
      teams(first: 50) {
        nodes { id key name description }
      }
    }`
    const data = await this.graphql(token, query, {}, signal)
    const parsed = TeamsData.safeParse(data)
    if (!parsed.success) {
      throw new LinearError('bad_response', 'Linear returned an unexpected teams response.')
    }
    return parsed.data.teams.nodes.map((t) => ({
      id: t.id,
      key: t.key,
      name: t.name,
      description: clip(t.description, 160)
    }))
  }

  async resolveTeam(
    token: string,
    teamRef: string,
    signal?: AbortSignal
  ): Promise<{ id: string; key: string }> {
    const trimmed = teamRef.trim()
    const teams = await this.listTeams(token, signal)
    const byKey = teams.find((t) => t.key.toUpperCase() === trimmed.toUpperCase())
    if (byKey) return { id: byKey.id, key: byKey.key }
    const byId = teams.find((t) => t.id === trimmed)
    if (byId) return { id: byId.id, key: byId.key }
    throw new LinearError(
      'not_found',
      `Linear team "${trimmed}" was not found. Call linear_list_teams to see available team keys.`
    )
  }

  async searchIssues(
    token: string,
    options: { query?: string; teamKey?: string; limit?: number } = {},
    signal?: AbortSignal
  ): Promise<LinearIssueSummary[]> {
    const first = Math.min(Math.max(1, options.limit ?? 15), MAX_ISSUE_LIMIT)
    const filter: Record<string, unknown> = {}
    if (options.teamKey?.trim()) {
      filter['team'] = { key: { eqIgnoreCase: options.teamKey.trim() } }
    }
    if (options.query?.trim()) {
      const q = options.query.trim()
      const idMatch = LINEAR_IDENTIFIER_RE.exec(q)
      if (idMatch) {
        filter['team'] = { key: { eqIgnoreCase: idMatch[1] } }
        filter['number'] = { eq: Number.parseInt(idMatch[2], 10) }
      } else {
        filter['or'] = [
          { title: { containsIgnoreCase: q } },
          { description: { containsIgnoreCase: q } }
        ]
      }
    }

    const query = `query SearchIssues($first: Int!, $filter: IssueFilter) {
      issues(first: $first, filter: $filter, orderBy: updatedAt) {
        nodes {
          id
          identifier
          title
          description
          priority
          url
          updatedAt
          state { name }
          team { id key }
          assignee { name }
          labels(first: 5) { nodes { name } }
        }
      }
    }`
    const data = await this.graphql(
      token,
      query,
      { first, filter: Object.keys(filter).length > 0 ? filter : undefined },
      signal
    )
    const parsed = SearchIssuesData.safeParse(data)
    if (!parsed.success) {
      throw new LinearError('bad_response', 'Linear returned an unexpected issues response.')
    }
    return parsed.data.issues.nodes.map((issue) => {
      const priority = typeof issue.priority === 'number' ? issue.priority : 0
      return {
        id: issue.id,
        identifier: issue.identifier,
        title: clip(issue.title, MAX_TITLE_CHARS),
        state: issue.state?.name ?? 'Unknown',
        priority,
        priority_label: PRIORITY_LABELS[priority] ?? 'None',
        team_key: issue.team?.key ?? null,
        assignee: issue.assignee?.name ?? null,
        labels: (issue.labels?.nodes ?? []).map((l) => l.name),
        url: issue.url ?? null,
        updated_at: issue.updatedAt ?? null,
        description: clip(issue.description, MAX_DESCRIPTION_CHARS)
      }
    })
  }

  async resolveIssue(
    token: string,
    issueRef: string,
    signal?: AbortSignal
  ): Promise<{ id: string; identifier: string; teamKey: string | null; url: string | null }> {
    const trimmed = issueRef.trim()
    if (LINEAR_UUID_RE.test(trimmed)) {
      const query = `query GetIssue($id: String!) {
        issue(id: $id) { id identifier url team { key } }
      }`
      const data = await this.graphql(token, query, { id: trimmed }, signal)
      const parsed = IssueLookupData.safeParse(data)
      if (!parsed.success || !parsed.data.issue) {
        throw new LinearError('not_found', `Linear issue "${trimmed}" was not found.`)
      }
      return {
        id: parsed.data.issue.id,
        identifier: parsed.data.issue.identifier,
        teamKey: parsed.data.issue.team?.key ?? null,
        url: parsed.data.issue.url ?? null
      }
    }

    const match = LINEAR_IDENTIFIER_RE.exec(trimmed)
    if (!match) {
      throw new LinearError(
        'invalid_input',
        'Pass a Linear issue identifier like ENG-412 or a Linear issue UUID.'
      )
    }
    const found = await this.searchIssues(token, { query: trimmed, limit: 1 }, signal)
    const first = found[0]
    if (!first) {
      throw new LinearError('not_found', `Linear issue "${trimmed.toUpperCase()}" was not found.`)
    }
    return {
      id: first.id,
      identifier: first.identifier,
      teamKey: first.team_key,
      url: first.url
    }
  }

  async createIssue(
    token: string,
    input: { teamId: string; title: string; description?: string; priority?: number },
    signal?: AbortSignal
  ): Promise<{
    id: string
    identifier: string
    title: string
    url: string
    teamKey: string | null
  }> {
    const mutation = `mutation CreateIssue($input: IssueCreateInput!) {
      issueCreate(input: $input) {
        success
        issue { id identifier title url team { key } }
      }
    }`
    const data = await this.graphql(
      token,
      mutation,
      {
        input: {
          teamId: input.teamId,
          title: input.title,
          ...(input.description ? { description: input.description } : {}),
          ...(typeof input.priority === 'number' ? { priority: input.priority } : {})
        }
      },
      signal
    )
    const parsed = CreateIssueData.safeParse(data)
    if (!parsed.success || !parsed.data.issueCreate.success || !parsed.data.issueCreate.issue) {
      throw new LinearError('bad_response', 'Linear did not confirm creating the issue.')
    }
    const created = parsed.data.issueCreate.issue
    return {
      id: created.id,
      identifier: created.identifier,
      title: created.title,
      url: created.url,
      teamKey: created.team?.key ?? null
    }
  }

  async addComment(
    token: string,
    input: { issueId: string; body: string },
    signal?: AbortSignal
  ): Promise<{ id: string; url: string | null }> {
    const mutation = `mutation CreateComment($input: CommentCreateInput!) {
      commentCreate(input: $input) {
        success
        comment { id url }
      }
    }`
    const data = await this.graphql(token, mutation, { input }, signal)
    const parsed = CreateCommentData.safeParse(data)
    if (
      !parsed.success ||
      !parsed.data.commentCreate.success ||
      !parsed.data.commentCreate.comment
    ) {
      throw new LinearError('bad_response', 'Linear did not confirm posting the comment.')
    }
    return {
      id: parsed.data.commentCreate.comment.id,
      url: parsed.data.commentCreate.comment.url ?? null
    }
  }

  private async graphql(
    token: string,
    query: string,
    variables: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<Record<string, unknown>> {
    let response: Response
    try {
      response = await this.fetch(this.endpoint, {
        method: 'POST',
        headers: {
          authorization: token,
          'content-type': 'application/json',
          accept: 'application/json'
        },
        body: JSON.stringify({ query, variables }),
        signal
      })
    } catch (error) {
      if (error instanceof NetworkPolicyError) {
        throw new LinearError('network', error.message)
      }
      if (signal?.aborted) throw error
      throw new LinearError('network', "Couldn't reach Linear. Check your network connection.")
    }

    if (response.status === 401 || response.status === 403) {
      throw new LinearError(
        'auth',
        'Linear rejected the API key. Check your Linear API key in Settings.'
      )
    }
    if (response.status === 429) {
      throw new LinearError('rate_limited', 'Linear rate limit reached. Try again in a moment.')
    }
    if (!response.ok) {
      throw new LinearError('http', `Linear responded with HTTP ${response.status}.`)
    }

    let json: unknown
    try {
      json = await response.json()
    } catch {
      throw new LinearError('bad_response', 'Linear returned unreadable JSON.')
    }
    const parsed = GraphQlEnvelope.safeParse(json)
    if (!parsed.success) {
      throw new LinearError('bad_response', 'Linear returned an unexpected GraphQL envelope.')
    }
    if (parsed.data.errors && parsed.data.errors.length > 0) {
      throw new LinearError('graphql', parsed.data.errors[0]?.message ?? 'Linear GraphQL error.')
    }
    if (!parsed.data.data) {
      throw new LinearError('bad_response', 'Linear returned empty data.')
    }
    return parsed.data.data
  }
}

async function requireToken(ctx: ToolContext): Promise<string | null> {
  return (await ctx.secrets.get(LINEAR_TOKEN)) ?? null
}

function notConnected(): JsonValue {
  return {
    status: 'not_connected',
    message:
      "Linear isn't connected yet. Add a Linear API key in Settings to search issues or create incident tickets."
  }
}

function formatError(error: unknown): JsonValue {
  if (error instanceof LinearError) {
    return { status: 'error', code: error.code, message: error.message }
  }
  return { status: 'error', message: "Couldn't complete the Linear request. See logs." }
}

/** Registers Linear read and approval-gated write tools. */
export function linearTools(api: LinearApi = new LinearApi()): AgentTool[] {
  const listTeams = defineTool({
    name: 'linear_list_teams',
    description: 'List accessible Linear teams and keys.',
    effect: 'read',
    networkHosts: LINEAR_HOSTS,
    inputSchema: z.object({}),
    execute: async (_input, ctx) => {
      const token = await requireToken(ctx)
      if (!token) {
        if (ctx.demoMode) return demoLinearListTeams()
        return notConnected()
      }
      try {
        const teams = await api.listTeams(token, ctx.signal)
        return {
          total: teams.length,
          teams: teams.map((t) => ({ ...t }))
        }
      } catch (error) {
        if (ctx.signal?.aborted) throw error
        return formatError(error)
      }
    }
  })

  const searchIssues = defineTool({
    name: 'linear_search_issues',
    description: 'Search Linear issues by keyword or identifier (e.g. ENG-412).',
    effect: 'read',
    networkHosts: LINEAR_HOSTS,
    inputSchema: z.object({
      query: z.string().max(150).optional(),
      team_key: z.string().max(20).optional(),
      limit: z.number().int().min(1).max(MAX_ISSUE_LIMIT).default(10)
    }),
    execute: async (input, ctx) => {
      const token = await requireToken(ctx)
      if (!token) {
        if (ctx.demoMode) return demoLinearSearchIssues(input.query, input.team_key, input.limit)
        return notConnected()
      }
      try {
        const issues = await api.searchIssues(
          token,
          { query: input.query, teamKey: input.team_key, limit: input.limit },
          ctx.signal
        )
        return {
          total: issues.length,
          issues: issues.map((i) => ({ ...i }))
        }
      } catch (error) {
        if (ctx.signal?.aborted) throw error
        return formatError(error)
      }
    }
  })

  const createIssue = defineTool({
    name: 'linear_create_issue',
    description: 'Create a bug or incident ticket in Linear (asks approval first).',
    effect: 'write',
    trustedOutput: true,
    networkHosts: LINEAR_HOSTS,
    inputSchema: z.object({
      team_key: z.string().min(1).max(64),
      title: z.string().min(1).max(MAX_TITLE_CHARS),
      description: z.string().max(8000).optional(),
      priority: z.number().int().min(0).max(4).optional()
    }),
    execute: async (input, ctx) => {
      const allowlist = await readAllowedLinearTeams(ctx.preferences)
      const token = await requireToken(ctx)

      if (!token) {
        if (ctx.demoMode) {
          const teamKey = input.team_key.trim().toUpperCase()
          if (!isLinearTeamAllowed(allowlist, teamKey)) {
            return {
              status: 'blocked',
              message: `Creating issues in team ${teamKey} is blocked by your Allowed Linear write teams setting (${allowlist.join(', ')}).`
            }
          }
          return demoLinearCreateIssue(teamKey, input.title)
        }
        return notConnected()
      }

      try {
        const team = await api.resolveTeam(token, input.team_key, ctx.signal)
        if (!isLinearTeamAllowed(allowlist, team.key)) {
          return {
            status: 'blocked',
            message: `Creating issues in team ${team.key} is blocked by your Allowed Linear write teams setting (${allowlist.join(', ')}).`
          }
        }
        const created = await api.createIssue(
          token,
          {
            teamId: team.id,
            title: input.title,
            description: input.description,
            priority: input.priority
          },
          ctx.signal
        )
        return {
          status: 'created',
          id: created.id,
          identifier: created.identifier,
          team_key: created.teamKey ?? team.key,
          title: created.title,
          url: created.url
        }
      } catch (error) {
        if (ctx.signal?.aborted) throw error
        return formatError(error)
      }
    }
  })

  const addComment = defineTool({
    name: 'linear_add_comment',
    description: 'Add a comment to a Linear issue (asks approval first).',
    effect: 'write',
    trustedOutput: true,
    networkHosts: LINEAR_HOSTS,
    inputSchema: z.object({
      issue_id: z.string().min(1).max(64),
      body: z.string().min(1).max(8000)
    }),
    execute: async (input, ctx) => {
      const allowlist = await readAllowedLinearTeams(ctx.preferences)
      const token = await requireToken(ctx)

      if (!token) {
        if (ctx.demoMode) {
          const receipt = demoLinearAddComment(input.issue_id) as Record<string, JsonValue>
          const teamKey = typeof receipt['team_key'] === 'string' ? receipt['team_key'] : null
          if (!isLinearTeamAllowed(allowlist, teamKey)) {
            return {
              status: 'blocked',
              message: `Commenting in team ${teamKey ?? input.issue_id} is blocked by your Allowed Linear write teams setting (${allowlist.join(', ')}).`
            }
          }
          return receipt
        }
        return notConnected()
      }

      try {
        const issue = await api.resolveIssue(token, input.issue_id, ctx.signal)
        if (!isLinearTeamAllowed(allowlist, issue.teamKey)) {
          return {
            status: 'blocked',
            message: `Commenting on ${issue.identifier} is blocked by your Allowed Linear write teams setting (${allowlist.join(', ')}).`
          }
        }
        const comment = await api.addComment(
          token,
          { issueId: issue.id, body: input.body },
          ctx.signal
        )
        return {
          status: 'commented',
          issue_identifier: issue.identifier,
          ...(issue.teamKey ? { team_key: issue.teamKey } : {}),
          comment_id: comment.id,
          ...(comment.url ? { url: comment.url } : issue.url ? { url: issue.url } : {})
        }
      } catch (error) {
        if (ctx.signal?.aborted) throw error
        return formatError(error)
      }
    }
  })

  return [listTeams, searchIssues, createIssue, addComment]
}
