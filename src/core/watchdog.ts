/**
 * Background Sentry Watchdog: configuration, quiet-hours evaluation, and read-only diffing
 * that detects newly arrived fatal or high-volume spike incidents.
 */
import type { IncidentSummary } from './integrations/sentry'
import type { JsonValue } from './json'
import type { PreferenceStore } from './ports'

export const WATCHDOG_CONFIG_KEY = 'watchdog_config'
export const MIN_WATCHDOG_INTERVAL_MINUTES = 1
export const MAX_WATCHDOG_INTERVAL_MINUTES = 60
export const MIN_SPIKE_THRESHOLD = 10
export const MAX_SPIKE_THRESHOLD = 1_000_000
export const MAX_WATCHDOG_ALERTS = 30

export interface WatchdogConfig {
  enabled: boolean
  /** Polling interval in minutes (1–60). */
  intervalMinutes: number
  /** Notify when a newly detected incident has level `fatal`. */
  notifyOnFatal: boolean
  /** Notify when an incident crosses `spikeThreshold` events. */
  notifyOnSpike: boolean
  /** Event count threshold that qualifies as a spike. */
  spikeThreshold: number
  /** Suppress native desktop notifications during local quiet hours. */
  quietHoursEnabled: boolean
  /** Local 24-hour start hour (0–23). */
  quietHoursStart: number
  /** Local 24-hour end hour (0–23). */
  quietHoursEnd: number
  /** Keep StackOwl running in the menu bar / system tray when closing the window. */
  keepInTray: boolean
}

export type WatchdogAlertReason = 'fatal' | 'spike'

export interface WatchdogAlert {
  id: string
  issueId: string
  shortId: string | null
  title: string
  level: string | null
  count: number | null
  project: string | null
  reason: WatchdogAlertReason
  detectedAt: string
  read: boolean
}

export type WatchdogRunState = 'disabled' | 'idle' | 'polling' | 'quiet' | 'error'

export interface WatchdogStatus {
  state: WatchdogRunState
  lastCheckedAt: string | null
  unreadCount: number
  alerts: WatchdogAlert[]
  lastError: string | null
}

export const DEFAULT_WATCHDOG_CONFIG: WatchdogConfig = {
  enabled: false,
  intervalMinutes: 5,
  notifyOnFatal: true,
  notifyOnSpike: true,
  spikeThreshold: 100,
  quietHoursEnabled: false,
  quietHoursStart: 22,
  quietHoursEnd: 8,
  keepInTray: false
}

export function defaultWatchdogConfig(): WatchdogConfig {
  return { ...DEFAULT_WATCHDOG_CONFIG }
}

export function initialWatchdogStatus(enabled = false): WatchdogStatus {
  return {
    state: enabled ? 'idle' : 'disabled',
    lastCheckedAt: null,
    unreadCount: 0,
    alerts: [],
    lastError: null
  }
}

export function validateWatchdogConfig(
  input: unknown
): { ok: true; value: WatchdogConfig } | { ok: false; message: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, message: 'Invalid watchdog configuration.' }
  }
  const obj = input as Record<string, unknown>
  const enabled = obj['enabled']
  const intervalMinutes = obj['intervalMinutes']
  const notifyOnFatal = obj['notifyOnFatal']
  const notifyOnSpike = obj['notifyOnSpike']
  const spikeThreshold = obj['spikeThreshold']
  const quietHoursEnabled = obj['quietHoursEnabled']
  const quietHoursStart = obj['quietHoursStart']
  const quietHoursEnd = obj['quietHoursEnd']
  const keepInTray = obj['keepInTray']

  if (
    typeof enabled !== 'boolean' ||
    typeof notifyOnFatal !== 'boolean' ||
    typeof notifyOnSpike !== 'boolean' ||
    typeof quietHoursEnabled !== 'boolean' ||
    typeof keepInTray !== 'boolean'
  ) {
    return { ok: false, message: 'Watchdog toggles must be boolean values.' }
  }

  if (
    typeof intervalMinutes !== 'number' ||
    !Number.isInteger(intervalMinutes) ||
    intervalMinutes < MIN_WATCHDOG_INTERVAL_MINUTES ||
    intervalMinutes > MAX_WATCHDOG_INTERVAL_MINUTES
  ) {
    return {
      ok: false,
      message: `Polling interval must be a whole number between ${MIN_WATCHDOG_INTERVAL_MINUTES} and ${MAX_WATCHDOG_INTERVAL_MINUTES} minutes.`
    }
  }

  if (
    typeof spikeThreshold !== 'number' ||
    !Number.isInteger(spikeThreshold) ||
    spikeThreshold < MIN_SPIKE_THRESHOLD ||
    spikeThreshold > MAX_SPIKE_THRESHOLD
  ) {
    return {
      ok: false,
      message: `Spike threshold must be between ${MIN_SPIKE_THRESHOLD.toLocaleString('en')} and ${MAX_SPIKE_THRESHOLD.toLocaleString('en')} events.`
    }
  }

  if (
    typeof quietHoursStart !== 'number' ||
    !Number.isInteger(quietHoursStart) ||
    quietHoursStart < 0 ||
    quietHoursStart > 23 ||
    typeof quietHoursEnd !== 'number' ||
    !Number.isInteger(quietHoursEnd) ||
    quietHoursEnd < 0 ||
    quietHoursEnd > 23
  ) {
    return { ok: false, message: 'Quiet hours must be whole hours between 0 and 23.' }
  }

  return {
    ok: true,
    value: {
      enabled,
      intervalMinutes,
      notifyOnFatal,
      notifyOnSpike,
      spikeThreshold,
      quietHoursEnabled,
      quietHoursStart,
      quietHoursEnd,
      keepInTray
    }
  }
}

export async function readWatchdogConfig(preferences: PreferenceStore): Promise<WatchdogConfig> {
  const saved = await preferences.get(WATCHDOG_CONFIG_KEY)
  if (saved === undefined) return defaultWatchdogConfig()
  const parsed = validateWatchdogConfig(saved)
  return parsed.ok ? parsed.value : defaultWatchdogConfig()
}

export function serializeWatchdogConfig(config: WatchdogConfig): JsonValue {
  return {
    enabled: config.enabled,
    intervalMinutes: config.intervalMinutes,
    notifyOnFatal: config.notifyOnFatal,
    notifyOnSpike: config.notifyOnSpike,
    spikeThreshold: config.spikeThreshold,
    quietHoursEnabled: config.quietHoursEnabled,
    quietHoursStart: config.quietHoursStart,
    quietHoursEnd: config.quietHoursEnd,
    keepInTray: config.keepInTray
  }
}

/**
 * Returns true if `now` falls inside the configured local quiet hours window.
 * Supports both same-day windows (e.g. 13–17) and overnight windows (e.g. 22–8).
 * Equal start and end hours mean quiet hours are inactive.
 */
export function isWithinQuietHours(now: Date, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return false
  const hour = now.getHours()
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour
  }
  return hour >= startHour || hour < endHour
}

export interface WatchdogSnapshot {
  /** Issue IDs already observed on a previous poll. */
  seenIds: Set<string>
  /** Issue IDs that already triggered a spike alert. */
  spikedIds: Set<string>
  /** True once the first baseline poll has completed. */
  initialized: boolean
}

export function createWatchdogSnapshot(): WatchdogSnapshot {
  return {
    seenIds: new Set<string>(),
    spikedIds: new Set<string>(),
    initialized: false
  }
}

/**
 * Evaluates a fresh batch of Sentry incidents against the previous snapshot.
 * - On the initial baseline poll (`!snapshot.initialized`), records existing IDs without
 *   alerting unless `includeBaseline` is true (e.g., an explicit manual check).
 * - On subsequent polls, alerts on newly arrived `fatal` issues or issues crossing
 *   `spikeThreshold` for the first time.
 */
export function detectWatchdogAlerts(
  snapshot: WatchdogSnapshot,
  issues: IncidentSummary[],
  config: WatchdogConfig,
  nowIso: string,
  options: { includeBaseline?: boolean } = {}
): WatchdogAlert[] {
  const alerts: WatchdogAlert[] = []
  const shouldAlert = snapshot.initialized || options.includeBaseline === true

  for (const issue of issues) {
    const isNew = !snapshot.seenIds.has(issue.id)
    const isFatal = (issue.level ?? '').toLowerCase() === 'fatal'
    const isSpike =
      typeof issue.count === 'number' &&
      issue.count >= config.spikeThreshold &&
      !snapshot.spikedIds.has(issue.id)

    if (shouldAlert) {
      if (isNew && config.notifyOnFatal && isFatal) {
        alerts.push({
          id: `${issue.id}:fatal:${nowIso}`,
          issueId: issue.id,
          shortId: issue.shortId,
          title: issue.title,
          level: issue.level,
          count: issue.count,
          project: issue.project,
          reason: 'fatal',
          detectedAt: nowIso,
          read: false
        })
      } else if (config.notifyOnSpike && isSpike) {
        alerts.push({
          id: `${issue.id}:spike:${nowIso}`,
          issueId: issue.id,
          shortId: issue.shortId,
          title: issue.title,
          level: issue.level,
          count: issue.count,
          project: issue.project,
          reason: 'spike',
          detectedAt: nowIso,
          read: false
        })
      }
    }

    snapshot.seenIds.add(issue.id)
    if (typeof issue.count === 'number' && issue.count >= config.spikeThreshold) {
      snapshot.spikedIds.add(issue.id)
    }
  }

  snapshot.initialized = true
  return alerts
}
