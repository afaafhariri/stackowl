import { ChevronRight, Search } from 'lucide-react'
import { StackOwlMark } from './BrandMark'
import type { View } from './Rail'
import { Kbd } from './ui/kbd'

const VIEW_LABELS: Record<View, string> = {
  incidents: 'Incident triage queue',
  chat: 'Triage chat',
  logs: 'Agent logs',
  settings: 'Settings'
}

export function ConsoleHeader({
  view,
  workspaceName,
  onOpenCommandPalette
}: {
  view: View
  workspaceName: string
  onOpenCommandPalette?: () => void
}): React.JSX.Element {
  return (
    <header className="flex shrink-0 items-center justify-between gap-4 border-b border-outline-variant bg-surface-lowest px-6 py-2.5">
      <nav
        aria-label="Breadcrumb"
        className="flex min-w-0 items-center gap-1.5 text-on-surface-variant"
      >
        <span className="inline-flex items-center gap-1.5 text-body-sm">
          <StackOwlMark className="size-3.5 text-on-surface" />
          <span>StackOwl</span>
        </span>
        <ChevronRight className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate text-body-sm">{workspaceName}</span>
        <ChevronRight className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate text-label-lg text-on-surface">{VIEW_LABELS[view]}</span>
      </nav>

      {onOpenCommandPalette && (
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open command palette"
          title="Command palette (Cmd/Ctrl+K)"
          className="inline-flex shrink-0 items-center gap-2 rounded-[8px] border border-outline-variant bg-surface-low px-2.5 py-1 text-body-sm text-on-surface-variant transition-colors duration-150 hover:border-outline hover:bg-surface-container hover:text-on-surface"
        >
          <Search className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">Search or jump…</span>
          <Kbd keys={['mod', 'K']} />
        </button>
      )}
    </header>
  )
}
