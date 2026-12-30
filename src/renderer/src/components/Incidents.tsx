import {
  ArrowRight,
  Bell,
  BookOpen,
  Check,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  History,
  Layers,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Siren,
  Terminal,
  TriangleAlert,
  Users
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { applyPlaybookToIncident } from '../../../core/playbooks'
import type {
  AgentApi,
  IncidentSummary,
  InvestigationSummary,
  SentrySort,
  SentryStatsPeriod,
  TriagePlaybook
} from '../../../shared/ipc-contract'
import { buildInvestigatePrompt, formatRelativeAge, useIncidents } from '../state/useIncidents'
import { useResizablePane } from '../state/useResizablePane'
import type { WatchdogState } from '../state/useWatchdog'
import { SegmentedTabs, SelectField } from './Controls'
import { ResizeHandle } from './ResizeHandle'
import { Badge, type BadgeTone } from './ui/badge'
import { CodeBlock } from './ui/code-block'
import { EmptyState } from './ui/empty-state'

const PERIODS: Array<{ value: SentryStatsPeriod; label: string }> = [
  { value: '1h', label: '1h' },
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '14d', label: '14d' }
]

const SORTS: Array<{ value: SentrySort; label: string }> = [
  { value: 'freq', label: 'Events' },
  { value: 'date', label: 'Last seen' },
  { value: 'user', label: 'Users' },
  { value: 'new', label: 'Newest' }
]

type SeverityFilter = 'all' | 'critical' | 'unhandled'
type InspectorTab = 'details' | 'prompt' | 'history'

const compactCount = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const exactCount = new Intl.NumberFormat('en')

function levelBadgeTone(level: string | null): BadgeTone {
  switch ((level ?? '').toLowerCase()) {
    case 'fatal':
      return 'danger'
    case 'error':
    case 'warning':
      return 'warning'
    default:
      return 'info'
  }
}

function isSafeHttpsUrl(url: string | null): url is string {
  if (!url) return false
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Unknown'
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return iso
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function Incidents({
  agent,
  busy,
  disabled,
  investigations = [],
  playbooks = [],
  watchdog,
  selectedIssueId,
  onSelectIssue,
  onInvestigate,
  onSelectInvestigation,
  onOpenSettings
}: {
  agent: AgentApi
  busy: boolean
  disabled: boolean
  investigations?: InvestigationSummary[]
  playbooks?: TriagePlaybook[]
  watchdog?: WatchdogState
  selectedIssueId?: string | null
  onSelectIssue?: (id: string | null) => void
  onInvestigate: (prompt: string) => void
  onSelectInvestigation?: (id: string) => void
  onOpenSettings: () => void
}): React.JSX.Element {
  const { data, loading, loadError, statsPeriod, sort, setStatsPeriod, setSort, refresh } =
    useIncidents(agent)

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SeverityFilter>('all')
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null)
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('details')
  const [selectedPlaybookId, setSelectedPlaybookId] = useState<string>('default')
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const selectedId = selectedIssueId !== undefined ? selectedIssueId : internalSelectedId
  const setSelectedId = (id: string | null): void => {
    setInternalSelectedId(id)
    onSelectIssue?.(id)
  }
  const queuePane = useResizablePane({
    storageKey: 'stackowl:pane:incidents-queue',
    defaultWidth: 420,
    minWidth: 300,
    maxWidth: 680
  })

  const subtitle =
    data?.status === 'ok'
      ? data.project
        ? `${data.org} / ${data.project}`
        : data.org
      : 'Active Sentry issues ready for one-click triage'

  const allIssues = useMemo(() => (data?.status === 'ok' ? data.issues : []), [data])

  const filteredIssues = useMemo(() => {
    const q = query.trim().toLowerCase()
    return allIssues.filter((issue) => {
      if (filter === 'critical' && (issue.level ?? '').toLowerCase() !== 'fatal') return false
      if (filter === 'unhandled' && !issue.unhandled) return false
      if (!q) return true
      return (
        (issue.shortId ?? '').toLowerCase().includes(q) ||
        issue.title.toLowerCase().includes(q) ||
        (issue.culprit ?? '').toLowerCase().includes(q) ||
        (issue.project ?? '').toLowerCase().includes(q)
      )
    })
  }, [allIssues, filter, query])

  const criticalCount = useMemo(
    () => allIssues.filter((i) => (i.level ?? '').toLowerCase() === 'fatal').length,
    [allIssues]
  )
  const unhandledCount = useMemo(() => allIssues.filter((i) => i.unhandled).length, [allIssues])

  const selectedIssue =
    filteredIssues.find((issue) => issue.id === selectedId) ?? filteredIssues[0] ?? null

  const relatedInvestigations = useMemo(() => {
    if (!selectedIssue) return []
    const shortId = selectedIssue.shortId?.toLowerCase()
    return investigations.filter(
      (inv) =>
        (shortId && inv.sentryIssue?.toLowerCase() === shortId) ||
        inv.title.toLowerCase().includes(shortId ?? selectedIssue.id)
    )
  }, [investigations, selectedIssue])

  const activePlaybook =
    selectedPlaybookId === 'default'
      ? null
      : (playbooks.find((pb) => pb.id === selectedPlaybookId) ?? null)

  const selectedPrompt =
    selectedIssue && data?.status === 'ok'
      ? activePlaybook
        ? applyPlaybookToIncident(activePlaybook, selectedIssue, data.org, data.project)
        : buildInvestigatePrompt(selectedIssue, data.org, data.project)
      : ''

  const unreadAlerts = useMemo(
    () => (watchdog?.status.alerts ?? []).filter((a) => !a.read),
    [watchdog]
  )

  const handleCopyPrompt = (): void => {
    if (!selectedPrompt) return
    void navigator.clipboard?.writeText(selectedPrompt).then(() => {
      setCopiedPrompt(true)
      window.setTimeout(() => setCopiedPrompt(false), 1800)
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      {/* Left Column: Triage Queue */}
      <section
        aria-label="Incident triage queue"
        style={{ '--pane-w': `${queuePane.width}px` } as React.CSSProperties}
        className="flex min-h-0 w-full flex-col gap-4 border-b border-outline-variant bg-surface p-6 lg:w-[var(--pane-w)] lg:shrink-0 lg:overflow-y-auto lg:border-b-0"
      >
        {/* Queue Title + Demo Badge */}
        <header className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-headline-lg text-on-surface">Incidents</h1>
              {data?.status === 'ok' && data.demo && (
                <Badge tone="purple" dot>
                  Offline demo
                </Badge>
              )}
            </div>
            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              aria-label="Refresh incidents"
              title="Refresh incidents"
              className="btn-icon"
            >
              <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
            </button>
          </div>
          <p className="text-body-sm text-on-surface-variant">{subtitle}</p>
        </header>

        {unreadAlerts.length > 0 && watchdog && (
          <div
            role="status"
            className="flex flex-col gap-2 rounded-[10px] border border-error/25 bg-error-container/45 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-label-sm font-medium text-on-error-container">
                <Bell className="size-3.5 text-error" aria-hidden />
                <span>
                  {unreadAlerts.length} new watchdog{' '}
                  {unreadAlerts.length === 1 ? 'alert' : 'alerts'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void watchdog.markRead()}
                className="text-label-sm font-medium text-on-error-container underline-offset-2 hover:underline"
              >
                Mark read
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {unreadAlerts.slice(0, 4).map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(alert.issueId)
                    void watchdog.markRead(alert.issueId)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-variant bg-surface-lowest px-2 py-1 text-left text-mono-sm text-on-surface transition-colors hover:bg-surface-container"
                >
                  <span className="font-medium">{alert.shortId ?? `#${alert.issueId}`}</span>
                  <span className="text-label-sm text-error uppercase">{alert.reason}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Search + Window/Sort Controls */}
        <div className="flex flex-col gap-3">
          <label className="relative flex items-center">
            <span className="sr-only">Filter incidents</span>
            <Search
              className="pointer-events-none absolute left-3 size-4 text-on-surface-variant"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by ID, service, or file path..."
              className="input-field w-full pl-9"
            />
          </label>

          <div className="flex flex-col gap-2.5">
            <SegmentedTabs
              ariaLabel="Queue severity filter"
              value={filter}
              onChange={setFilter}
              className="self-start"
              options={[
                {
                  value: 'all',
                  label: `All (${allIssues.length})`,
                  measureKey: String(allIssues.length)
                },
                {
                  value: 'critical',
                  label: `Fatal (${criticalCount})`,
                  measureKey: String(criticalCount)
                },
                {
                  value: 'unhandled',
                  label: `Unhandled (${unhandledCount})`,
                  measureKey: String(unhandledCount)
                }
              ]}
            />

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center">
                <span className="sr-only">Time window</span>
                <SelectField
                  size="sm"
                  aria-label="Time window"
                  value={statsPeriod}
                  onChange={(e) => setStatsPeriod(e.target.value as SentryStatsPeriod)}
                >
                  {PERIODS.map((p) => (
                    <option key={p.value} value={p.value}>
                      Last {p.label}
                    </option>
                  ))}
                </SelectField>
              </label>
              <label className="flex items-center">
                <span className="sr-only">Sort incidents</span>
                <SelectField
                  size="sm"
                  aria-label="Sort incidents"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SentrySort)}
                >
                  {SORTS.map((s) => (
                    <option key={s.value} value={s.value}>
                      Sort: {s.label}
                    </option>
                  ))}
                </SelectField>
              </label>
            </div>
          </div>
        </div>

        {/* Status / Alert Banners */}
        {busy && (
          <div
            role="status"
            className="rounded-[8px] border border-info/30 bg-info-container px-4 py-2.5 text-body-sm text-on-info-container"
          >
            An investigation is already running in Chat. Wait for it to finish or stop it before
            starting another.
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-[8px] border border-error/30 bg-error-container px-4 py-3 text-body-sm text-on-error-container"
          >
            <span className="flex items-center gap-2">
              <TriangleAlert className="size-4 shrink-0" aria-hidden />
              {loadError}
            </span>
            <button type="button" onClick={refresh} className="btn-secondary px-3 py-1 text-xs">
              Retry
            </button>
          </div>
        )}

        {loading && !data && !loadError && (
          <div className="flex flex-col gap-3" aria-label="Loading incidents">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-[8px] border border-outline-variant bg-surface-lowest p-4"
              />
            ))}
          </div>
        )}

        {data?.status === 'error' && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-error/30 bg-error-container px-4 py-3 text-body-sm text-on-error-container"
          >
            <span className="flex items-center gap-2">
              <TriangleAlert className="size-4 shrink-0" aria-hidden />
              {data.message}
            </span>
            <button type="button" onClick={refresh} className="btn-secondary px-3 py-1 text-xs">
              Retry
            </button>
          </div>
        )}

        {(data?.status === 'not_connected' || data?.status === 'not_configured') && (
          <EmptyState
            icon={<Siren className="size-5 text-warning" aria-hidden />}
            title="Connect Sentry to load live incidents"
            text={data.message}
            action={
              <button type="button" onClick={onOpenSettings} className="btn-primary">
                <SettingsIcon className="size-4" aria-hidden />
                <span>Open Settings</span>
              </button>
            }
          />
        )}

        {data?.status === 'ok' && allIssues.length === 0 && (
          <EmptyState
            icon={<Check className="size-5 text-success" aria-hidden />}
            title="No unresolved incidents in this window."
            text="Try expanding the time window above or refreshing the queue."
          />
        )}

        {data?.status === 'ok' && allIssues.length > 0 && filteredIssues.length === 0 && (
          <EmptyState
            icon={<Search className="size-5 text-on-surface-variant" aria-hidden />}
            title="No matching incidents"
            text={`Clear the search filter or switch tabs to see all ${allIssues.length} incidents.`}
          />
        )}

        {data?.status === 'ok' && filteredIssues.length > 0 && (
          <ul className="flex flex-col gap-3" aria-label="Incident queue">
            {filteredIssues.map((issue) => (
              <IncidentCard
                key={issue.id}
                issue={issue}
                selected={selectedIssue?.id === issue.id}
                disabled={busy || disabled}
                onSelect={() => setSelectedId(issue.id)}
                onInvestigate={() =>
                  onInvestigate(buildInvestigatePrompt(issue, data.org, data.project))
                }
              />
            ))}
          </ul>
        )}

        {/* Queue Footer Count */}
        {data?.status === 'ok' && allIssues.length > 0 && (
          <div className="mt-auto flex items-center justify-between border-t border-outline-variant pt-3 text-body-sm text-on-surface-variant tabular-nums">
            <span>
              Showing {filteredIssues.length} of {allIssues.length}{' '}
              {allIssues.length === 1 ? 'incident' : 'incidents'}
            </span>
            <span className="text-mono-sm">{statsPeriod}</span>
          </div>
        )}
      </section>

      <ResizeHandle
        ariaLabel="Resize incident queue"
        value={queuePane.width}
        min={queuePane.minWidth}
        max={queuePane.maxWidth}
        side="right"
        onResize={queuePane.resize}
        onReset={queuePane.reset}
        className="hidden lg:block"
      />

      {/* Right Column: Incident & Triage Inspector */}
      <section
        aria-label="Incident inspector"
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-6 bg-surface-lowest p-6 lg:overflow-y-auto"
      >
        {selectedIssue && data?.status === 'ok' ? (
          <div className="flex flex-col gap-6">
            {/* Inspector Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant pb-5">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-mono-sm text-on-surface-variant tabular-nums">
                    Issue {selectedIssue.shortId ?? `#${selectedIssue.id}`}
                  </span>
                  {selectedIssue.project && (
                    <Badge tone="neutral" className="font-mono">
                      {selectedIssue.project}
                    </Badge>
                  )}
                  {selectedIssue.status && (
                    <Badge tone="info" className="capitalize">
                      {selectedIssue.status}
                    </Badge>
                  )}
                </div>
                <h2 className="text-headline-md text-on-surface">{selectedIssue.title}</h2>
                {selectedIssue.culprit && (
                  <p className="text-body-md text-on-surface-variant">
                    Suspect entry point:{' '}
                    <span className="text-mono-sm text-on-surface">{selectedIssue.culprit}</span>
                  </p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {isSafeHttpsUrl(selectedIssue.permalink) && (
                  <a
                    href={selectedIssue.permalink}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary px-3 py-2"
                  >
                    <span>Open in Sentry</span>
                    <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                )}
              </div>
            </div>

            {/* 3 Summary Metric Cards */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <article className="flex flex-col gap-1 rounded-[10px] border border-outline-variant bg-surface-low/80 p-3.5">
                <span className="text-label-sm text-on-surface-variant">Total events</span>
                <span className="text-title-md text-info tabular-nums">
                  {selectedIssue.count !== null ? exactCount.format(selectedIssue.count) : '—'}
                </span>
              </article>

              <article className="flex flex-col gap-1 rounded-[10px] border border-outline-variant bg-surface-low/80 p-3.5">
                <span className="text-label-sm text-on-surface-variant">Affected users</span>
                <span className="text-title-md text-purple tabular-nums">
                  {selectedIssue.userCount !== null
                    ? exactCount.format(selectedIssue.userCount)
                    : '—'}
                </span>
              </article>

              <article className="flex flex-col gap-1 rounded-[10px] border border-outline-variant bg-surface-low/80 p-3.5">
                <span className="text-label-sm text-on-surface-variant">Classification</span>
                <span className="truncate text-title-md text-on-surface">
                  {selectedIssue.errorType ?? 'Exception'}
                  {selectedIssue.unhandled ? ' · Unhandled' : ''}
                </span>
              </article>
            </div>

            {/* Inspector Tabs */}
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedTabs
                  ariaLabel="Incident inspection views"
                  value={inspectorTab}
                  onChange={setInspectorTab}
                  options={[
                    {
                      value: 'details',
                      label: (
                        <>
                          <Code2 className="size-3.5" aria-hidden />
                          <span>Signal &amp; metadata</span>
                        </>
                      )
                    },
                    {
                      value: 'prompt',
                      label: (
                        <>
                          <Terminal className="size-3.5" aria-hidden />
                          <span>Triage plan</span>
                        </>
                      )
                    },
                    {
                      value: 'history',
                      label: (
                        <>
                          <History className="size-3.5" aria-hidden />
                          <span>Related runs ({relatedInvestigations.length})</span>
                        </>
                      ),
                      measureKey: String(relatedInvestigations.length)
                    }
                  ]}
                />

                <span className="text-mono-sm text-on-surface-variant tabular-nums">
                  ID {selectedIssue.id}
                </span>
              </div>

              {inspectorTab === 'details' && (
                <div className="overflow-hidden rounded-[8px] border border-outline-variant bg-surface-low">
                  <div className="flex items-center justify-between border-b border-outline-variant bg-surface-container px-4 py-2">
                    <span className="truncate text-mono-sm text-on-surface">
                      {selectedIssue.culprit ?? 'No culprit frame reported'}
                    </span>
                    <span className="shrink-0 text-label-sm text-on-surface-variant">
                      Sentry metadata
                    </span>
                  </div>
                  <dl className="divide-y divide-outline-variant text-body-sm">
                    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-on-surface-variant">First seen</dt>
                      <dd className="text-mono-sm text-on-surface tabular-nums">
                        {formatTimestamp(selectedIssue.firstSeen)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-on-surface-variant">Last seen</dt>
                      <dd className="text-mono-sm text-on-surface tabular-nums">
                        {formatTimestamp(selectedIssue.lastSeen)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-on-surface-variant">Assignee</dt>
                      <dd className="text-mono-sm text-on-surface">
                        {selectedIssue.assignedTo ?? 'Unassigned'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-on-surface-variant">Severity &amp; handling</dt>
                      <dd className="text-mono-sm text-on-surface">
                        {(selectedIssue.level ?? 'error').toUpperCase()} ·{' '}
                        {selectedIssue.unhandled ? 'Unhandled exception' : 'Handled'}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}

              {inspectorTab === 'prompt' && (
                <CodeBlock
                  code={selectedPrompt}
                  filename="triage-prompt.txt"
                  language="text"
                  wrap
                />
              )}

              {inspectorTab === 'history' && (
                <div className="overflow-hidden rounded-[8px] border border-outline-variant bg-surface-low">
                  {relatedInvestigations.length === 0 ? (
                    <div className="p-5 text-body-sm text-on-surface-variant">
                      No saved local investigations match{' '}
                      <span className="text-mono-sm text-on-surface">
                        {selectedIssue.shortId ?? `#${selectedIssue.id}`}
                      </span>{' '}
                      yet.
                    </div>
                  ) : (
                    <ul className="divide-y divide-outline-variant">
                      {relatedInvestigations.map((inv) => (
                        <li
                          key={inv.id}
                          className="flex items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-body-sm font-medium text-on-surface">
                              {inv.title}
                            </p>
                            <p className="mt-0.5 text-mono-sm text-on-surface-variant tabular-nums">
                              {inv.messageCount} messages · {formatTimestamp(inv.updatedAt)}
                            </p>
                          </div>
                          {onSelectInvestigation && (
                            <button
                              type="button"
                              onClick={() => onSelectInvestigation(inv.id)}
                              className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
                            >
                              Open run
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Recommended Triage Action Card */}
            <article className="aui-card flex flex-col gap-3 p-4">
              <header className="flex items-center justify-between gap-2">
                <h3 className="text-title-md text-on-surface">Start local triage run</h3>
                <span className="text-label-sm text-on-surface-variant">
                  Redaction active · Approval-gated writes
                </span>
              </header>
              <p className="text-body-md text-on-surface-variant">
                StackOwl will fetch the latest Sentry stack trace, correlate suspect frames with
                recent GitHub commits, summarize the root cause, and wait for your explicit approval
                before posting comments or updating issues.
              </p>
              {playbooks.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-outline-variant bg-surface-low px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 text-label-sm font-medium text-on-surface">
                    <BookOpen className="size-3.5 text-purple" aria-hidden />
                    <span>Playbook</span>
                  </span>
                  <SelectField
                    size="sm"
                    aria-label="Triage playbook"
                    value={activePlaybook ? activePlaybook.id : 'default'}
                    onChange={(e) => setSelectedPlaybookId(e.target.value)}
                  >
                    <option value="default">Standard incident triage</option>
                    {playbooks.map((pb) => (
                      <option key={pb.id} value={pb.id}>
                        {pb.name} ({pb.tag})
                      </option>
                    ))}
                  </SelectField>
                </div>
              )}
              <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-outline-variant pt-3">
                <button type="button" onClick={handleCopyPrompt} className="btn-secondary">
                  {copiedPrompt ? (
                    <>
                      <Check className="size-3.5 text-success" aria-hidden />
                      <span>Copied prompt</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" aria-hidden />
                      <span>Copy prompt</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={busy || disabled}
                  onClick={() => onInvestigate(selectedPrompt)}
                  className="btn-primary group"
                >
                  <span>Run triage investigation</span>
                  <ArrowRight
                    className="size-3.5 transition-transform duration-150 ease-out group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </button>
              </footer>
            </article>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <Siren className="size-6 text-on-surface-variant" aria-hidden />
            <p className="text-title-md text-on-surface">No incident selected</p>
            <p className="max-w-sm text-body-sm text-on-surface-variant">
              Select an incident from the triage queue to inspect metadata, recent runs, and launch
              an investigation.
            </p>
          </div>
        )}
      </section>
    </div>
  )
}

function IncidentCard({
  issue,
  selected,
  disabled,
  onSelect,
  onInvestigate
}: {
  issue: IncidentSummary
  selected: boolean
  disabled: boolean
  onSelect: () => void
  onInvestigate: () => void
}): React.JSX.Element {
  const age = formatRelativeAge(issue.lastSeen)
  const level = issue.level ?? 'error'
  const shortLabel = issue.shortId ?? `#${issue.id}`
  const tone = levelBadgeTone(level)

  return (
    <li
      onClick={onSelect}
      className={`interactive-card flex cursor-pointer flex-col gap-2 rounded-[10px] border p-4 ${
        selected
          ? 'border-primary/45 bg-info-container/25 ring-1 ring-primary/15'
          : 'border-outline-variant bg-surface-lowest hover:border-outline hover:bg-surface-container/40'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-mono-sm font-medium text-on-surface-variant tabular-nums">
            {shortLabel}
          </span>
          <Badge tone={tone} dot className="uppercase">
            {level}
          </Badge>
          {issue.unhandled && <Badge tone="danger">Unhandled</Badge>}
        </div>
        {age && (
          <span
            className="inline-flex shrink-0 items-center gap-1 text-body-sm text-on-surface-variant tabular-nums"
            title={issue.lastSeen ?? undefined}
          >
            <Clock className="size-3.5" aria-hidden />
            {age}
          </span>
        )}
      </div>

      <h2 className="text-title-md text-on-surface">{issue.title}</h2>

      {issue.culprit && (
        <p className="truncate text-mono-sm text-on-surface-variant" title={issue.culprit}>
          {issue.culprit}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-3 text-body-sm text-on-surface-variant tabular-nums">
          {issue.count !== null && (
            <span className="inline-flex items-center gap-1" title={`${issue.count} events`}>
              <Layers className="size-3.5" aria-hidden />
              {compactCount.format(issue.count)} events
            </span>
          )}
          {issue.userCount !== null && (
            <span
              className="inline-flex items-center gap-1"
              title={`${issue.userCount} users affected`}
            >
              <Users className="size-3.5" aria-hidden />
              {compactCount.format(issue.userCount)} users
            </span>
          )}
          {issue.assignedTo && <span>Assigned: {issue.assignedTo}</span>}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation()
            onInvestigate()
          }}
          aria-label={`Investigate ${shortLabel}`}
          className="btn-primary group px-3 py-1.5"
        >
          <span>Investigate</span>
          <ArrowRight
            className="size-3.5 transition-transform duration-150 ease-out group-hover:translate-x-0.5"
            aria-hidden
          />
        </button>
      </div>
    </li>
  )
}
