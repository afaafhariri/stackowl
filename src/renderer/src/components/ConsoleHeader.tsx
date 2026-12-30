import { ChevronRight } from 'lucide-react'
import { StackOwlMark } from './BrandMark'
import type { View } from './Rail'

const VIEW_LABELS: Record<View, string> = {
  incidents: 'Incident triage queue',
  chat: 'Triage chat',
  logs: 'Agent logs',
  settings: 'Settings'
}

export function ConsoleHeader({
  view,
  workspaceName
}: {
  view: View
  workspaceName: string
}): React.JSX.Element {
  return (
    <header className="flex shrink-0 items-center border-b border-outline-variant bg-surface-lowest px-6 py-3">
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
    </header>
  )
}
