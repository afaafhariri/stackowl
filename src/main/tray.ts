/**
 * Menu bar / system tray integration and native desktop notifications for StackOwl's
 * background Sentry watchdog.
 */
import { Menu, Notification, Tray, nativeImage } from 'electron'
import type { WatchdogAlert, WatchdogConfig, WatchdogStatus } from '../core/watchdog'

export interface TrayCallbacks {
  onOpenApp: () => void
  onOpenIncidents: (issueId: string | null) => void
  onCheckNow: () => void
  onToggleWatchdog: () => void
  onMarkRead: () => void
  onQuit: () => void
}

export class StackOwlTray {
  private tray: Tray | null = null
  private status: WatchdogStatus | null = null
  private config: WatchdogConfig | null = null

  constructor(
    private readonly iconPath: string,
    private readonly callbacks: TrayCallbacks
  ) {}

  init(): void {
    if (this.tray) return
    try {
      const image = nativeImage
        .createFromPath(this.iconPath)
        .resize({ width: 18, height: 18, quality: 'best' })
      this.tray = new Tray(image)
      this.tray.setToolTip('StackOwl Incident Triage')
      this.tray.on('click', () => {
        if (process.platform !== 'darwin') {
          this.callbacks.onOpenApp()
        }
      })
      this.refreshMenu()
    } catch {
      // Headless or unsupported environments safely skip tray creation.
      this.tray = null
    }
  }

  update(status: WatchdogStatus, config: WatchdogConfig): void {
    this.status = status
    this.config = config
    if (!this.tray) return
    if (process.platform === 'darwin') {
      this.tray.setTitle(status.unreadCount > 0 ? ` ${status.unreadCount}` : '')
    }
    const summary =
      status.unreadCount > 0
        ? `StackOwl · ${status.unreadCount} unread incident ${status.unreadCount === 1 ? 'alert' : 'alerts'}`
        : config.enabled
          ? `StackOwl Watchdog · Active (every ${config.intervalMinutes}m)`
          : 'StackOwl Incident Triage'
    this.tray.setToolTip(summary)
    this.refreshMenu()
  }

  dispose(): void {
    this.tray?.destroy()
    this.tray = null
  }

  private refreshMenu(): void {
    if (!this.tray) return
    const enabled = this.config?.enabled ?? false
    const unread = this.status?.unreadCount ?? 0
    const stateLabel =
      this.status?.state === 'quiet'
        ? 'Watchdog · Quiet hours'
        : this.status?.state === 'polling'
          ? 'Watchdog · Checking Sentry…'
          : this.status?.state === 'error'
            ? 'Watchdog · Check failed'
            : enabled
              ? `Watchdog · Active (every ${this.config?.intervalMinutes ?? 5}m)`
              : 'Watchdog · Paused'

    const menu = Menu.buildFromTemplate([
      { label: stateLabel, enabled: false },
      ...(unread > 0
        ? [
            {
              label: `${unread} unread ${unread === 1 ? 'alert' : 'alerts'} — Open queue`,
              click: () => this.callbacks.onOpenIncidents(this.status?.alerts[0]?.issueId ?? null)
            },
            {
              label: 'Mark alerts read',
              click: () => this.callbacks.onMarkRead()
            }
          ]
        : []),
      { type: 'separator' },
      { label: 'Open StackOwl', click: () => this.callbacks.onOpenApp() },
      { label: 'Open Triage queue', click: () => this.callbacks.onOpenIncidents(null) },
      { label: 'Check Sentry now', click: () => this.callbacks.onCheckNow() },
      {
        label: enabled ? 'Pause Watchdog' : 'Enable Watchdog',
        click: () => this.callbacks.onToggleWatchdog()
      },
      { type: 'separator' },
      { label: 'Quit StackOwl', click: () => this.callbacks.onQuit() }
    ])
    this.tray.setContextMenu(menu)
  }
}

/** Shows a native OS notification for newly detected Sentry watchdog alerts. */
export function showWatchdogNotification(
  alerts: WatchdogAlert[],
  onSelectIssue: (issueId: string | null) => void
): void {
  if (alerts.length === 0 || !Notification.isSupported()) return
  const first = alerts[0]
  if (!first) return

  const isSingle = alerts.length === 1
  const label = first.shortId ?? `#${first.issueId}`
  const title = isSingle
    ? first.reason === 'fatal'
      ? `Fatal Sentry incident: ${label}`
      : `Sentry event spike: ${label}`
    : `${alerts.length} new Sentry incidents detected`
  const body = isSingle ? first.title : `${label}: ${first.title} (+${alerts.length - 1} more)`

  const notification = new Notification({
    title,
    body,
    silent: false
  })
  notification.on('click', () => onSelectIssue(first.issueId))
  notification.show()
}
