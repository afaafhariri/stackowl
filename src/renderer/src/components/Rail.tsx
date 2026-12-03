import { MessageSquare, Plus, Settings, Siren } from 'lucide-react'

export type View = 'incidents' | 'chat' | 'settings'

const ITEMS = [
  { view: 'incidents' as const, label: 'Incidents', icon: Siren },
  { view: 'chat' as const, label: 'Chat', icon: MessageSquare },
  { view: 'settings' as const, label: 'Settings', icon: Settings }
]

/** Minimalist StackOwl geometric mark: owl brow + vigilant eyes over stacked trace bars. */
function StackOwlMark({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      <path
        d="M4.5 5.25L8 7.5H16L19.5 5.25V12.5C19.5 14.43 17.93 16 16 16H8C6.07 16 4.5 14.43 4.5 12.5V5.25Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <circle cx="9.25" cy="11.25" r="1.45" fill="currentColor" />
      <circle cx="14.75" cy="11.25" r="1.45" fill="currentColor" />
      <path
        d="M11.1 13.3L12 14.35L12.9 13.3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M6.5 18.75H17.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <path d="M9 21.25H15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

export function Rail({
  view,
  onChange,
  onNewChat,
  newChatDisabled
}: {
  view: View
  onChange: (view: View) => void
  onNewChat: () => void
  newChatDisabled: boolean
}): React.JSX.Element {
  return (
    <nav
      className="flex w-14 shrink-0 flex-col items-center gap-2 border-r border-line bg-panel py-3"
      aria-label="Main"
    >
      <div
        title="StackOwl"
        aria-label="StackOwl"
        className="mb-2 flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent"
      >
        <StackOwlMark className="size-5" />
      </div>
      <button
        type="button"
        aria-label="New chat"
        title="New chat"
        onClick={onNewChat}
        disabled={newChatDisabled}
        className="flex size-9 items-center justify-center rounded-xl text-muted transition-colors hover:bg-hover hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <Plus className="size-4.5" aria-hidden />
      </button>
      {ITEMS.map(({ view: v, label, icon: Icon }) => (
        <button
          key={v}
          type="button"
          aria-label={label}
          aria-current={view === v ? 'page' : undefined}
          title={label}
          onClick={() => onChange(v)}
          className={`flex size-9 items-center justify-center rounded-xl transition-colors ${
            view === v ? 'bg-hover text-ink' : 'text-muted hover:bg-hover hover:text-ink'
          }`}
        >
          <Icon className="size-4.5" aria-hidden />
        </button>
      ))}
    </nav>
  )
}
