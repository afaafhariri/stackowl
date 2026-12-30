// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ToolView } from '../state/transcript'
import { ApprovalCard, ToolCard } from './ToolCards'

afterEach(cleanup)

describe('ApprovalCard domain previews', () => {
  it('renders GitHub issue preview with repo, title, labels, Markdown body, and Raw JSON toggle', () => {
    const tool: ToolView = {
      id: 't1',
      name: 'github_create_issue',
      input: {
        repo: 'acme-shop/checkout-api',
        title: '[P1] CHECKOUT-412: TypeError on retry',
        labels: ['incident', 'p1'],
        body: '## Root Cause\n**Null dereference** in `charge.ts`.'
      },
      status: {
        kind: 'awaiting',
        description: 'Create a GitHub issue',
        scopes: ['once'],
        untrustedSources: ['sentry_get_issue_details']
      }
    }

    render(
      <ApprovalCard
        tool={tool}
        description="Create a GitHub issue"
        scopes={['once']}
        untrustedSources={['sentry_get_issue_details']}
        onAnswer={vi.fn()}
      />
    )

    const card = screen.getByRole('group', { name: 'Approve github_create_issue?' })
    expect(card.textContent).toContain('acme-shop/checkout-api')
    expect(card.textContent).toContain('[P1] CHECKOUT-412: TypeError on retry')
    expect(screen.getByText('incident')).toBeTruthy()
    expect(screen.getByText('p1')).toBeTruthy()
    expect(screen.getByText('Null dereference').tagName).toBe('STRONG')

    // Toggle to Raw JSON to verify exact arguments.
    fireEvent.click(screen.getByRole('button', { name: 'Raw JSON' }))
    expect(card.textContent).toContain('"repo": "acme-shop/checkout-api"')
    expect(card.textContent).toContain('"labels": [')

    // Toggle back to Preview.
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(screen.getByText('Null dereference').tagName).toBe('STRONG')
  })

  it('renders GitHub comment preview with repo, issue number, and Markdown body', () => {
    const tool: ToolView = {
      id: 't2',
      name: 'github_post_comment',
      input: {
        repo: 'acme-shop/checkout-api',
        issue_number: 418,
        body: 'Correlated to **commit e4f9a21**.'
      },
      status: {
        kind: 'awaiting',
        description: 'Post a comment',
        scopes: ['once', 'task', 'always'],
        untrustedSources: []
      }
    }

    render(
      <ApprovalCard
        tool={tool}
        description="Post a comment"
        scopes={['once', 'task', 'always']}
        untrustedSources={[]}
        onAnswer={vi.fn()}
      />
    )

    const card = screen.getByRole('group', { name: 'Approve github_post_comment?' })
    expect(card.textContent).toContain('acme-shop/checkout-api')
    expect(card.textContent).toContain('#418')
    expect(screen.getByText('commit e4f9a21').tagName).toBe('STRONG')

    fireEvent.click(screen.getByRole('button', { name: 'Raw JSON' }))
    expect(card.textContent).toContain('"issue_number": 418')
  })

  it('renders Sentry update preview with issue ID, status badge, and assignee', () => {
    const tool: ToolView = {
      id: 't3',
      name: 'sentry_update_issue',
      input: {
        issue_id: '904218',
        org: 'acme-shop',
        status: 'resolved',
        assigned_to: 'maya@acme-shop.dev'
      },
      status: {
        kind: 'awaiting',
        description: 'Update Sentry issue',
        scopes: ['once'],
        untrustedSources: ['sentry_get_issue_details']
      }
    }

    render(
      <ApprovalCard
        tool={tool}
        description="Update Sentry issue"
        scopes={['once']}
        untrustedSources={['sentry_get_issue_details']}
        onAnswer={vi.fn()}
      />
    )

    const card = screen.getByRole('group', { name: 'Approve sentry_update_issue?' })
    expect(card.textContent).toContain('#904218')
    expect(card.textContent).toContain('acme-shop')
    expect(screen.getByText('resolved')).toBeTruthy()
    expect(screen.getByText('maya@acme-shop.dev')).toBeTruthy()
  })

  it('shows Unassigned when sentry_update_issue clears assigned_to', () => {
    const tool: ToolView = {
      id: 't4',
      name: 'sentry_update_issue',
      input: { issue_id: '904218', assigned_to: '' },
      status: {
        kind: 'awaiting',
        description: 'Unassign Sentry issue',
        scopes: ['once'],
        untrustedSources: []
      }
    }

    render(
      <ApprovalCard
        tool={tool}
        description="Unassign Sentry issue"
        scopes={['once']}
        untrustedSources={[]}
        onAnswer={vi.fn()}
      />
    )

    expect(screen.getByText('Unassigned')).toBeTruthy()
  })

  it('renders Slack post preview with channel, thread badge, Markdown body, and Raw JSON toggle', () => {
    const tool: ToolView = {
      id: 't4b',
      name: 'slack_post_message',
      input: {
        channel: '#incidents',
        thread_ts: '1764599295.000180',
        text: '**CHECKOUT-412** mitigated via rollback.'
      },
      status: {
        kind: 'awaiting',
        description: 'Post a Slack incident update',
        scopes: ['once'],
        untrustedSources: ['slack_read_channel']
      }
    }

    render(
      <ApprovalCard
        tool={tool}
        description="Post a Slack incident update"
        scopes={['once']}
        untrustedSources={['slack_read_channel']}
        onAnswer={vi.fn()}
      />
    )

    const card = screen.getByRole('group', { name: 'Approve slack_post_message?' })
    expect(card.textContent).toContain('incidents')
    expect(card.textContent).toContain('Slack update')
    expect(card.textContent).toContain('Thread 1764599295.000180')
    expect(screen.getByText('CHECKOUT-412').tagName).toBe('STRONG')

    fireEvent.click(screen.getByRole('button', { name: 'Raw JSON' }))
    expect(card.textContent).toContain('"channel": "#incidents"')
  })

  it('renders Linear issue and comment previews with team key, priority, and Markdown body', () => {
    const createTool: ToolView = {
      id: 't4c',
      name: 'linear_create_issue',
      input: {
        team_key: 'ENG',
        priority: 1,
        title: '[P1] Guard paymentIntent.metadata',
        description: 'Correlated to **e4f9a21**.'
      },
      status: {
        kind: 'awaiting',
        description: 'Create a Linear ticket',
        scopes: ['once'],
        untrustedSources: ['sentry_get_issue_details']
      }
    }

    render(
      <ApprovalCard
        tool={createTool}
        description="Create a Linear ticket"
        scopes={['once']}
        untrustedSources={['sentry_get_issue_details']}
        onAnswer={vi.fn()}
      />
    )

    const card = screen.getByRole('group', { name: 'Approve linear_create_issue?' })
    expect(card.textContent).toContain('ENG')
    expect(card.textContent).toContain('Linear ticket')
    expect(card.textContent).toContain('Urgent')
    expect(card.textContent).toContain('[P1] Guard paymentIntent.metadata')
    expect(screen.getByText('e4f9a21').tagName).toBe('STRONG')
  })

  it('falls back to raw JSON without a preview toggle for generic tools', () => {
    const tool: ToolView = {
      id: 't5',
      name: 'custom_write_tool',
      input: { target: 'prod', force: true },
      status: {
        kind: 'awaiting',
        description: 'Run custom write',
        scopes: ['once'],
        untrustedSources: []
      }
    }

    render(
      <ApprovalCard
        tool={tool}
        description="Run custom write"
        scopes={['once']}
        untrustedSources={[]}
        onAnswer={vi.fn()}
      />
    )

    expect(screen.queryByRole('button', { name: 'Raw JSON' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Approve custom_write_tool?' }).textContent).toContain(
      '"target": "prod"'
    )
  })
})

describe('ToolCard redaction pill', () => {
  it('shows Redacted Secrets pill and scrubbed labels when secrets were hidden', () => {
    const tool: ToolView = {
      id: 't6',
      name: 'sentry_get_issue_details',
      input: { issue_id: '904218' },
      status: { kind: 'finished', result: { ok: true } },
      redacted: ['Bearer token', 'database URL']
    }

    render(<ToolCard tool={tool} />)
    const card = screen.getByTestId('tool-t6')
    expect(card.textContent).toContain('Redacted Secrets (2)')
    expect(card.textContent).toContain('Redacted before model: Bearer token, database URL')
  })
})
