import type { ModelMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import type { ActivityEntry } from '../activity'
import type { InvestigationRecord } from '../ports'
import {
  buildPostmortem,
  extractInvestigationTranscript,
  filterInvestigationActivity,
  postmortemFilename
} from './postmortem'

function sampleRecord(overrides: Partial<InvestigationRecord> = {}): InvestigationRecord {
  const messages: ModelMessage[] = [
    { role: 'user', content: 'Investigate Sentry incident CHECKOUT-412' },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'correlate_stack_with_commits',
          input: { stack_frames: ['/app/dist/services/checkout/charge.js'], commits: [] }
        }
      ]
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'correlate_stack_with_commits',
          output: {
            type: 'json',
            value: {
              tool: 'correlate_stack_with_commits',
              untrusted_content: {
                candidates: [
                  {
                    sha: 'e4f9a21b8c7d3f10a9e2b4c5d6f7a8b9c0d1e2f3',
                    message: 'refactor(checkout): propagate idempotencyKey',
                    confidence: 'high'
                  }
                ]
              }
            }
          }
        }
      ]
    },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'c2',
          toolName: 'github_create_issue',
          input: { repo: 'acme-shop/checkout-api', title: 'Fix CHECKOUT-412' }
        }
      ]
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'c2',
          toolName: 'github_create_issue',
          output: {
            type: 'json',
            value: {
              tool: 'github_create_issue',
              untrusted_content: {
                status: 'created',
                repo: 'acme-shop/checkout-api',
                number: 418,
                url: 'https://github.com/acme-shop/checkout-api/issues/418'
              }
            }
          }
        }
      ]
    },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'c3',
          toolName: 'sentry_update_issue',
          input: { org: 'acme-shop', issue_id: '904218', status: 'resolved' }
        }
      ]
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'c3',
          toolName: 'sentry_update_issue',
          output: {
            type: 'json',
            value: {
              tool: 'sentry_update_issue',
              untrusted_content: {
                status: 'rejected',
                reason: 'Wait until hotfix is deployed'
              }
            }
          }
        }
      ]
    },
    {
      role: 'assistant',
      content: [
        {
          type: 'text',
          text: '**Root Cause**\nCommit `e4f9a21` dereferences `paymentIntent.metadata.idempotencyKey` when the 504 fallback omits `metadata`.'
        }
      ]
    }
  ]

  return {
    id: 'inv-412',
    title: 'Investigate Sentry incident CHECKOUT-412',
    createdAt: '2026-12-01T14:00:00.000Z',
    updatedAt: '2026-12-01T14:06:00.000Z',
    sentryIssue: 'CHECKOUT-412',
    repo: 'acme-shop/checkout-api',
    model: 'Gemini · gemini-2.5-flash',
    redactedCount: 3,
    redactedLabels: ['auth token', 'database URL'],
    untrustedSources: ['sentry_get_issue_details', 'github_list_recent_commits'],
    messageCount: messages.length,
    messages,
    ...overrides
  }
}

describe('postmortem builder', () => {
  it('assembles header, root cause, correlated artifacts, security summary, and chronological timeline', () => {
    const entries: ActivityEntry[] = [
      {
        id: 'e3',
        at: '2026-12-01T14:05:00.000Z',
        tone: 'ok',
        label: 'Replied',
        investigationId: 'inv-412'
      },
      {
        id: 'e1',
        at: '2026-12-01T14:01:00.000Z',
        tone: 'neutral',
        label: 'Hid sensitive data from the model',
        detail: 'auth token, database URL in sentry_get_issue_details',
        investigationId: 'inv-412'
      },
      {
        id: 'e2',
        at: '2026-12-01T14:03:00.000Z',
        tone: 'accent',
        label: 'Approved once',
        detail: 'github_create_issue',
        investigationId: 'inv-412'
      },
      {
        id: 'other',
        at: '2026-12-01T14:04:00.000Z',
        tone: 'ok',
        label: 'Unrelated investigation',
        investigationId: 'inv-other'
      }
    ]

    const doc = buildPostmortem(sampleRecord(), entries, new Date('2026-12-02T10:00:00.000Z'))
    expect(doc.filename).toBe('postmortem-2026-12-02-checkout-412.md')
    expect(doc.markdown).toContain(
      '# Incident Postmortem: Investigate Sentry incident CHECKOUT-412'
    )
    expect(doc.markdown).toContain('`CHECKOUT-412`')
    expect(doc.markdown).toContain('`acme-shop/checkout-api`')
    expect(doc.markdown).toContain('Gemini · gemini-2.5-flash')
    expect(doc.markdown).toContain('`e4f9a21` (high confidence)')
    expect(doc.markdown).toContain('Commit `e4f9a21` dereferences')
    expect(doc.markdown).toContain('**GitHub Issue Created:** `acme-shop/checkout-api` #418')
    expect(doc.markdown).toContain(
      '**Rejected Write Action:** `sentry_update_issue` — Wait until hotfix is deployed'
    )
    expect(doc.markdown).toContain('Scrubbed **3** sensitive items')
    expect(doc.markdown).toContain('`auth token`, `database URL`')
    expect(doc.markdown).toContain('`sentry_get_issue_details`, `github_list_recent_commits`')
    expect(doc.markdown).toContain('restricted every external write to explicit one-off (`once`)')
    expect(doc.markdown).not.toContain('Unrelated investigation')

    // Chronological order: e1 (14:01) before e2 (14:03) before e3 (14:05)
    const i1 = doc.markdown.indexOf('2026-12-01T14:01:00.000Z')
    const i2 = doc.markdown.indexOf('2026-12-01T14:03:00.000Z')
    const i3 = doc.markdown.indexOf('2026-12-01T14:05:00.000Z')
    expect(i1).toBeGreaterThan(-1)
    expect(i1).toBeLessThan(i2)
    expect(i2).toBeLessThan(i3)
  })

  it('extracts UI-ready transcript with unwrapped tool outputs and rejected flags', () => {
    const transcript = extractInvestigationTranscript(sampleRecord().messages)
    expect(transcript).toHaveLength(2)
    expect(transcript[0]).toMatchObject({
      role: 'user',
      text: 'Investigate Sentry incident CHECKOUT-412',
      tools: []
    })
    expect(transcript[1]?.role).toBe('assistant')
    expect(transcript[1]?.tools).toHaveLength(3)
    expect(transcript[1]?.tools[1]).toMatchObject({
      id: 'c2',
      name: 'github_create_issue',
      rejected: false,
      result: expect.objectContaining({ status: 'created', number: 418 })
    })
    expect(transcript[1]?.tools[2]).toMatchObject({
      id: 'c3',
      name: 'sentry_update_issue',
      rejected: true
    })
  })

  it('falls back to timestamp window when legacy activity entries lack investigationId', () => {
    const legacy: ActivityEntry[] = [
      { id: 'early', at: '2026-12-01T13:00:00.000Z', tone: 'neutral', label: 'Too old' },
      { id: 'inside', at: '2026-12-01T14:02:00.000Z', tone: 'ok', label: 'Inside window' },
      { id: 'late', at: '2026-12-01T15:00:00.000Z', tone: 'neutral', label: 'Too late' }
    ]
    const filtered = filterInvestigationActivity(legacy, sampleRecord())
    expect(filtered.map((e) => e.id)).toEqual(['inside'])
  })

  it('escapes Markdown table pipes and builds safe filenames', () => {
    const record = sampleRecord({
      id: 'inv-safe',
      sentryIssue: null,
      title: 'Fix | Broken / Checkout: API?',
      redactedCount: 0,
      redactedLabels: [],
      untrustedSources: []
    })
    const entries: ActivityEntry[] = [
      {
        id: 'pipe',
        at: '2026-12-01T14:02:00.000Z',
        tone: 'warn',
        label: 'A | B',
        detail: 'line 1\nline 2 | pipe',
        investigationId: 'inv-safe'
      }
    ]
    const doc = buildPostmortem(record, entries, new Date('2026-12-02T00:00:00.000Z'))
    expect(postmortemFilename(record, new Date('2026-12-02T00:00:00.000Z'))).toBe(
      'postmortem-2026-12-02-fix-broken-checkout-api.md'
    )
    expect(doc.markdown).toContain('A \\| B')
    expect(doc.markdown).toContain('line 1 line 2 \\| pipe')
    expect(doc.markdown).toContain('No secrets or PII were detected')
  })
})
