import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  AgentApi,
  IncidentList,
  IncidentSummary,
  SentrySort,
  SentryStatsPeriod
} from '../../../shared/ipc-contract'

export interface IncidentsState {
  data: IncidentList | null
  loading: boolean
  loadError: string | null
  statsPeriod: SentryStatsPeriod
  sort: SentrySort
  setStatsPeriod(period: SentryStatsPeriod): void
  setSort(sort: SentrySort): void
  refresh(): void
}

export function useIncidents(agent: AgentApi): IncidentsState {
  const [data, setData] = useState<IncidentList | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [statsPeriod, setStatsPeriod] = useState<SentryStatsPeriod>('24h')
  const [sort, setSort] = useState<SentrySort>('freq')
  const requestSeqRef = useRef(0)

  const fetchList = useCallback(
    (period: SentryStatsPeriod, order: SentrySort) => {
      const seq = ++requestSeqRef.current
      void agent.listIncidents({ statsPeriod: period, sort: order }).then((result) => {
        if (seq !== requestSeqRef.current) return
        if (result.ok) {
          setData(result.value)
          setLoadError(null)
        } else {
          setLoadError(result.error.message)
        }
        setLoading(false)
      })
    },
    [agent]
  )

  useEffect(() => {
    fetchList(statsPeriod, sort)
  }, [fetchList, statsPeriod, sort])

  const changeStatsPeriod = useCallback((period: SentryStatsPeriod) => {
    setLoading(true)
    setStatsPeriod(period)
  }, [])

  const changeSort = useCallback((nextSort: SentrySort) => {
    setLoading(true)
    setSort(nextSort)
  }, [])

  const refresh = useCallback(() => {
    setLoading(true)
    fetchList(statsPeriod, sort)
  }, [fetchList, statsPeriod, sort])

  return {
    data,
    loading,
    loadError,
    statsPeriod,
    sort,
    setStatsPeriod: changeStatsPeriod,
    setSort: changeSort,
    refresh
  }
}

/** Builds a structured triage prompt for a one-click "Investigate" action from the Incidents Queue. */
export function buildInvestigatePrompt(
  issue: IncidentSummary,
  org: string,
  project: string | null
): string {
  const label = issue.shortId ? `${issue.shortId} (ID ${issue.id})` : `ID ${issue.id}`
  const scope = issue.project ? `${org}/${issue.project}` : project ? `${org}/${project}` : org
  return `Investigate Sentry incident ${label} in ${scope}: "${issue.title}". Fetch the latest event details, correlate the stack trace with recent GitHub commits, summarize the root cause with confidence, and propose next steps.`
}

/** Formats an ISO timestamp into a short age label like "5m ago", "3h ago", or "2d ago". */
export function formatRelativeAge(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  const diffSec = Math.max(0, Math.floor((now - ms) / 1000))
  if (diffSec < 60) return 'just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDays = Math.floor(diffHr / 24)
  if (diffDays < 30) return `${diffDays}d ago`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
