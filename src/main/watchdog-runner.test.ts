import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IncidentList } from '../core/service'
import { defaultWatchdogConfig, type WatchdogAlert } from '../core/watchdog'
import { WatchdogRunner } from './watchdog-runner'

const silentLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined
}

function okList(
  issues: Extract<IncidentList, { status: 'ok' }>['issues']
): Extract<IncidentList, { status: 'ok' }> {
  return {
    status: 'ok',
    demo: false,
    org: 'acme',
    project: 'api',
    issues
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('WatchdogRunner', () => {
  it('polls on interval, triggers notifications for new fatal issues, and supports markRead', async () => {
    vi.useFakeTimers()
    let now = new Date(2026, 11, 1, 14, 0, 0)
    const pollIncidents = vi
      .fn<() => Promise<IncidentList>>()
      .mockResolvedValueOnce(
        okList([
          {
            id: '100',
            shortId: 'API-100',
            title: 'Existing issue',
            culprit: null,
            level: 'error',
            status: 'unresolved',
            count: 20,
            userCount: 4,
            firstSeen: null,
            lastSeen: null,
            project: 'api',
            assignedTo: null,
            permalink: null,
            unhandled: false,
            errorType: 'Error'
          }
        ])
      )
      .mockResolvedValueOnce(
        okList([
          {
            id: '100',
            shortId: 'API-100',
            title: 'Existing issue',
            culprit: null,
            level: 'error',
            status: 'unresolved',
            count: 25,
            userCount: 5,
            firstSeen: null,
            lastSeen: null,
            project: 'api',
            assignedTo: null,
            permalink: null,
            unhandled: false,
            errorType: 'Error'
          },
          {
            id: '200',
            shortId: 'API-200',
            title: 'Payment crash',
            culprit: 'pay.ts',
            level: 'fatal',
            status: 'unresolved',
            count: 50,
            userCount: 15,
            firstSeen: null,
            lastSeen: null,
            project: 'api',
            assignedTo: null,
            permalink: null,
            unhandled: true,
            errorType: 'TypeError'
          }
        ])
      )

    const notified: WatchdogAlert[][] = []
    const runner = new WatchdogRunner({
      pollIncidents,
      clock: { now: () => now },
      logger: silentLogger,
      onNotify: (alerts) => notified.push(alerts)
    })

    runner.configure({ ...defaultWatchdogConfig(), enabled: true, intervalMinutes: 5 })
    await vi.advanceTimersByTimeAsync(0)
    expect(pollIncidents).toHaveBeenCalledTimes(1)
    expect(runner.status().unreadCount).toBe(0)
    expect(notified).toHaveLength(0)

    now = new Date(2026, 11, 1, 14, 5, 0)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(pollIncidents).toHaveBeenCalledTimes(2)
    expect(runner.status().unreadCount).toBe(1)
    expect(notified).toHaveLength(1)
    expect(notified[0]?.[0]?.shortId).toBe('API-200')

    const afterRead = runner.markRead('200')
    expect(afterRead.unreadCount).toBe(0)
    runner.dispose()
  })

  it('suppresses desktop notifications during quiet hours while still recording alerts', async () => {
    vi.useFakeTimers()
    // 23:00 is inside quiet hours (22:00–08:00)
    let now = new Date(2026, 11, 1, 23, 0, 0)
    const pollIncidents = vi
      .fn<() => Promise<IncidentList>>()
      .mockResolvedValueOnce(okList([]))
      .mockResolvedValueOnce(
        okList([
          {
            id: '300',
            shortId: 'API-300',
            title: 'Midnight crash',
            culprit: null,
            level: 'fatal',
            status: 'unresolved',
            count: 30,
            userCount: 10,
            firstSeen: null,
            lastSeen: null,
            project: 'api',
            assignedTo: null,
            permalink: null,
            unhandled: true,
            errorType: 'Error'
          }
        ])
      )

    const onNotify = vi.fn()
    const runner = new WatchdogRunner({
      pollIncidents,
      clock: { now: () => now },
      logger: silentLogger,
      onNotify
    })

    runner.configure({
      ...defaultWatchdogConfig(),
      enabled: true,
      intervalMinutes: 1,
      quietHoursEnabled: true,
      quietHoursStart: 22,
      quietHoursEnd: 8
    })
    await vi.advanceTimersByTimeAsync(0)
    now = new Date(2026, 11, 1, 23, 1, 0)
    await vi.advanceTimersByTimeAsync(60_000)

    expect(runner.status().state).toBe('quiet')
    expect(runner.status().unreadCount).toBe(1)
    expect(onNotify).not.toHaveBeenCalled()
    runner.dispose()
  })
})
