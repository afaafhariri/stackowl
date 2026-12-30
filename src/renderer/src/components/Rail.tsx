import { Bug, MessageSquare, Moon, Plus, Search, Settings, Sun, Terminal } from 'lucide-react'
import type { Settings as SettingsData } from '../../../shared/ipc-contract'
import type { Theme } from '../state/useTheme'
import { StackOwlMark } from './BrandMark'
import { Badge } from './ui/badge'
import { Kbd } from './ui/kbd'

export type View = 'incidents' | 'chat' | 'logs' | 'settings'

const NAV_ITEMS: Array<{
  view: View
  label: string
  ariaLabel: string
  icon: typeof Bug
}> = [
  { view: 'incidents', label: 'Triage queue', ariaLabel: 'Incidents', icon: Bug },
  { view: 'chat', label: 'Triage chat', ariaLabel: 'Chat', icon: MessageSquare },
  { view: 'logs', label: 'Agent logs', ariaLabel: 'Agent logs', icon: Terminal },
  { view: 'settings', label: 'Settings', ariaLabel: 'Settings', icon: Settings }
]

function missingSetupItems(settings: SettingsData | null): string[] {
  if (!settings) return []
  const missing: string[] = []
  if (!settings.geminiApiKeySet) missing.push('Gemini API key')
  if (!settings.githubTokenSet) missing.push('GitHub token')
  if (!settings.sentryTokenSet) missing.push('Sentry auth token')
  if (!settings.sentryOrg.trim()) missing.push('Sentry org')
  return missing
}

export function Rail({
  view,
  onChange,
  onNewChat,
  newChatDisabled,
  configError,
  settings,
  investigationsCount,
  activityCount,
  unreadAlertsCount = 0,
  theme,
  onToggleTheme,
  onOpenCommandPalette,
  width
}: {
  view: View
  onChange: (view: View) => void
  onNewChat: () => void
  newChatDisabled: boolean
  configError: string | null
  settings: SettingsData | null
  investigationsCount: number
  activityCount: number
  unreadAlertsCount?: number
  theme: Theme
  onToggleTheme: () => void
  onOpenCommandPalette?: () => void
  width: number
}): React.JSX.Element {
  const missing = missingSetupItems(settings)

  return (
    <aside
      aria-label="Sidebar"
      style={{ width: `${width}px` }}
      className="flex shrink-0 flex-col justify-between overflow-x-hidden bg-surface-low p-4"
    >
      <div className="flex flex-col gap-5">
        {/* Workspace Identity (logo kept untouched) */}
        <div className="group flex min-w-0 items-center gap-2.5">
          <div
            title="StackOwl"
            aria-label="StackOwl"
            className="flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-[#18181b] text-[#fafafa] shadow-xs transition-transform duration-150 ease-out group-hover:scale-[1.04] dark:bg-[#27272e] dark:text-[#fafafa]"
          >
            <StackOwlMark className="size-4.5" showSignal={configError === null} />
          </div>
          <span className="truncate font-headline text-[15.5px] leading-tight font-semibold tracking-[-0.02em] text-on-surface">
            StackOwl
          </span>
        </div>

        {/* New Chat Action */}
        <button
          type="button"
          aria-label="New chat"
          title="New investigation (Cmd/Ctrl+N)"
          onClick={onNewChat}
          disabled={newChatDisabled}
          className="btn-primary w-full justify-between px-3 py-2"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="size-4" aria-hidden />
            <span>New triage</span>
          </span>
          <Kbd
            keys={['mod', 'N']}
            className="[--ui-kbd-bg:rgba(255,255,255,0.16)] [--ui-kbd-depth:rgba(0,0,0,0.2)] [--ui-kbd-ink:#ffffff] [--ui-kbd-line:rgba(255,255,255,0.25)]"
          />
        </button>

        {/* Primary Navigation */}
        <nav aria-label="Main" className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ view: v, label, ariaLabel, icon: Icon }) => {
            const active = view === v
            const isAlertBadge = v === 'incidents' && unreadAlertsCount > 0
            const badge = isAlertBadge
              ? unreadAlertsCount
              : v === 'chat' && investigationsCount > 0
                ? investigationsCount
                : v === 'logs' && activityCount > 0
                  ? activityCount
                  : null

            return (
              <button
                key={v}
                type="button"
                aria-label={ariaLabel}
                aria-current={active ? 'page' : undefined}
                title={label}
                onClick={() => onChange(v)}
                className={`flex w-full items-center justify-between rounded-[8px] border px-3 py-2 text-left transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-out active:scale-[0.98] ${
                  active
                    ? 'border-outline-variant bg-surface-lowest text-on-surface shadow-2xs'
                    : 'border-transparent text-on-surface-variant hover:bg-surface-container/75 hover:text-on-surface'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={`size-4 shrink-0 transition-colors ${
                      active ? 'text-primary' : 'text-on-surface-variant'
                    }`}
                    aria-hidden
                  />
                  <span className="truncate text-label-lg">{label}</span>
                </span>
                {badge !== null && (
                  <Badge
                    count={badge}
                    tone={isAlertBadge ? 'danger' : active ? 'info' : 'neutral'}
                    live={isAlertBadge}
                  />
                )}
              </button>
            )
          })}
        </nav>

        {/* Missing Setup Indicator (hidden once everything is configured) */}
        {missing.length > 0 && (
          <button
            type="button"
            onClick={() => onChange('settings')}
            aria-label="Missing setup"
            className="interactive-card flex w-full flex-col gap-2 rounded-[10px] border border-warning/25 bg-warning-container/45 p-3 text-left hover:border-warning/45 hover:bg-warning-container/70"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-label-sm font-medium text-on-warning-container">
                Missing setup
              </span>
              <Badge tone="warning" count={missing.length} />
            </div>
            <ul className="flex flex-col gap-1 text-body-sm text-on-surface">
              {missing.map((item) => (
                <li key={item} className="flex items-center gap-2 truncate">
                  <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden />
                  <span className="truncate">{item}</span>
                </li>
              ))}
            </ul>
          </button>
        )}
      </div>

      {/* Footer Controls: Compact Theme Toggle + Command Palette Trigger */}
      <div className="flex items-center justify-between gap-2 border-t border-outline-variant pt-3">
        <button
          type="button"
          role="switch"
          aria-checked={theme === 'dark'}
          aria-label="Toggle dark mode"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={onToggleTheme}
          className="btn-icon relative size-7 shrink-0 overflow-hidden p-0"
        >
          <Sun
            aria-hidden
            className={`absolute size-3.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              theme === 'dark' ? 'scale-50 -rotate-90 opacity-0' : 'scale-100 rotate-0 opacity-100'
            }`}
          />
          <Moon
            aria-hidden
            className={`absolute size-3.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              theme === 'dark' ? 'scale-100 rotate-0 opacity-100' : 'scale-50 rotate-90 opacity-0'
            }`}
          />
        </button>

        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Open command palette"
            title="Command palette (Cmd/Ctrl+K)"
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] border border-outline-variant bg-surface-lowest px-2 text-on-surface-variant shadow-2xs transition-[background-color,border-color,color,transform] duration-150 ease-out hover:border-outline hover:bg-surface-container hover:text-on-surface active:scale-[0.97]"
          >
            <Search className="size-3.5" aria-hidden />
            <Kbd keys={['mod', 'K']} />
          </button>
        )}
      </div>
    </aside>
  )
}
