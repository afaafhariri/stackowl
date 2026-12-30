import { Bug, MessageSquare, Moon, Plus, SlidersHorizontal, Sun, Terminal } from 'lucide-react'
import type { Settings as SettingsData } from '../../../shared/ipc-contract'
import type { Theme } from '../state/useTheme'
import { StackOwlMark } from './BrandMark'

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
  { view: 'settings', label: 'Settings', ariaLabel: 'Settings', icon: SlidersHorizontal }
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
  theme,
  onToggleTheme,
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
  theme: Theme
  onToggleTheme: () => void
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
        {/* Workspace Identity */}
        <div className="group flex min-w-0 items-center gap-2.5">
          <div
            title="StackOwl"
            aria-label="StackOwl"
            className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-primary text-on-primary transition-transform duration-150 ease-out group-hover:scale-[1.04]"
          >
            <StackOwlMark className="size-4.5" showSignal={configError === null} />
          </div>
          <span className="truncate font-headline text-[16px] leading-tight font-semibold tracking-[-0.2px] text-on-surface">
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
          <kbd className="inline-flex shrink-0 items-center gap-0.5 font-sans text-[11px] leading-none font-medium opacity-75">
            <span>⌘</span>
            <span>N</span>
          </kbd>
        </button>

        {/* Primary Navigation */}
        <nav aria-label="Main" className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ view: v, label, ariaLabel, icon: Icon }) => {
            const active = view === v
            const badge =
              v === 'chat' && investigationsCount > 0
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
                className={`flex w-full items-center justify-between rounded-[6px] border px-3 py-2 text-left transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98] ${
                  active
                    ? 'border-outline-variant bg-surface-lowest text-on-surface shadow-2xs'
                    : 'border-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="truncate text-label-lg">{label}</span>
                </span>
                {badge !== null && <span className="badge-numeric">{badge}</span>}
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
            className="interactive-card flex w-full flex-col gap-2 rounded-[8px] border border-outline-variant bg-surface-lowest p-3 text-left hover:border-outline hover:bg-surface-container/40"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-label-sm text-on-surface-variant">Missing setup</span>
              <span className="badge bg-warning-container text-on-warning-container tabular-nums">
                <span className="size-1.5 rounded-full bg-warning" aria-hidden />
                <span>{missing.length}</span>
              </span>
            </div>
            <ul className="flex flex-col gap-1 text-body-sm text-on-surface">
              {missing.map((item) => (
                <li key={item} className="flex items-center gap-1.5 truncate">
                  <span className="size-1 shrink-0 rounded-full bg-warning" aria-hidden />
                  <span className="truncate">{item}</span>
                </li>
              ))}
            </ul>
          </button>
        )}
      </div>

      {/* Footer Animated Theme Icon Button */}
      <div className="flex items-center justify-start border-t border-outline-variant pt-3">
        <button
          type="button"
          role="switch"
          aria-checked={theme === 'dark'}
          aria-label="Toggle dark mode"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={onToggleTheme}
          className="btn-icon relative size-9 overflow-hidden"
        >
          <Sun
            aria-hidden
            className={`absolute size-4 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              theme === 'dark' ? 'scale-50 -rotate-90 opacity-0' : 'scale-100 rotate-0 opacity-100'
            }`}
          />
          <Moon
            aria-hidden
            className={`absolute size-4 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              theme === 'dark' ? 'scale-100 rotate-0 opacity-100' : 'scale-50 rotate-90 opacity-0'
            }`}
          />
        </button>
      </div>
    </aside>
  )
}
