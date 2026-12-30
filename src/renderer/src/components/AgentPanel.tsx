import { Activity, ArrowUpRight, Copy, FileDown } from 'lucide-react'
import { useState } from 'react'
import type {
  ActivityEntry,
  ActivityTone,
  PostmortemExportMode,
  UsageToday
} from '../../../shared/ipc-contract'
import { agentStatus, type AgentReadiness, type AgentStatus } from '../state/activity'
import type { Transcript } from '../state/transcript'
import { groupByDay } from '../state/useActivity'

export interface ExportFeedback {
  ok: boolean
  message: string
}

type Tone = ActivityTone

const TONE_DOT: Record<Tone, string> = {
  neutral: 'bg-on-surface-variant',
  accent: 'bg-info',
  ok: 'bg-success',
  warn: 'bg-warning',
  danger: 'bg-error'
}

function describe(status: AgentStatus): {
  tone: Tone
  text: string
  tool?: string
  pulse?: boolean
  openSettings?: boolean
} {
  switch (status.kind) {
    case 'idle':
      return { tone: 'neutral', text: 'Ready' }
    case 'unavailable':
      return { tone: 'danger', text: 'Unavailable' }
    case 'needs_key':
      return { tone: 'warn', text: `Needs ${status.provider} API key`, openSettings: true }
    case 'limit_reached':
      return { tone: 'warn', text: 'Daily token limit reached', openSettings: true }
    case 'thinking':
      return { tone: 'accent', text: 'Thinking', pulse: true }
    case 'replying':
      return { tone: 'accent', text: 'Replying', pulse: true }
    case 'tool':
      return { tone: 'accent', text: 'Running', tool: status.name, pulse: true }
    case 'awaiting':
      return { tone: 'warn', text: 'Waiting for your approval', tool: status.name, pulse: true }
  }
}

/** Right-hand panel: what the agent is doing now, today's tokens, postmortem export, and the saved activity log. */
export function AgentPanel({
  transcript,
  readiness,
  model,
  usage,
  activity,
  canExport = false,
  onExportPostmortem,
  onOpenLogs,
  onOpenSettings,
  version = null,
  width = 288
}: {
  transcript: Transcript
  readiness?: AgentReadiness
  model: string | null
  usage: UsageToday | null
  activity: ActivityEntry[]
  canExport?: boolean
  onExportPostmortem?: (mode: PostmortemExportMode) => Promise<ExportFeedback>
  onOpenLogs?: () => void
  onOpenSettings?: () => void
  version?: string | null
  width?: number
}): React.JSX.Element {
  const status = describe(agentStatus(transcript, readiness))
  const days = groupByDay(activity)
  const [exporting, setExporting] = useState(false)
  const [feedback, setFeedback] = useState<ExportFeedback | null>(null)

  const handleExport = async (mode: PostmortemExportMode): Promise<void> => {
    if (!onExportPostmortem || !canExport || exporting) return
    setExporting(true)
    setFeedback(null)
    try {
      const outcome = await onExportPostmortem(mode)
      setFeedback(outcome)
    } finally {
      setExporting(false)
    }
  }

  return (
    <aside
      style={{ width: `${width}px` }}
      className="hidden shrink-0 flex-col bg-surface-low lg:flex"
      aria-label="Agent"
    >
      <div className="border-b border-outline-variant px-4 py-4">
        <div className="text-label-sm tracking-wide text-on-surface-variant uppercase">Agent</div>
        <div
          className="mt-2 rounded-[8px] border border-outline-variant bg-surface-lowest p-3 transition-colors duration-200 ease-out"
          role="status"
          aria-label="Agent status"
        >
          <div className="flex items-center gap-2 text-label-lg text-on-surface">
            <span
              className={`size-2 shrink-0 rounded-full ${TONE_DOT[status.tone]} ${status.pulse ? 'animate-pulse' : ''}`}
            />
            <span>{status.text}</span>
          </div>
          {status.tool && (
            <div className="mt-1 truncate pl-4 text-mono-sm text-on-surface-variant">
              {status.tool}
            </div>
          )}
        </div>
        {status.openSettings && onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-2 inline-flex items-center gap-1 text-label-sm text-warning hover:underline"
          >
            <span>Configure in Settings</span>
            <ArrowUpRight className="size-3" aria-hidden />
          </button>
        )}
        {model && (
          <div className="mt-2.5 truncate text-mono-sm text-on-surface-variant" title={model}>
            {model}
          </div>
        )}
        {usage && <UsageMeter usage={usage} />}
        {onExportPostmortem && (
          <div className="mt-3 border-t border-outline-variant pt-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!canExport || exporting}
                onClick={() => void handleExport('save')}
                title={
                  canExport
                    ? 'Save a Markdown postmortem with the audit timeline'
                    : 'Run or open an investigation first'
                }
                className="btn-secondary flex-1 px-2.5 py-1.5 text-xs"
              >
                <FileDown className="size-3.5 shrink-0" aria-hidden />
                <span>{exporting ? 'Exporting…' : 'Export Postmortem'}</span>
              </button>
              <button
                type="button"
                aria-label="Copy postmortem markdown"
                title="Copy Markdown postmortem to clipboard"
                disabled={!canExport || exporting}
                onClick={() => void handleExport('markdown')}
                className="btn-icon p-1.5"
              >
                <Copy className="size-3.5" aria-hidden />
              </button>
            </div>
            {feedback && (
              <p
                role="status"
                className={`mt-1.5 truncate text-label-sm ${feedback.ok ? 'text-success' : 'text-error'}`}
                title={feedback.message}
              >
                {feedback.message}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-1">
        <div className="flex items-center gap-1.5 text-label-sm tracking-wide text-on-surface-variant uppercase">
          <Activity className="size-3.5" aria-hidden />
          <span>Activity</span>
        </div>
        {onOpenLogs && (
          <button
            type="button"
            onClick={onOpenLogs}
            className="inline-flex items-center gap-0.5 text-label-sm text-on-surface-variant transition-colors hover:text-on-surface"
          >
            <span>Full log</span>
            <ArrowUpRight className="size-3" aria-hidden />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4" aria-label="Activity">
        {days.length === 0 && (
          <p className="pt-1 text-body-sm text-on-surface-variant">Nothing yet.</p>
        )}
        {days.map(({ day, entries }) => (
          <section key={day} aria-label={day}>
            <h3 className="sticky top-0 bg-surface-low pt-3 pb-1 text-label-sm text-on-surface-variant">
              {day}
            </h3>
            <ol className="divide-y divide-outline-variant/40">
              {entries.map((entry) => (
                <li key={entry.id} className="flex gap-2.5 py-2 text-body-sm">
                  <span
                    className={`mt-1.5 size-1.5 shrink-0 rounded-full ${TONE_DOT[entry.tone]}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-on-surface">{entry.label}</span>
                      <time
                        dateTime={entry.at}
                        className="shrink-0 text-label-sm text-on-surface-variant tabular-nums"
                      >
                        {new Date(entry.at).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </time>
                    </div>
                    {entry.detail && (
                      <div
                        className="truncate text-mono-sm text-on-surface-variant"
                        title={entry.detail}
                      >
                        {entry.detail}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      {version && (
        <div className="flex shrink-0 justify-end px-4 py-2">
          <span className="font-mono text-[10px] leading-none text-on-surface-variant/60 tabular-nums">
            v{version.replace(/^v/, '')}
          </span>
        </div>
      )}
    </aside>
  )
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/** Today's tokens against the daily limit, as text and a thin bar. */
function UsageMeter({ usage }: { usage: UsageToday }): React.JSX.Element {
  const { tokensToday, limit } = usage
  const share = limit ? Math.min(1, tokensToday / limit) : 0
  const tone = share >= 1 ? 'bg-error' : share >= 0.8 ? 'bg-warning' : 'bg-primary'
  return (
    <div className="mt-3" aria-label="Tokens used today">
      <div className="flex justify-between text-label-sm text-on-surface-variant">
        <span>Tokens today</span>
        <span className="font-mono tabular-nums">
          {compact.format(tokensToday)}
          {limit ? ` / ${compact.format(limit)}` : ' (no limit)'}
        </span>
      </div>
      {limit !== null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-high">
          <div
            className={`h-full rounded-full transition-[width,background-color] duration-300 ease-[cubic-bezier(0.2,0,0,1)] ${tone}`}
            style={{ width: `${share * 100}%` }}
          />
        </div>
      )}
    </div>
  )
}
