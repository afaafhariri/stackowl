import { describe, expect, it } from 'vitest'
import type { IncidentSummary } from './integrations/sentry'
import { MemoryPreferenceStore } from './ports'
import {
  WATCHDOG_CONFIG_KEY,
  createWatchdogSnapshot,
  defaultWatchdogConfig,
  detectWatchdogAlerts,
  isWithinQuietHours,
  readWatchdogConfig,
  serializeWatchdogConfig,
  validateWatchdogConfig
} from './watchdog'

function makeIssue(overrides: Partial<IncidentSummary>): IncidentSummary {
  return {
    id: '1',
    shortId: 'API-1',
    title: 'Unhandled exception',
    culprit: 'handler.ts',
    level: 'error',
    status: 'unresolved',
    count: 20,
    userCount: 5,
    firstSeen: '2026-12-01T10:00:00Z',
    lastSeen: '2026-12-01T10:05:00Z',
    project: 'api',
    assignedTo: null,
    permalink: null,
    unhandled: true,
    errorType: 'Error',
    ...overrides
  }
}

describe('Sentry watchdog core', () => {
  it('validates and persists watchdog configuration', async () => {
    const store = new MemoryPreferenceStore()
    expect(await readWatchdogConfig(store)).toEqual(defaultWatchdogConfig())

    const parsed = validateWatchdogConfig({
      ...defaultWatchdogConfig(),
      enabled: true,
      intervalMinutes: 10,
      spikeThreshold: 250,
      quietHoursEnabled: true,
      quietHoursStart: 23,
      quietHoursEnd: 7,
      keepInTray: true
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    await store.set(WATCHDOG_CONFIG_KEY, serializeWatchdogConfig(parsed.value))
    expect(await readWatchdogConfig(store)).toEqual(parsed.value)
  })

  it('rejects out-of-range interval, threshold, or hours', () => {
    expect(validateWatchdogConfig({ ...defaultWatchdogConfig(), intervalMinutes: 0 }).ok).toBe(
      false
    )
    expect(validateWatchdogConfig({ ...defaultWatchdogConfig(), spikeThreshold: 5 }).ok).toBe(false)
    expect(validateWatchdogConfig({ ...defaultWatchdogConfig(), quietHoursStart: 24 }).ok).toBe(
      false
    )
  })

  it('evaluates same-day and overnight quiet hours accurately', () => {
    const at = (hour: number): Date => new Date(2026, 11, 1, hour, 30, 0)
    // Overnight: 22:00 → 08:00
    expect(isWithinQuietHours(at(23), 22, 8)).toBe(true)
    expect(isWithinQuietHours(at(2), 22, 8)).toBe(true)
    expect(isWithinQuietHours(at(8), 22, 8)).toBe(false)
    expect(isWithinQuietHours(at(14), 22, 8)).toBe(false)
    // Same-day: 13:00 → 17:00
    expect(isWithinQuietHours(at(15), 13, 17)).toBe(true)
    expect(isWithinQuietHours(at(12), 13, 17)).toBe(false)
    // Equal start/end means inactive
    expect(isWithinQuietHours(at(10), 10, 10)).toBe(false)
  })

  it('seeds baseline silently and detects new fatal and crossing spike incidents', () => {
    const snapshot = createWatchdogSnapshot()
    const config = { ...defaultWatchdogConfig(), enabled: true, spikeThreshold: 100 }

    // Initial baseline poll records existing issues without alerting
    const baselineAlerts = detectWatchdogAlerts(
      snapshot,
      [
        makeIssue({ id: 'old-fatal', level: 'fatal', count: 50 }),
        makeIssue({ id: 'growing', count: 40 })
      ],
      config,
      '2026-12-01T10:00:00Z'
    )
    expect(baselineAlerts).toEqual([])

    // Second poll: new fatal issue + previously seen issue crosses spike threshold
    const secondAlerts = detectWatchdogAlerts(
      snapshot,
      [
        makeIssue({ id: 'old-fatal', level: 'fatal', count: 60 }),
        makeIssue({ id: 'growing', shortId: 'API-2', count: 140 }),
        makeIssue({ id: 'new-fatal', shortId: 'API-3', level: 'fatal', count: 12 })
      ],
      config,
      '2026-12-01T10:05:00Z'
    )
    expect(secondAlerts).toHaveLength(2)
    expect(secondAlerts.map((a) => `${a.shortId}:${a.reason}`)).toEqual([
      'API-2:spike',
      'API-3:fatal'
    ])

    // Third poll with same issues produces no duplicate alerts
    const thirdAlerts = detectWatchdogAlerts(
      snapshot,
      [
        makeIssue({ id: 'old-fatal', level: 'fatal', count: 65 }),
        makeIssue({ id: 'growing', shortId: 'API-2', count: 160 }),
        makeIssue({ id: 'new-fatal', shortId: 'API-3', level: 'fatal', count: 15 })
      ],
      config,
      '2026-12-01T10:10:00Z'
    )
    expect(thirdAlerts).toEqual([])
  })
})
