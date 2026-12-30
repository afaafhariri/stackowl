import { ArrowRight, Check, Copy, EyeOff, Terminal } from 'lucide-react'
import { useMemo, useState } from 'react'
import type {
  ActivityEntry,
  ActivityTone,
  InvestigationSummary
} from '../../../shared/ipc-contract'
import { useResizablePane } from '../state/useResizablePane'
import { SegmentedTabs } from './Controls'
import { ResizeHandle } from './ResizeHandle'
import { Badge } from './ui/badge'
import { CodeBlock } from './ui/code-block'
import { EmptyState } from './ui/empty-state'

type LogFilter = 'all' | 'investigations' | 'warnings'

const TONE_TAG: Record<ActivityTone, string> = {
  neutral: 'INFO ',
  accent: 'RUN  ',
  ok: 'OK   ',
  warn: 'WARN ',
  danger: 'ERROR'
}

const TONE_COLOR: Record<ActivityTone, string> = {
  neutral: 'text-on-surface-variant',
  accent: 'text-info',
  ok: 'text-success',
  warn: 'text-warning',
  danger: 'text-error'
}

function formatLogTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString(undefined, {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function formatLogLine(entry: ActivityEntry): string {
  const ts = formatLogTime(entry.at)
  const tag = TONE_TAG[entry.tone]
  return entry.detail
    ? `${ts} [${tag}] ${entry.label} — ${entry.detail}`
    : `${ts} [${tag}] ${entry.label}`
}

export function AgentLogs({
  activity,
  investigations,
  onOpenInvestigation
}: {
  activity: ActivityEntry[]
  investigations: InvestigationSummary[]
  onOpenInvestigation: (id: string) => void
}): React.JSX.Element {
  const [filter, setFilter] = useState<LogFilter>('all')
  const [selected, setSelected] = useState<string>('live')
  const [copied, setCopied] = useState(false)
  const listPane = useResizablePane({
    storageKey: 'stackowl:pane:logs-list',
    defaultWidth: 380,
    minWidth: 280,
    maxWidth: 620
  })

  const filteredActivity = useMemo(() => {
    if (filter === 'warnings') {
      return activity.filter((e) => e.tone === 'warn' || e.tone === 'danger')
    }
    return activity
  }, [activity, filter])

  const selectedInvestigation =
    selected === 'live' ? null : (investigations.find((i) => i.id === selected) ?? null)

  const logText = useMemo(() => {
    if (selectedInvestigation) {
      const lines = [
        `# Investigation: ${selectedInvestigation.title}`,
        `id: ${selectedInvestigation.id}`,
        `updated: ${selectedInvestigation.updatedAt}`,
        `model: ${selectedInvestigation.model}`,
        `messages: ${selectedInvestigation.messageCount}`,
        selectedInvestigation.sentryIssue
          ? `sentry_issue: ${selectedInvestigation.sentryIssue}`
          : null,
        selectedInvestigation.repo ? `repo: ${selectedInvestigation.repo}` : null,
        selectedInvestigation.redactedCount > 0
          ? `redacted_secrets: ${selectedInvestigation.redactedCount} (${selectedInvestigation.redactedLabels.join(', ')})`
          : 'redacted_secrets: 0',
        selectedInvestigation.untrustedSources.length > 0
          ? `untrusted_sources: ${selectedInvestigation.untrustedSources.join(', ')}`
          : 'untrusted_sources: none'
      ].filter(Boolean)
      return lines.join('\n')
    }
    return filteredActivity.map(formatLogLine).join('\n')
  }, [filteredActivity, selectedInvestigation])

  const handleCopy = (): void => {
    if (!logText) return
    void navigator.clipboard?.writeText(logText).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    })
  }

  const warningCount = useMemo(
    () => activity.filter((e) => e.tone === 'warn' || e.tone === 'danger').length,
    [activity]
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      {/* Left Column: Streams & Saved Runs */}
      <section
        aria-label="Agent triage runs"
        style={{ '--pane-w': `${listPane.width}px` } as React.CSSProperties}
        className="flex min-h-0 w-full flex-col gap-4 border-b border-outline-variant bg-surface p-6 lg:w-[var(--pane-w)] lg:shrink-0 lg:overflow-y-auto lg:border-b-0"
      >
        <header className="flex flex-col gap-1">
          <h1 className="text-headline-lg text-on-surface">Agent logs</h1>
          <p className="text-body-sm text-on-surface-variant">
            Local execution traces from StackOwl&apos;s triage engine, including tool calls,
            redactions, and approval decisions.
          </p>
        </header>

        <SegmentedTabs
          ariaLabel="Log stream filter"
          value={filter}
          onChange={(next) => {
            setFilter(next)
            if (next !== 'investigations') setSelected('live')
          }}
          className="self-start"
          options={[
            {
              value: 'all',
              label: `All (${activity.length})`,
              measureKey: String(activity.length)
            },
            {
              value: 'warnings',
              label: `Warnings (${warningCount})`,
              measureKey: String(warningCount)
            },
            {
              value: 'investigations',
              label: `Saved runs (${investigations.length})`,
              measureKey: String(investigations.length)
            }
          ]}
        />

        <div className="flex flex-col gap-3">
          {filter !== 'investigations' && (
            <button
              type="button"
              onClick={() => setSelected('live')}
              className={`interactive-card flex w-full flex-col gap-1.5 rounded-[10px] border p-4 text-left ${
                selected === 'live'
                  ? 'border-primary/45 bg-info-container/25 ring-1 ring-primary/15'
                  : 'border-outline-variant bg-surface-lowest hover:border-outline hover:bg-surface-container/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-mono-sm text-on-surface-variant">activity.jsonl</span>
                <Badge tone="info" live>
                  Live stream
                </Badge>
              </div>
              <h2 className="text-title-md text-on-surface">
                {filter === 'warnings' ? 'Warnings, redactions & errors' : 'All local agent events'}
              </h2>
              <p className="text-body-sm text-on-surface-variant tabular-nums">
                {filteredActivity.length} recorded{' '}
                {filteredActivity.length === 1 ? 'event' : 'events'} · Stored locally (30d
                retention)
              </p>
            </button>
          )}

          {investigations.map((inv) => {
            const active = selected === inv.id
            return (
              <button
                key={inv.id}
                type="button"
                onClick={() => setSelected(inv.id)}
                className={`interactive-card flex w-full flex-col gap-1.5 rounded-[10px] border p-4 text-left ${
                  active
                    ? 'border-primary/45 bg-info-container/25 ring-1 ring-primary/15'
                    : 'border-outline-variant bg-surface-lowest hover:border-outline hover:bg-surface-container/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-mono-sm text-on-surface-variant tabular-nums">
                    {inv.sentryIssue ?? inv.id.slice(0, 8)}
                  </span>
                  <Badge tone="success" dot>
                    Saved
                  </Badge>
                </div>
                <h2 className="truncate text-title-md text-on-surface">{inv.title}</h2>
                <div className="flex flex-wrap items-center gap-2 text-body-sm text-on-surface-variant tabular-nums">
                  <span>{inv.messageCount} messages</span>
                  {inv.redactedCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-warning">
                      <EyeOff className="size-3" aria-hidden />
                      {inv.redactedCount} redacted
                    </span>
                  )}
                  <span>
                    {new Date(inv.updatedAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric'
                    })}
                  </span>
                </div>
              </button>
            )
          })}

          {filter === 'investigations' && investigations.length === 0 && (
            <EmptyState
              icon={<Terminal className="size-5 text-on-surface-variant" aria-hidden />}
              title="No saved investigations yet"
              text="Completed triage runs are stored locally so you can reopen or export postmortems."
            />
          )}
        </div>
      </section>

      <ResizeHandle
        ariaLabel="Resize agent runs list"
        value={listPane.width}
        min={listPane.minWidth}
        max={listPane.maxWidth}
        side="right"
        onResize={listPane.resize}
        onReset={listPane.reset}
        className="hidden lg:block"
      />

      {/* Right Column: Structured Log Output */}
      <section
        aria-label="Run log output"
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-6 bg-surface-lowest p-6 lg:overflow-y-auto"
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant pb-5">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-mono-sm text-on-surface-variant tabular-nums">
                {selectedInvestigation
                  ? `RUN · ${selectedInvestigation.sentryIssue ?? selectedInvestigation.id}`
                  : 'LOCAL AUDIT STREAM · activity.jsonl'}
              </span>
              <h2 className="text-headline-md text-on-surface">
                {selectedInvestigation ? selectedInvestigation.title : 'Triage execution log'}
              </h2>
              <p className="text-body-md text-on-surface-variant">
                {selectedInvestigation
                  ? `Model: ${selectedInvestigation.model}${selectedInvestigation.repo ? ` · Repo: ${selectedInvestigation.repo}` : ''}`
                  : 'Append-only audit trail persisted on disk with secrets redacted before storage.'}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={!logText}
                onClick={handleCopy}
                className="btn-secondary"
              >
                {copied ? (
                  <>
                    <Check className="size-3.5 text-success" aria-hidden />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" aria-hidden />
                    <span>Copy log</span>
                  </>
                )}
              </button>
              {selectedInvestigation && (
                <button
                  type="button"
                  onClick={() => onOpenInvestigation(selectedInvestigation.id)}
                  className="btn-primary group"
                >
                  <span>Open in chat</span>
                  <ArrowRight
                    className="size-3.5 transition-transform duration-150 ease-out group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </button>
              )}
            </div>
          </div>

          {selectedInvestigation ? (
            <CodeBlock
              code={logText}
              filename={`investigations/${selectedInvestigation.id}.json`}
              language="yaml"
              wrap
            />
          ) : (
            <div className="aui-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-outline-variant bg-surface-container/60 px-4 py-2">
                <span className="inline-flex items-center gap-1.5 text-mono-sm text-on-surface">
                  <Terminal className="size-3.5 text-info" aria-hidden />
                  <span>userData/activity.jsonl</span>
                </span>
                <span className="text-label-sm text-on-surface-variant tabular-nums">
                  {filteredActivity.length} events
                </span>
              </div>

              {filteredActivity.length === 0 ? (
                <div className="p-6 text-body-sm text-on-surface-variant">
                  No activity recorded yet. Start an investigation or open the Triage queue to see
                  live events here.
                </div>
              ) : (
                <ol className="divide-y divide-outline-variant/50 p-2 font-mono text-mono-sm">
                  {filteredActivity.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 rounded-[6px] px-2.5 py-1.5 hover:bg-surface-container/60"
                    >
                      <time
                        dateTime={entry.at}
                        className="shrink-0 text-on-surface-variant tabular-nums"
                      >
                        {formatLogTime(entry.at)}
                      </time>
                      <span className={`shrink-0 font-medium ${TONE_COLOR[entry.tone]}`}>
                        [{TONE_TAG[entry.tone].trim()}]
                      </span>
                      <span className="text-on-surface">{entry.label}</span>
                      {entry.detail && (
                        <span className="min-w-0 break-all text-on-surface-variant">
                          — {entry.detail}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
