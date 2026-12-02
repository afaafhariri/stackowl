import {
  ArrowRight,
  Clock,
  ExternalLink,
  Layers,
  RefreshCw,
  Settings as SettingsIcon,
  Siren,
  TriangleAlert,
  Users
} from 'lucide-react'
import type {
  AgentApi,
  IncidentSummary,
  SentrySort,
  SentryStatsPeriod
} from '../../../shared/ipc-contract'
import { buildInvestigatePrompt, formatRelativeAge, useIncidents } from '../state/useIncidents'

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

const compactCount = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

function levelBadgeClass(level: string | null): string {
  switch ((level ?? '').toLowerCase()) {
    case 'fatal':
      return 'border-danger/40 bg-danger/15 text-danger'
    case 'error':
      return 'border-warn/40 bg-warn/15 text-warn'
    case 'warning':
      return 'border-warn/30 bg-warn/10 text-warn'
    default:
      return 'border-line bg-card text-muted'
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

export function Incidents({
  agent,
  busy,
  disabled,
  onInvestigate,
  onOpenSettings
}: {
  agent: AgentApi
  busy: boolean
  disabled: boolean
  onInvestigate: (prompt: string) => void
  onOpenSettings: () => void
}): React.JSX.Element {
  const { data, loading, loadError, statsPeriod, sort, setStatsPeriod, setSort, refresh } =
    useIncidents(agent)

  const subtitle =
    data?.status === 'ok'
      ? data.project
        ? `${data.org} / ${data.project}`
        : data.org
      : 'Active Sentry issues ready for one-click triage'

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 px-6 py-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight">Incidents</h1>
              {data?.status === 'ok' && data.demo && (
                <span className="badge border-accent/40 bg-accent-soft text-accent">
                  Offline demo
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-muted">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <span className="sr-only">Time window</span>
              <select
                aria-label="Time window"
                value={statsPeriod}
                onChange={(e) => setStatsPeriod(e.target.value as SentryStatsPeriod)}
                className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
              >
                {PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    Last {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <span className="sr-only">Sort incidents</span>
              <select
                aria-label="Sort incidents"
                value={sort}
                onChange={(e) => setSort(e.target.value as SentrySort)}
                className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
              >
                {SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    Sort: {s.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              aria-label="Refresh incidents"
              className="btn-secondary flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden />
              Refresh
            </button>
          </div>
        </header>

        {busy && (
          <div
            role="status"
            className="rounded-xl border border-accent/30 bg-accent-soft px-4 py-2.5 text-xs text-ink"
          >
            An investigation is already running in Chat. Wait for it to finish or stop it before
            starting another.
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          >
            <span className="flex items-center gap-2">
              <TriangleAlert className="size-4 shrink-0" aria-hidden />
              {loadError}
            </span>
            <button type="button" onClick={refresh} className="btn-secondary text-xs text-ink">
              Retry
            </button>
          </div>
        )}

        {loading && !data && !loadError && (
          <div className="space-y-3" aria-label="Loading incidents">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-xl border border-line bg-panel p-4"
              />
            ))}
          </div>
        )}

        {data?.status === 'error' && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
          >
            <span className="flex items-center gap-2">
              <TriangleAlert className="size-4 shrink-0" aria-hidden />
              {data.message}
            </span>
            <button type="button" onClick={refresh} className="btn-secondary text-xs text-ink">
              Retry
            </button>
          </div>
        )}

        {(data?.status === 'not_connected' || data?.status === 'not_configured') && (
          <section className="rounded-xl border border-line bg-panel p-6 text-center">
            <div className="mx-auto flex size-10 items-center justify-center rounded-xl bg-card text-muted">
              <Siren className="size-5" aria-hidden />
            </div>
            <h2 className="mt-3 text-base font-medium">Connect Sentry to load live incidents</h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">{data.message}</p>
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-primary mt-4 inline-flex items-center gap-1.5"
            >
              <SettingsIcon className="size-4" aria-hidden />
              Open Settings
            </button>
          </section>
        )}

        {data?.status === 'ok' && data.issues.length === 0 && (
          <section className="rounded-xl border border-line bg-panel p-6 text-center">
            <p className="text-sm font-medium">No unresolved incidents in this window.</p>
            <p className="mt-1 text-xs text-muted">
              Try expanding the time window above or refreshing the queue.
            </p>
          </section>
        )}

        {data?.status === 'ok' && data.issues.length > 0 && (
          <ul className="space-y-3" aria-label="Incident queue">
            {data.issues.map((issue) => (
              <IncidentRow
                key={issue.id}
                issue={issue}
                disabled={busy || disabled}
                onInvestigate={() =>
                  onInvestigate(buildInvestigatePrompt(issue, data.org, data.project))
                }
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function IncidentRow({
  issue,
  disabled,
  onInvestigate
}: {
  issue: IncidentSummary
  disabled: boolean
  onInvestigate: () => void
}): React.JSX.Element {
  const age = formatRelativeAge(issue.lastSeen)
  const level = issue.level ?? 'error'
  const shortLabel = issue.shortId ?? `#${issue.id}`

  return (
    <li className="rounded-xl border border-line bg-panel p-4 transition-colors hover:border-line/80">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge font-medium uppercase ${levelBadgeClass(level)}`}>{level}</span>
            <span className="font-mono text-xs text-ink">{shortLabel}</span>
            {issue.project && (
              <span className="badge border-line bg-card font-mono text-muted">
                {issue.project}
              </span>
            )}
            {issue.unhandled && (
              <span className="badge border-danger/30 bg-danger/10 text-danger">Unhandled</span>
            )}
          </div>
          <h2 className="text-sm font-medium text-ink">{issue.title}</h2>
          {issue.culprit && (
            <p className="truncate font-mono text-xs text-muted" title={issue.culprit}>
              {issue.culprit}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-muted">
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
            {age && (
              <span className="inline-flex items-center gap-1" title={issue.lastSeen ?? undefined}>
                <Clock className="size-3.5" aria-hidden />
                {age}
              </span>
            )}
            {issue.assignedTo && <span>Assigned: {issue.assignedTo}</span>}
            {isSafeHttpsUrl(issue.permalink) && (
              <a
                href={issue.permalink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-muted transition-colors hover:text-ink"
              >
                Sentry
                <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
          </div>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onInvestigate}
          aria-label={`Investigate ${shortLabel}`}
          className="btn-primary flex shrink-0 items-center gap-1.5"
        >
          Investigate
          <ArrowRight className="size-3.5" aria-hidden />
        </button>
      </div>
    </li>
  )
}
