import { describe, expect, it, vi } from 'vitest'
import { MemoryPreferenceStore, MemorySecretStore } from '../ports'
import { ApprovalPolicy, TaskSafety, ToolRegistry } from '../tools'
import {
  LINEAR_ALLOWED_WRITE_TEAMS_KEY,
  LINEAR_TOKEN,
  LinearApi,
  isLinearTeamAllowed,
  linearTools,
  validateAllowedLinearTeams
} from './linear'

const silentLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined
}

function makeFetch(
  handler: (query: string, variables: Record<string, unknown>, auth: string | null) => unknown
): typeof fetch {
  return vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    const parsed = JSON.parse(String(init?.body ?? '{}')) as {
      query?: string
      variables?: Record<string, unknown>
    }
    const body = handler(parsed.query ?? '', parsed.variables ?? {}, headers.get('authorization'))
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })
  }) as unknown as typeof fetch
}

describe('Linear integration', () => {
  it('validates and normalizes allowed Linear write team keys', () => {
    expect(validateAllowedLinearTeams(['eng', ' OPS ', 'ENG'])).toEqual({
      ok: true,
      value: ['ENG', 'OPS']
    })
    expect(validateAllowedLinearTeams(['bad team']).ok).toBe(false)
    expect(isLinearTeamAllowed(['ENG'], 'eng')).toBe(true)
    expect(isLinearTeamAllowed(['ENG'], 'OPS')).toBe(false)
  })

  it('lists teams, searches issues, creates issues, and comments via GraphQL API', async () => {
    const authHeaders: Array<string | null> = []
    const fetchFn = makeFetch((query, _vars, auth) => {
      authHeaders.push(auth)
      if (query.includes('ListTeams')) {
        return {
          data: {
            teams: {
              nodes: [{ id: 'team-1', key: 'ENG', name: 'Engineering', description: 'Core' }]
            }
          }
        }
      }
      if (query.includes('SearchIssues')) {
        return {
          data: {
            issues: {
              nodes: [
                {
                  id: 'issue-1',
                  identifier: 'ENG-412',
                  title: 'Checkout 504 retry bug',
                  description: 'Metadata missing',
                  priority: 1,
                  url: 'https://linear.app/acme/issue/ENG-412',
                  updatedAt: '2026-12-01T14:25:00Z',
                  state: { name: 'In Progress' },
                  team: { id: 'team-1', key: 'ENG' },
                  assignee: { name: 'Maya Lin' },
                  labels: { nodes: [{ name: 'incident' }] }
                }
              ]
            }
          }
        }
      }
      if (query.includes('CreateIssue')) {
        return {
          data: {
            issueCreate: {
              success: true,
              issue: {
                id: 'issue-2',
                identifier: 'ENG-419',
                title: 'Fix retry fallback',
                url: 'https://linear.app/acme/issue/ENG-419',
                team: { key: 'ENG' }
              }
            }
          }
        }
      }
      if (query.includes('CreateComment')) {
        return {
          data: {
            commentCreate: {
              success: true,
              comment: {
                id: 'comment-1',
                url: 'https://linear.app/acme/issue/ENG-412#comment-1'
              }
            }
          }
        }
      }
      return { errors: [{ message: 'Unexpected query' }] }
    })

    const api = new LinearApi(fetchFn)
    const registry = new ToolRegistry().register(...linearTools(api))
    const secrets = new MemorySecretStore()
    await secrets.set(LINEAR_TOKEN, 'lin_api_testkey123456789012345')
    const preferences = new MemoryPreferenceStore()
    await preferences.set(LINEAR_ALLOWED_WRITE_TEAMS_KEY, ['ENG'])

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

    const teams = await registry.call('linear_list_teams', {}, 'c1', runtime)
    expect(teams).toMatchObject({ total: 1, teams: [{ key: 'ENG', name: 'Engineering' }] })

    const issues = await registry.call(
      'linear_search_issues',
      { query: 'checkout', team_key: 'ENG' },
      'c2',
      runtime
    )
    expect(issues).toMatchObject({
      total: 1,
      issues: [{ identifier: 'ENG-412', priority_label: 'Urgent' }]
    })

    const created = await registry.call(
      'linear_create_issue',
      { team_key: 'ENG', title: 'Fix retry fallback', priority: 1 },
      'c3',
      runtime
    )
    expect(created).toEqual({
      status: 'created',
      id: 'issue-2',
      identifier: 'ENG-419',
      team_key: 'ENG',
      title: 'Fix retry fallback',
      url: 'https://linear.app/acme/issue/ENG-419'
    })

    const commented = await registry.call(
      'linear_add_comment',
      { issue_id: 'ENG-412', body: 'Correlated to commit e4f9a21.' },
      'c4',
      runtime
    )
    expect(commented).toEqual({
      status: 'commented',
      issue_identifier: 'ENG-412',
      team_key: 'ENG',
      comment_id: 'comment-1',
      url: 'https://linear.app/acme/issue/ENG-412#comment-1'
    })

    expect(runtime.confirmation.request).toHaveBeenCalledTimes(2)
    expect(authHeaders.every((h) => h === 'lin_api_testkey123456789012345')).toBe(true)
  })

  it('serves offline demo Linear data and enforces write team allowlist', async () => {
    const registry = new ToolRegistry().register(...linearTools())
    const secrets = new MemorySecretStore()
    const preferences = new MemoryPreferenceStore()
    await preferences.set(LINEAR_ALLOWED_WRITE_TEAMS_KEY, ['ENG'])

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

    const demoSearch = await registry.call(
      'linear_search_issues',
      { query: 'checkout', team_key: 'ENG' },
      'd1',
      runtime
    )
    expect(demoSearch).toMatchObject({ demo: true, total: 2 })

    const blocked = await registry.call(
      'linear_create_issue',
      { team_key: 'OPS', title: 'Blocked ticket' },
      'd2',
      runtime
    )
    expect(blocked).toMatchObject({ status: 'blocked' })

    const created = await registry.call(
      'linear_create_issue',
      { team_key: 'ENG', title: 'Allowed ticket', priority: 1 },
      'd3',
      runtime
    )
    expect(created).toMatchObject({ status: 'created', demo: true, identifier: 'ENG-419' })
  })
})
