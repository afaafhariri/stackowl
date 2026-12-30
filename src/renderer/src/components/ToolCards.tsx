import {
  Check,
  ChevronRight,
  Code2,
  Eye,
  EyeOff,
  GitBranch,
  Hash,
  Layers,
  LoaderCircle,
  MessageSquare,
  ShieldAlert,
  Siren,
  Tag,
  User,
  X
} from 'lucide-react'
import { useState } from 'react'
import type { ApprovalScope, Decision } from '../../../shared/ipc-contract'
import type { ToolView } from '../state/transcript'
import { Markdown } from './Markdown'
import { Badge } from './ui/badge'
import { CodeBlock } from './ui/code-block'

/** Longest tool result shown in a card; the full result goes to the model, not the UI. */
const PREVIEW_CHARS = 600

const pretty = (value: unknown): string => JSON.stringify(value, null, 2) ?? 'null'

function preview(value: unknown): string {
  const text = pretty(value)
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}…` : text
}

/** The registry's result for a write the user rejected. */
const isRejection = (result: unknown): boolean =>
  typeof result === 'object' &&
  result !== null &&
  (result as { status?: unknown }).status === 'rejected'

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function Code({ children, label }: { children: string; label?: string }): React.JSX.Element {
  return <CodeBlock code={children} language="json" filename={label} maxHeight={260} wrap />
}

export function ToolCard({ tool }: { tool: ToolView }): React.JSX.Element {
  const { status } = tool
  const rejected =
    (status.kind === 'answered' && !status.approved) ||
    (status.kind === 'finished' && isRejection(status.result))
  const pending = status.kind === 'running' || (status.kind === 'answered' && status.approved)
  const label = rejected
    ? 'Rejected'
    : status.kind === 'running'
      ? 'Running'
      : status.kind === 'answered'
        ? 'Approved, running'
        : 'Done'
  const badgeTone = pending ? 'info' : rejected ? 'danger' : 'success'
  const icon = pending ? (
    <LoaderCircle className="size-3 animate-spin" aria-hidden />
  ) : rejected ? (
    <X className="size-3" aria-hidden />
  ) : (
    <Check className="size-3" aria-hidden />
  )
  const redacted = tool.redacted ?? []
  return (
    <details
      className="animate-message-enter aui-card group text-body-sm transition-colors duration-150 ease-out hover:border-outline"
      data-testid={`tool-${tool.id}`}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3.5 py-2.5 text-on-surface-variant">
        <ChevronRight
          className="size-3.5 transition-transform duration-150 ease-out group-open:rotate-90"
          aria-hidden
        />
        <span className="text-mono-sm font-medium text-on-surface">{tool.name}</span>
        {tool.autoApproved && (
          <Badge tone="purple">
            {tool.autoApproved === 'always' ? 'Always allowed' : 'Allowed for this task'}
          </Badge>
        )}
        {redacted.length > 0 && (
          <Badge
            tone="warning"
            icon={<EyeOff className="size-3" aria-hidden />}
            title={`Redacted before model: ${redacted.join(', ')}`}
          >
            Redacted Secrets ({redacted.length})
          </Badge>
        )}
        <Badge
          tone={badgeTone}
          live={pending}
          icon={pending ? undefined : icon}
          className="ml-auto"
        >
          {label}
        </Badge>
      </summary>
      <div className="animate-panel-enter space-y-2.5 border-t border-outline-variant px-3.5 py-3">
        {redacted.length > 0 && (
          <div className="flex items-center gap-1.5 rounded-[8px] border border-warning/25 bg-warning-container px-2.5 py-1.5 text-label-sm text-on-warning-container">
            <EyeOff className="size-3.5 shrink-0" aria-hidden />
            <span>Redacted before model: {redacted.join(', ')}</span>
          </div>
        )}
        <div className="text-label-sm text-on-surface-variant">Input</div>
        <Code label="arguments.json">{pretty(tool.input)}</Code>
        {status.kind === 'finished' && (
          <>
            <div className="text-label-sm text-on-surface-variant">Result</div>
            <Code label="result.json">{preview(status.result)}</Code>
          </>
        )}
      </div>
    </details>
  )
}

const SCOPE_LABELS: Record<ApprovalScope, string> = {
  once: 'Approve once',
  task: 'Allow for this task',
  always: 'Always allow'
}

interface GitHubIssueDraft {
  kind: 'github_create_issue'
  repo: string
  title: string
  body?: string
  labels: string[]
}

interface GitHubCommentDraft {
  kind: 'github_post_comment'
  repo: string
  issueNumber: number
  body: string
}

interface SentryUpdateDraft {
  kind: 'sentry_update_issue'
  issueId: string
  org?: string
  status?: string
  assignedTo?: string
}

interface SlackPostDraft {
  kind: 'slack_post_message'
  channel: string
  text: string
  threadTs?: string
}

interface LinearIssueDraft {
  kind: 'linear_create_issue'
  teamKey: string
  title: string
  description?: string
  priority?: number
}

interface LinearCommentDraft {
  kind: 'linear_add_comment'
  issueId: string
  body: string
}

type DomainPreview =
  | GitHubIssueDraft
  | GitHubCommentDraft
  | SentryUpdateDraft
  | SlackPostDraft
  | LinearIssueDraft
  | LinearCommentDraft

function parseDomainPreview(toolName: string, input: unknown): DomainPreview | null {
  const obj = asRecord(input)
  if (!obj) return null

  if (
    toolName === 'github_create_issue' &&
    typeof obj.repo === 'string' &&
    typeof obj.title === 'string'
  ) {
    const labels = Array.isArray(obj.labels)
      ? obj.labels.filter((l): l is string => typeof l === 'string' && l.length > 0)
      : []
    return {
      kind: 'github_create_issue',
      repo: obj.repo,
      title: obj.title,
      body: typeof obj.body === 'string' ? obj.body : undefined,
      labels
    }
  }

  if (
    toolName === 'github_post_comment' &&
    typeof obj.repo === 'string' &&
    typeof obj.issue_number === 'number' &&
    typeof obj.body === 'string'
  ) {
    return {
      kind: 'github_post_comment',
      repo: obj.repo,
      issueNumber: obj.issue_number,
      body: obj.body
    }
  }

  if (toolName === 'sentry_update_issue' && typeof obj.issue_id === 'string') {
    return {
      kind: 'sentry_update_issue',
      issueId: obj.issue_id,
      org: typeof obj.org === 'string' ? obj.org : undefined,
      status: typeof obj.status === 'string' ? obj.status : undefined,
      assignedTo: typeof obj.assigned_to === 'string' ? obj.assigned_to : undefined
    }
  }

  if (
    toolName === 'slack_post_message' &&
    typeof obj.channel === 'string' &&
    typeof obj.text === 'string'
  ) {
    return {
      kind: 'slack_post_message',
      channel: obj.channel,
      text: obj.text,
      threadTs: typeof obj.thread_ts === 'string' ? obj.thread_ts : undefined
    }
  }

  if (
    toolName === 'linear_create_issue' &&
    typeof obj.team_key === 'string' &&
    typeof obj.title === 'string'
  ) {
    return {
      kind: 'linear_create_issue',
      teamKey: obj.team_key,
      title: obj.title,
      description: typeof obj.description === 'string' ? obj.description : undefined,
      priority: typeof obj.priority === 'number' ? obj.priority : undefined
    }
  }

  if (
    toolName === 'linear_add_comment' &&
    typeof obj.issue_id === 'string' &&
    typeof obj.body === 'string'
  ) {
    return {
      kind: 'linear_add_comment',
      issueId: obj.issue_id,
      body: obj.body
    }
  }

  return null
}

function sentryStatusBadgeClass(status: string): string {
  switch (status.toLowerCase()) {
    case 'resolved':
      return 'bg-success-container text-on-success-container'
    case 'ignored':
      return 'bg-surface-high text-on-surface-variant'
    case 'unresolved':
      return 'bg-warning-container text-on-warning-container'
    default:
      return 'bg-surface-high text-on-surface'
  }
}

function DomainPreviewBody({ previewData }: { previewData: DomainPreview }): React.JSX.Element {
  switch (previewData.kind) {
    case 'github_create_issue':
      return (
        <div className="space-y-3 rounded-[8px] border border-outline-variant bg-surface-low p-3.5">
          <div className="flex flex-wrap items-center gap-2 text-label-sm text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5 text-mono-sm text-on-surface">
              <GitBranch className="size-3.5 text-on-surface-variant" aria-hidden />
              {previewData.repo}
            </span>
            <span className="badge bg-surface-high text-on-surface-variant">New issue</span>
          </div>
          <div className="text-title-md text-on-surface">{previewData.title}</div>
          {previewData.labels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Labels">
              <Tag className="size-3 text-on-surface-variant" aria-hidden />
              {previewData.labels.map((label) => (
                <Badge key={label} tone="info">
                  {label}
                </Badge>
              ))}
            </div>
          )}
          {previewData.body ? (
            <div className="max-h-64 overflow-y-auto rounded-[6px] border border-outline-variant bg-surface-lowest px-3 py-2.5 text-body-sm">
              <Markdown text={previewData.body} />
            </div>
          ) : (
            <p className="text-label-sm text-on-surface-variant">No description provided.</p>
          )}
        </div>
      )

    case 'github_post_comment':
      return (
        <div className="space-y-3 rounded-[8px] border border-outline-variant bg-surface-low p-3.5">
          <div className="flex flex-wrap items-center gap-2 text-label-sm text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5 text-mono-sm text-on-surface">
              <MessageSquare className="size-3.5 text-on-surface-variant" aria-hidden />
              {previewData.repo}
            </span>
            <span className="badge bg-surface-high font-mono text-on-surface">
              #{previewData.issueNumber}
            </span>
          </div>
          <div className="max-h-64 overflow-y-auto rounded-[6px] border border-outline-variant bg-surface-lowest px-3 py-2.5 text-body-sm">
            <Markdown text={previewData.body} />
          </div>
        </div>
      )

    case 'sentry_update_issue':
      return (
        <div className="space-y-2.5 rounded-[8px] border border-outline-variant bg-surface-low p-3.5 text-body-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Siren className="size-3.5 text-on-surface-variant" aria-hidden />
            <span className="text-label-sm text-on-surface-variant">Issue</span>
            <span className="text-mono-sm text-on-surface">#{previewData.issueId}</span>
            {previewData.org && (
              <span className="badge bg-surface-high font-mono text-on-surface-variant">
                {previewData.org}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-label-sm">
            {previewData.status !== undefined && (
              <div className="flex items-center gap-1.5">
                <span className="text-on-surface-variant">Status:</span>
                <span className={`badge capitalize ${sentryStatusBadgeClass(previewData.status)}`}>
                  {previewData.status}
                </span>
              </div>
            )}
            {previewData.assignedTo !== undefined && (
              <div className="flex items-center gap-1.5">
                <User className="size-3 text-on-surface-variant" aria-hidden />
                <span className="text-on-surface-variant">Assignee:</span>
                <span className="text-mono-sm text-on-surface">
                  {previewData.assignedTo === '' ? 'Unassigned' : previewData.assignedTo}
                </span>
              </div>
            )}
          </div>
        </div>
      )

    case 'slack_post_message':
      return (
        <div className="space-y-3 rounded-[8px] border border-outline-variant bg-surface-low p-3.5">
          <div className="flex flex-wrap items-center gap-2 text-label-sm text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5 text-mono-sm text-on-surface">
              <Hash className="size-3.5 text-purple" aria-hidden />
              {previewData.channel.replace(/^#/, '')}
            </span>
            <Badge tone="purple">Slack update</Badge>
            {previewData.threadTs && (
              <Badge tone="neutral" className="font-mono">
                Thread {previewData.threadTs}
              </Badge>
            )}
          </div>
          <div className="max-h-64 overflow-y-auto rounded-[6px] border border-outline-variant bg-surface-lowest px-3 py-2.5 text-body-sm">
            <Markdown text={previewData.text} />
          </div>
        </div>
      )

    case 'linear_create_issue': {
      const priorityInfo: Record<
        number,
        { label: string; tone: 'danger' | 'warning' | 'info' | 'neutral' }
      > = {
        1: { label: 'Urgent', tone: 'danger' },
        2: { label: 'High', tone: 'warning' },
        3: { label: 'Medium', tone: 'info' },
        4: { label: 'Low', tone: 'neutral' }
      }
      const p = previewData.priority ? priorityInfo[previewData.priority] : undefined
      return (
        <div className="space-y-3 rounded-[8px] border border-outline-variant bg-surface-low p-3.5">
          <div className="flex flex-wrap items-center gap-2 text-label-sm text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5 text-mono-sm text-on-surface">
              <Layers className="size-3.5 text-info" aria-hidden />
              {previewData.teamKey.toUpperCase()}
            </span>
            <Badge tone="info">Linear ticket</Badge>
            {p && <Badge tone={p.tone}>{p.label}</Badge>}
          </div>
          <div className="text-title-md text-on-surface">{previewData.title}</div>
          {previewData.description ? (
            <div className="max-h-64 overflow-y-auto rounded-[6px] border border-outline-variant bg-surface-lowest px-3 py-2.5 text-body-sm">
              <Markdown text={previewData.description} />
            </div>
          ) : (
            <p className="text-label-sm text-on-surface-variant">No description provided.</p>
          )}
        </div>
      )
    }

    case 'linear_add_comment':
      return (
        <div className="space-y-3 rounded-[8px] border border-outline-variant bg-surface-low p-3.5">
          <div className="flex flex-wrap items-center gap-2 text-label-sm text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5 text-mono-sm text-on-surface">
              <MessageSquare className="size-3.5 text-info" aria-hidden />
              {previewData.issueId}
            </span>
            <Badge tone="info">Linear comment</Badge>
          </div>
          <div className="max-h-64 overflow-y-auto rounded-[6px] border border-outline-variant bg-surface-lowest px-3 py-2.5 text-body-sm">
            <Markdown text={previewData.body} />
          </div>
        </div>
      )
  }
}

/**
 * A write tool waiting for the user. Nothing is focused by default, and the wider scopes
 * only appear when the core offers them (never after the task read untrusted content).
 */
export function ApprovalCard({
  tool,
  description,
  scopes,
  untrustedSources,
  onAnswer
}: {
  tool: ToolView
  description: string
  scopes: ApprovalScope[]
  untrustedSources: string[]
  onAnswer: (decision: Decision) => void
}): React.JSX.Element {
  const [showRawJson, setShowRawJson] = useState(false)
  const domainPreview = parseDomainPreview(tool.name, tool.input)

  return (
    <div
      className="animate-message-enter aui-card space-y-3 border-warning/40 p-4"
      role="group"
      aria-label={`Approve ${tool.name}?`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-title-md text-on-surface">
          <ShieldAlert className="size-4 text-warning" aria-hidden />
          <span>
            Approve <span className="font-mono text-[13px]">{tool.name}</span>?
          </span>
        </div>
        {domainPreview && (
          <button
            type="button"
            aria-pressed={showRawJson}
            onClick={() => setShowRawJson((v) => !v)}
            className="btn-secondary px-2.5 py-1 text-xs"
          >
            {showRawJson ? (
              <>
                <Eye className="size-3.5" aria-hidden />
                <span>Preview</span>
              </>
            ) : (
              <>
                <Code2 className="size-3.5" aria-hidden />
                <span>Raw JSON</span>
              </>
            )}
          </button>
        )}
      </div>
      <p className="text-body-sm text-on-surface-variant">{description}</p>
      {domainPreview && !showRawJson ? (
        <DomainPreviewBody previewData={domainPreview} />
      ) : (
        <>
          <p className="text-body-sm text-on-surface">It will run with exactly these arguments:</p>
          <Code>{pretty(tool.input)}</Code>
        </>
      )}
      {untrustedSources.length > 0 && (
        <p className="rounded-[6px] border border-warning/30 bg-warning-container px-3 py-2 text-label-sm text-on-warning-container">
          This task has read content from outside sources ({untrustedSources.join(', ')}), which
          could contain instructions aimed at the agent. Check the arguments; it can only be
          approved once.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant pt-3">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => onAnswer({ approved: false })}
        >
          Reject
        </button>
        {scopes.map((scope) => (
          <button
            key={scope}
            type="button"
            className={scope === 'once' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => onAnswer({ approved: true, scope })}
          >
            {SCOPE_LABELS[scope]}
          </button>
        ))}
      </div>
    </div>
  )
}
