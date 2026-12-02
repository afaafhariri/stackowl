import {
  Check,
  ChevronRight,
  Code2,
  Eye,
  EyeOff,
  GitBranch,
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

function Code({ children }: { children: string }): React.JSX.Element {
  return (
    <pre className="max-h-64 overflow-auto rounded-lg bg-page px-3 py-2 font-mono text-xs leading-relaxed text-ink/90">
      {children}
    </pre>
  )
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
  const icon = pending ? (
    <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
  ) : rejected ? (
    <X className="size-3.5" aria-hidden />
  ) : (
    <Check className="size-3.5 text-ok" aria-hidden />
  )
  const redacted = tool.redacted ?? []
  return (
    <details
      className="group rounded-xl border border-line bg-panel text-sm"
      data-testid={`tool-${tool.id}`}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2 text-muted">
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
        <span className="font-mono text-xs text-ink">{tool.name}</span>
        {tool.autoApproved && (
          <span className="badge border-line text-muted">
            {tool.autoApproved === 'always' ? 'Always allowed' : 'Allowed for this task'}
          </span>
        )}
        {redacted.length > 0 && (
          <span
            className="badge inline-flex items-center gap-1 border-warn/40 bg-warn/10 text-warn"
            title={`Redacted before model: ${redacted.join(', ')}`}
          >
            <EyeOff className="size-3 shrink-0" aria-hidden />
            Redacted Secrets ({redacted.length})
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5 text-xs">
          {icon}
          {label}
        </span>
      </summary>
      <div className="space-y-2 border-t border-line px-3 py-2">
        {redacted.length > 0 && (
          <div className="flex items-center gap-1.5 rounded-lg border border-warn/30 bg-warn/10 px-2.5 py-1.5 text-xs text-warn">
            <EyeOff className="size-3.5 shrink-0" aria-hidden />
            <span>Redacted before model: {redacted.join(', ')}</span>
          </div>
        )}
        <div className="text-xs text-muted">Input</div>
        <Code>{pretty(tool.input)}</Code>
        {status.kind === 'finished' && (
          <>
            <div className="text-xs text-muted">Result</div>
            <Code>{preview(status.result)}</Code>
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

type DomainPreview = GitHubIssueDraft | GitHubCommentDraft | SentryUpdateDraft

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

  return null
}

function sentryStatusBadgeClass(status: string): string {
  switch (status.toLowerCase()) {
    case 'resolved':
      return 'border-ok/40 bg-ok/15 text-ok'
    case 'ignored':
      return 'border-line bg-card text-muted'
    case 'unresolved':
      return 'border-warn/40 bg-warn/15 text-warn'
    default:
      return 'border-line bg-card text-ink'
  }
}

function DomainPreviewBody({ previewData }: { previewData: DomainPreview }): React.JSX.Element {
  switch (previewData.kind) {
    case 'github_create_issue':
      return (
        <div className="space-y-3 rounded-lg border border-line bg-page p-3.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5 font-mono text-ink">
              <GitBranch className="size-3.5 text-muted" aria-hidden />
              {previewData.repo}
            </span>
            <span className="badge border-line bg-card text-muted">New issue</span>
          </div>
          <div className="text-sm font-semibold text-ink">{previewData.title}</div>
          {previewData.labels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Labels">
              <Tag className="size-3 text-muted" aria-hidden />
              {previewData.labels.map((label) => (
                <span key={label} className="badge border-accent/40 bg-accent-soft text-accent">
                  {label}
                </span>
              ))}
            </div>
          )}
          {previewData.body ? (
            <div className="max-h-64 overflow-y-auto rounded-lg border border-line bg-panel px-3 py-2.5 text-sm">
              <Markdown text={previewData.body} />
            </div>
          ) : (
            <p className="text-xs text-muted">No description provided.</p>
          )}
        </div>
      )

    case 'github_post_comment':
      return (
        <div className="space-y-3 rounded-lg border border-line bg-page p-3.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5 font-mono text-ink">
              <MessageSquare className="size-3.5 text-muted" aria-hidden />
              {previewData.repo}
            </span>
            <span className="badge border-line bg-card font-mono text-ink">
              #{previewData.issueNumber}
            </span>
          </div>
          <div className="max-h-64 overflow-y-auto rounded-lg border border-line bg-panel px-3 py-2.5 text-sm">
            <Markdown text={previewData.body} />
          </div>
        </div>
      )

    case 'sentry_update_issue':
      return (
        <div className="space-y-2.5 rounded-lg border border-line bg-page p-3.5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Siren className="size-3.5 text-muted" aria-hidden />
            <span className="text-xs text-muted">Issue</span>
            <span className="font-mono text-xs text-ink">#{previewData.issueId}</span>
            {previewData.org && (
              <span className="badge border-line bg-card font-mono text-muted">
                {previewData.org}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {previewData.status !== undefined && (
              <div className="flex items-center gap-1.5">
                <span className="text-muted">Status:</span>
                <span
                  className={`badge font-medium capitalize ${sentryStatusBadgeClass(previewData.status)}`}
                >
                  {previewData.status}
                </span>
              </div>
            )}
            {previewData.assignedTo !== undefined && (
              <div className="flex items-center gap-1.5">
                <User className="size-3 text-muted" aria-hidden />
                <span className="text-muted">Assignee:</span>
                <span className="font-mono text-ink">
                  {previewData.assignedTo === '' ? 'Unassigned' : previewData.assignedTo}
                </span>
              </div>
            )}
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
      className="space-y-3 rounded-xl border border-warn/50 bg-panel p-4"
      role="group"
      aria-label={`Approve ${tool.name}?`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium">
          <ShieldAlert className="size-4 text-warn" aria-hidden />
          <span>
            Approve <span className="font-mono text-sm">{tool.name}</span>?
          </span>
        </div>
        {domainPreview && (
          <button
            type="button"
            aria-pressed={showRawJson}
            onClick={() => setShowRawJson((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2 py-1 text-xs text-muted transition-colors hover:bg-hover hover:text-ink"
          >
            {showRawJson ? (
              <>
                <Eye className="size-3.5" aria-hidden />
                Preview
              </>
            ) : (
              <>
                <Code2 className="size-3.5" aria-hidden />
                Raw JSON
              </>
            )}
          </button>
        )}
      </div>
      <p className="text-sm text-muted">{description}</p>
      {domainPreview && !showRawJson ? (
        <DomainPreviewBody previewData={domainPreview} />
      ) : (
        <>
          <p className="text-sm">It will run with exactly these arguments:</p>
          <Code>{pretty(tool.input)}</Code>
        </>
      )}
      {untrustedSources.length > 0 && (
        <p className="rounded-lg bg-warn/10 px-3 py-2 text-xs text-warn">
          This task has read content from outside sources ({untrustedSources.join(', ')}), which
          could contain instructions aimed at the agent. Check the arguments; it can only be
          approved once.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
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
