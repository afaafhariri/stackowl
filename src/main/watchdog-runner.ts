/**
 * Background Sentry Watchdog scheduler. Runs read-only `listIncidents` polls on a timer,
 * respects quiet hours, deduplicates alerts, and notifies the host (Electron Notification,
 * dock badge, tray menu, and renderer status stream).
 *
 * Kept free of Electron imports so it can be tested deterministically with fake timers.
 */
import type { Clock, Logger } from '../core/ports'
import type { IncidentList } from '../core/service'
import {
  MAX_WATCHDOG_ALERTS,
  createWatchdogSnapshot,
  defaultWatchdogConfig,
  detectWatchdogAlerts,
  initialWatchdogStatus,
  isWithinQuietHours,
  type WatchdogAlert,
  type WatchdogConfig,
  type WatchdogStatus
} from '../core/watchdog'
import type { WatchdogController } from './handlers'

export interface WatchdogRunnerDeps {
  pollIncidents: () => Promise<IncidentList>
  clock: Clock
  logger: Logger
  onStatus?: (status: WatchdogStatus) => void
  onNotify?: (alerts: WatchdogAlert[]) => void
}

export class WatchdogRunner implements WatchdogController {
  private config: WatchdogConfig = defaultWatchdogConfig()
  private state: WatchdogStatus = initialWatchdogStatus(false)
  private readonly snapshot = createWatchdogSnapshot()
  private timer: ReturnType<typeof setInterval> | null = null
  private inFlight: Promise<WatchdogStatus> | null = null

  constructor(private readonly deps: WatchdogRunnerDeps) {}

  currentConfig(): WatchdogConfig {
    return { ...this.config }
  }

  status(): WatchdogStatus {
    return {
      ...this.state,
      alerts: this.state.alerts.map((a) => ({ ...a }))
    }
  }

  /** Applies updated configuration and starts, reschedules, or stops the background timer. */
  configure(next: WatchdogConfig): void {
    const wasEnabled = this.config.enabled
    const intervalChanged = this.config.intervalMinutes !== next.intervalMinutes
    this.config = { ...next }

    if (!next.enabled) {
      this.stopTimer()
      this.updateStatus({
        state: 'disabled',
        lastError: null
      })
      return
    }

    const quiet =
      next.quietHoursEnabled &&
      isWithinQuietHours(this.deps.clock.now(), next.quietHoursStart, next.quietHoursEnd)
    this.updateStatus({
      state: quiet ? 'quiet' : 'idle',
      lastError: null
    })

    if (!wasEnabled || intervalChanged || !this.timer) {
      this.startTimer(next.intervalMinutes)
      // Establish baseline quickly after enabling without blocking the caller.
      if (!wasEnabled) {
        void this.poll({ manual: false })
      }
    }
  }

  /** Runs an immediate read-only check (e.g., from Settings, Command Palette, or Tray). */
  checkNow(): Promise<WatchdogStatus> {
    return this.poll({ manual: true })
  }

  /** Marks either a single incident's alerts or all alerts as read. */
  markRead(issueId?: string): WatchdogStatus {
    let changed = false
    const nextAlerts = this.state.alerts.map((alert) => {
      if (!alert.read && (!issueId || alert.issueId === issueId)) {
        changed = true
        return { ...alert, read: true }
      }
      return alert
    })
    if (changed) {
      this.updateStatus({
        alerts: nextAlerts,
        unreadCount: nextAlerts.filter((a) => !a.read).length
      })
    }
    return this.status()
  }

  dispose(): void {
    this.stopTimer()
  }

  private startTimer(intervalMinutes: number): void {
    this.stopTimer()
    const ms = Math.max(1, intervalMinutes) * 60_000
    this.timer = setInterval(() => {
      void this.poll({ manual: false })
    }, ms)
    this.timer.unref?.()
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private poll(options: { manual: boolean }): Promise<WatchdogStatus> {
    if (this.inFlight) return this.inFlight
    const run = this.executePoll(options).finally(() => {
      this.inFlight = null
    })
    this.inFlight = run
    return run
  }

  private async executePoll(options: { manual: boolean }): Promise<WatchdogStatus> {
    const now = this.deps.clock.now()
    const nowIso = now.toISOString()
    const quiet =
      this.config.quietHoursEnabled &&
      isWithinQuietHours(now, this.config.quietHoursStart, this.config.quietHoursEnd)

    if (!options.manual && !this.config.enabled) {
      return this.status()
    }

    this.updateStatus({ state: 'polling', lastError: null })

    try {
      const result = await this.deps.pollIncidents()
      if (result.status !== 'ok') {
        const message =
          result.status === 'error'
            ? result.message
            : result.status === 'not_connected'
              ? 'Sentry is not connected.'
              : 'Sentry org is not configured.'
        this.updateStatus({
          state: 'error',
          lastCheckedAt: nowIso,
          lastError: message
        })
        return this.status()
      }

      const fresh = detectWatchdogAlerts(this.snapshot, result.issues, this.config, nowIso, {
        includeBaseline: options.manual && !this.snapshot.initialized
      })

      let nextAlerts = this.state.alerts
      if (fresh.length > 0) {
        nextAlerts = [...fresh, ...this.state.alerts].slice(0, MAX_WATCHDOG_ALERTS)
      }

      const nextState = !this.config.enabled ? 'disabled' : quiet ? 'quiet' : 'idle'
      this.updateStatus({
        state: nextState,
        lastCheckedAt: nowIso,
        alerts: nextAlerts,
        unreadCount: nextAlerts.filter((a) => !a.read).length,
        lastError: null
      })

      if (fresh.length > 0 && (!quiet || options.manual)) {
        this.deps.onNotify?.(fresh)
      }
      return this.status()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Watchdog poll failed.'
      this.deps.logger.warn('watchdog poll failed', { error: message })
      this.updateStatus({
        state: 'error',
        lastCheckedAt: nowIso,
        lastError: message
      })
      return this.status()
    }
  }

  private updateStatus(patch: Partial<WatchdogStatus>): void {
    this.state = {
      ...this.state,
      ...patch
    }
    this.deps.onStatus?.(this.status())
  }
}
