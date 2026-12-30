import { Bell, BellOff, Moon, RefreshCw } from 'lucide-react'
import { useId, useState } from 'react'
import type { WatchdogConfig } from '../../../shared/ipc-contract'
import type { SettingsState } from '../state/useSettings'
import type { WatchdogState } from '../state/useWatchdog'
import { SelectField } from './Controls'
import { Badge, type BadgeTone } from './ui/badge'
import { Switch } from './ui/switch'

const INTERVAL_OPTIONS = [1, 2, 5, 10, 15, 30, 60]
const HOURS = Array.from({ length: 24 }, (_, h) => h)

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

function statusBadge(watchdog?: WatchdogState): { label: string; tone: BadgeTone; live?: boolean } {
  const state = watchdog?.status.state ?? 'disabled'
  switch (state) {
    case 'polling':
      return { label: 'Checking Sentry…', tone: 'info', live: true }
    case 'idle':
      return { label: 'Watching', tone: 'success', live: true }
    case 'quiet':
      return { label: 'Quiet hours', tone: 'purple' }
    case 'error':
      return { label: 'Check failed', tone: 'danger' }
    default:
      return { label: 'Paused', tone: 'neutral' }
  }
}

export function WatchdogSection({
  state,
  config,
  watchdog
}: {
  state: SettingsState
  config: WatchdogConfig
  watchdog?: WatchdogState
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [thresholdInput, setThresholdInput] = useState(String(config.spikeThreshold))
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)

  const intervalId = useId()
  const thresholdId = useId()
  const quietStartId = useId()
  const quietEndId = useId()

  const saveConfig = async (next: WatchdogConfig, okText: string): Promise<void> => {
    setBusy(true)
    const error = await state.setWatchdogConfig(next)
    setBusy(false)
    setMessage(error ? { error: true, text: error } : { error: false, text: okText })
  }

  const badge = statusBadge(watchdog)
  const lastChecked = watchdog?.status.lastCheckedAt
    ? new Date(watchdog.status.lastCheckedAt).toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    : null

  return (
    <div className="aui-card flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {config.enabled ? (
            <Bell className="size-4 text-info" aria-hidden />
          ) : (
            <BellOff className="size-4 text-on-surface-variant" aria-hidden />
          )}
          <div className="flex flex-col">
            <span className="text-title-md text-on-surface">Background Sentry polling</span>
            <span className="text-body-sm text-on-surface-variant">
              Read-only queue checks that badge Triage queue and trigger native desktop alerts.
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Badge tone={badge.tone} live={badge.live}>
            {badge.label}
          </Badge>
          <Switch
            aria-label="Enable background Sentry watchdog"
            checked={config.enabled}
            disabled={busy}
            onChange={(e) => {
              const enabled = e.target.checked
              void saveConfig(
                { ...config, enabled },
                enabled ? 'Watchdog enabled.' : 'Watchdog paused.'
              )
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 border-t border-outline-variant pt-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={intervalId} className="text-label-lg text-on-surface">
            Polling interval
          </label>
          <SelectField
            id={intervalId}
            wrapperClassName="w-full"
            value={String(config.intervalMinutes)}
            disabled={busy}
            onChange={(e) => {
              const intervalMinutes = Number(e.target.value)
              void saveConfig({ ...config, intervalMinutes }, `Polling every ${intervalMinutes}m.`)
            }}
          >
            {INTERVAL_OPTIONS.map((mins) => (
              <option key={mins} value={String(mins)}>
                Every {mins} {mins === 1 ? 'minute' : 'minutes'}
              </option>
            ))}
          </SelectField>
        </div>

        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const parsed = Number.parseInt(thresholdInput, 10)
            if (!Number.isInteger(parsed)) {
              setMessage({ error: true, text: 'Enter a whole number for the spike threshold.' })
              return
            }
            void saveConfig(
              { ...config, spikeThreshold: parsed },
              `Spike threshold set to ${parsed.toLocaleString('en')} events.`
            )
          }}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <label htmlFor={thresholdId} className="text-label-lg text-on-surface">
              Spike threshold (events)
            </label>
            <input
              id={thresholdId}
              type="number"
              min={10}
              max={1000000}
              value={thresholdInput}
              disabled={busy}
              onChange={(e) => setThresholdInput(e.target.value)}
              className="input-field font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={busy || Number.parseInt(thresholdInput, 10) === config.spikeThreshold}
            className="btn-secondary"
          >
            Save
          </button>
        </form>
      </div>

      {/* Alert Conditions */}
      <div className="flex flex-col divide-y divide-outline-variant rounded-[10px] border border-outline-variant bg-surface">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="text-label-lg text-on-surface">Notify on new fatal incidents</div>
            <div className="text-body-sm text-on-surface-variant">
              Send a desktop alert when a new unresolved fatal error lands.
            </div>
          </div>
          <Switch
            aria-label="Notify on new fatal incidents"
            checked={config.notifyOnFatal}
            disabled={busy}
            onChange={(e) =>
              void saveConfig(
                { ...config, notifyOnFatal: e.target.checked },
                'Fatal alert rule updated.'
              )
            }
          />
        </div>

        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="text-label-lg text-on-surface">Notify on event spikes</div>
            <div className="text-body-sm text-on-surface-variant">
              Alert when an issue crosses {config.spikeThreshold.toLocaleString('en')} events.
            </div>
          </div>
          <Switch
            aria-label="Notify on event spikes"
            checked={config.notifyOnSpike}
            disabled={busy}
            onChange={(e) =>
              void saveConfig(
                { ...config, notifyOnSpike: e.target.checked },
                'Spike alert rule updated.'
              )
            }
          />
        </div>

        <div className="flex flex-col gap-3 px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Moon className="size-3.5 text-purple" aria-hidden />
              <div>
                <div className="text-label-lg text-on-surface">Quiet hours</div>
                <div className="text-body-sm text-on-surface-variant">
                  Suppress desktop notifications overnight while still recording queue badges.
                </div>
              </div>
            </div>
            <Switch
              aria-label="Enable quiet hours"
              checked={config.quietHoursEnabled}
              disabled={busy}
              onChange={(e) => {
                const quietHoursEnabled = e.target.checked
                void saveConfig(
                  { ...config, quietHoursEnabled },
                  quietHoursEnabled ? 'Quiet hours enabled.' : 'Quiet hours disabled.'
                )
              }}
            />
          </div>
          {config.quietHoursEnabled && (
            <div className="flex flex-wrap items-center gap-3 pl-5">
              <div className="flex items-center gap-2">
                <label htmlFor={quietStartId} className="text-label-sm text-on-surface-variant">
                  From
                </label>
                <SelectField
                  id={quietStartId}
                  value={String(config.quietHoursStart)}
                  disabled={busy}
                  onChange={(e) =>
                    void saveConfig(
                      { ...config, quietHoursStart: Number(e.target.value) },
                      'Quiet hours updated.'
                    )
                  }
                >
                  {HOURS.map((h) => (
                    <option key={h} value={String(h)}>
                      {formatHour(h)}
                    </option>
                  ))}
                </SelectField>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor={quietEndId} className="text-label-sm text-on-surface-variant">
                  To
                </label>
                <SelectField
                  id={quietEndId}
                  value={String(config.quietHoursEnd)}
                  disabled={busy}
                  onChange={(e) =>
                    void saveConfig(
                      { ...config, quietHoursEnd: Number(e.target.value) },
                      'Quiet hours updated.'
                    )
                  }
                >
                  {HOURS.map((h) => (
                    <option key={h} value={String(h)}>
                      {formatHour(h)}
                    </option>
                  ))}
                </SelectField>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="text-label-lg text-on-surface">Keep running in menu bar / tray</div>
            <div className="text-body-sm text-on-surface-variant">
              Closing the window hides StackOwl to the menu bar so the watchdog stays active.
            </div>
          </div>
          <Switch
            aria-label="Keep running in menu bar or tray"
            checked={config.keepInTray}
            disabled={busy}
            onChange={(e) => {
              const keepInTray = e.target.checked
              void saveConfig(
                { ...config, keepInTray },
                keepInTray ? 'Tray mode enabled.' : 'Tray mode disabled.'
              )
            }}
          />
        </div>
      </div>

      {/* Manual Check & Live Status Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm text-on-surface-variant">
        <div className="flex flex-col gap-0.5">
          <span>{lastChecked ? `Last checked at ${lastChecked}` : 'Not checked yet'}</span>
          {watchdog?.status.lastError && (
            <span className="text-label-sm text-error">{watchdog.status.lastError}</span>
          )}
        </div>
        {watchdog && (
          <button
            type="button"
            disabled={busy || watchdog.checking}
            onClick={() => void watchdog.checkNow()}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            <RefreshCw
              className={`size-3.5 ${watchdog.checking ? 'animate-spin' : ''}`}
              aria-hidden
            />
            <span>Check now</span>
          </button>
        )}
      </div>

      {message && (
        <p
          role={message.error ? 'alert' : 'status'}
          className={`text-label-sm ${message.error ? 'text-error' : 'text-success'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}
