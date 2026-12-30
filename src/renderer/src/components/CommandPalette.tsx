import {
  Bell,
  BookOpen,
  Bug,
  Copy,
  Download,
  History,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Settings,
  Siren,
  Sun,
  Terminal,
  Zap
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  AgentApi,
  IncidentSummary,
  InvestigationSummary,
  TriagePlaybook
} from '../../../shared/ipc-contract'
import { buildInvestigatePrompt } from '../state/useIncidents'
import type { Theme } from '../state/useTheme'
import type { View } from './Rail'
import { Badge, type BadgeTone } from './ui/badge'
import { Kbd } from './ui/kbd'

type CommandGroup = 'Actions' | 'Navigation' | 'Playbooks' | 'Active incidents' | 'Saved runs'

interface CommandItem {
  id: string
  group: CommandGroup
  title: string
  subtitle?: string
  keywords?: string
  icon: React.ReactNode
  shortcut?: string[]
  badge?: { label: string; tone?: BadgeTone }
  disabled?: boolean
  onSelect: () => void
  secondaryAction?: {
    label: string
    onSelect: () => void
  }
}

export function CommandPalette({
  open,
  onClose,
  agent,
  theme,
  busy,
  disabled,
  canExport,
  playbooks,
  investigations,
  onNavigate,
  onNewChat,
  onToggleTheme,
  onRunPrompt,
  onSelectInvestigation,
  onInspectIncident,
  onExportPostmortem,
  onCheckWatchdog
}: {
  open: boolean
  onClose: () => void
  agent: AgentApi
  theme: Theme
  busy: boolean
  disabled: boolean
  canExport: boolean
  playbooks: TriagePlaybook[]
  investigations: InvestigationSummary[]
  onNavigate: (view: View) => void
  onNewChat: () => void
  onToggleTheme: () => void
  onRunPrompt: (prompt: string) => void
  onSelectInvestigation: (id: string) => void
  onInspectIncident: (issueId: string) => void
  onExportPostmortem: (mode: 'save' | 'markdown') => void
  onCheckWatchdog: () => void
}): React.JSX.Element | null {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [incidents, setIncidents] = useState<{
    org: string
    project: string | null
    issues: IncidentSummary[]
  }>({ org: '', project: null, issues: [] })
  const [loadingIncidents, setLoadingIncidents] = useState(true)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    let active = true
    void agent.listIncidents({ statsPeriod: '24h', sort: 'freq', limit: 12 }).then((res) => {
      if (!active) return
      setLoadingIncidents(false)
      if (res.ok && res.value.status === 'ok') {
        setIncidents({
          org: res.value.org,
          project: res.value.project,
          issues: res.value.issues
        })
      }
    })
    return () => {
      active = false
      cancelAnimationFrame(frame)
    }
  }, [open, agent])

  const allItems = useMemo<CommandItem[]>(() => {
    const run = (fn: () => void) => () => {
      onClose()
      fn()
    }

    const actions: CommandItem[] = [
      {
        id: 'action:new-triage',
        group: 'Actions',
        title: 'New triage',
        subtitle: 'Start a fresh investigation thread',
        keywords: 'chat conversation new reset',
        icon: <Plus className="size-4 text-info" aria-hidden />,
        shortcut: ['mod', 'N'],
        disabled: busy,
        onSelect: run(onNewChat)
      },
      {
        id: 'action:toggle-theme',
        group: 'Actions',
        title: theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
        subtitle: 'Toggle console surface appearance',
        keywords: 'theme appearance dark light color',
        icon:
          theme === 'dark' ? (
            <Sun className="size-4 text-warning" aria-hidden />
          ) : (
            <Moon className="size-4 text-purple" aria-hidden />
          ),
        onSelect: run(onToggleTheme)
      },
      {
        id: 'action:check-watchdog',
        group: 'Actions',
        title: 'Check Sentry now',
        subtitle: 'Run an immediate read-only watchdog poll',
        keywords: 'watchdog poll sentry alerts refresh',
        icon: <Bell className="size-4 text-info" aria-hidden />,
        onSelect: run(onCheckWatchdog)
      }
    ]

    if (canExport) {
      actions.push(
        {
          id: 'action:export-save',
          group: 'Actions',
          title: 'Export postmortem (.md)',
          subtitle: 'Save structured Markdown postmortem to disk',
          keywords: 'postmortem export save markdown report',
          icon: <Download className="size-4 text-success" aria-hidden />,
          onSelect: run(() => onExportPostmortem('save'))
        },
        {
          id: 'action:export-copy',
          group: 'Actions',
          title: 'Copy postmortem Markdown',
          subtitle: 'Copy current investigation postmortem to clipboard',
          keywords: 'postmortem copy clipboard markdown',
          icon: <Copy className="size-4 text-on-surface-variant" aria-hidden />,
          onSelect: run(() => onExportPostmortem('markdown'))
        }
      )
    }

    const nav: CommandItem[] = [
      {
        id: 'nav:incidents',
        group: 'Navigation',
        title: 'Go to Triage queue',
        subtitle: 'Inspect active Sentry issues',
        keywords: 'sentry queue bugs errors issues',
        icon: <Bug className="size-4 text-error" aria-hidden />,
        shortcut: ['mod', 'I'],
        onSelect: run(() => onNavigate('incidents'))
      },
      {
        id: 'nav:chat',
        group: 'Navigation',
        title: 'Go to Triage chat',
        subtitle: 'Open the active investigation conversation',
        keywords: 'chat agent conversation',
        icon: <MessageSquare className="size-4 text-info" aria-hidden />,
        onSelect: run(() => onNavigate('chat'))
      },
      {
        id: 'nav:logs',
        group: 'Navigation',
        title: 'Go to Agent logs',
        subtitle: 'View execution timeline and saved runs',
        keywords: 'logs audit stream traces',
        icon: <Terminal className="size-4 text-on-surface-variant" aria-hidden />,
        shortcut: ['mod', 'L'],
        onSelect: run(() => onNavigate('logs'))
      },
      {
        id: 'nav:settings',
        group: 'Navigation',
        title: 'Go to Settings',
        subtitle: 'Keys, Sentry org, playbooks, and watchdog rules',
        keywords: 'settings config preferences keys api token playbooks watchdog',
        icon: <Settings className="size-4 text-on-surface-variant" aria-hidden />,
        shortcut: ['mod', ','],
        onSelect: run(() => onNavigate('settings'))
      }
    ]

    const playbookItems: CommandItem[] = playbooks.map((pb) => ({
      id: `playbook:${pb.id}`,
      group: 'Playbooks',
      title: pb.name,
      subtitle: pb.description || pb.prompt,
      keywords: `playbook runbook template ${pb.tag} ${pb.prompt}`,
      icon: <BookOpen className="size-4 text-purple" aria-hidden />,
      badge: { label: pb.tag || 'Runbook', tone: 'purple' },
      disabled: busy || disabled,
      onSelect: run(() => onRunPrompt(pb.prompt))
    }))

    const incidentItems: CommandItem[] = incidents.issues.map((issue) => {
      const label = issue.shortId ?? `#${issue.id}`
      const prompt = buildInvestigatePrompt(issue, incidents.org, incidents.project)
      const level = (issue.level ?? '').toLowerCase()
      return {
        id: `incident:${issue.id}`,
        group: 'Active incidents',
        title: `${label} · ${issue.title}`,
        subtitle: [issue.project, issue.culprit].filter(Boolean).join(' · '),
        keywords: `sentry incident ${label} ${issue.title} ${issue.culprit ?? ''} ${issue.project ?? ''} ${level}`,
        icon: (
          <Siren
            className={`size-4 ${level === 'fatal' ? 'text-error' : 'text-warning'}`}
            aria-hidden
          />
        ),
        badge: {
          label: level || 'error',
          tone: level === 'fatal' ? 'danger' : 'warning'
        },
        onSelect: run(() => onInspectIncident(issue.id)),
        secondaryAction:
          !busy && !disabled
            ? {
                label: 'Triage',
                onSelect: run(() => onRunPrompt(prompt))
              }
            : undefined
      }
    })

    const investigationItems: CommandItem[] = investigations.map((inv) => ({
      id: `investigation:${inv.id}`,
      group: 'Saved runs',
      title: inv.title,
      subtitle: [
        inv.sentryIssue,
        inv.repo,
        `${inv.messageCount} ${inv.messageCount === 1 ? 'message' : 'messages'}`
      ]
        .filter(Boolean)
        .join(' · '),
      keywords: `investigation history ${inv.title} ${inv.sentryIssue ?? ''} ${inv.repo ?? ''}`,
      icon: <History className="size-4 text-on-surface-variant" aria-hidden />,
      badge: inv.sentryIssue ? { label: inv.sentryIssue, tone: 'neutral' } : undefined,
      onSelect: run(() => onSelectInvestigation(inv.id))
    }))

    return [...actions, ...nav, ...playbookItems, ...incidentItems, ...investigationItems]
  }, [
    busy,
    canExport,
    disabled,
    incidents,
    investigations,
    onCheckWatchdog,
    onClose,
    onExportPostmortem,
    onInspectIncident,
    onNavigate,
    onNewChat,
    onRunPrompt,
    onSelectInvestigation,
    onToggleTheme,
    playbooks,
    theme
  ])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allItems
    const terms = q.split(/\s+/).filter(Boolean)
    return allItems.filter((item) => {
      const haystack =
        `${item.title} ${item.subtitle ?? ''} ${item.group} ${item.keywords ?? ''}`.toLowerCase()
      return terms.every((term) => haystack.includes(term))
    })
  }, [allItems, query])

  const safeIndex = filtered.length === 0 ? -1 : Math.min(activeIndex, filtered.length - 1)

  useEffect(() => {
    if (!open || safeIndex < 0) return
    const activeId = filtered[safeIndex]?.id
    if (!activeId) return
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-command-id="${CSS.escape(activeId)}"]`
    )
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [open, safeIndex, filtered])

  if (!open) return null

  const groups: Array<{ name: CommandGroup; items: Array<{ item: CommandItem; index: number }> }> =
    []
  filtered.forEach((item, index) => {
    let bucket = groups.find((g) => g.name === item.group)
    if (!bucket) {
      bucket = { name: item.group, items: [] }
      groups.push(bucket)
    }
    bucket.items.push({ item, index })
  })

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (filtered.length > 0) setActiveIndex((prev) => (prev + 1) % filtered.length)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (filtered.length > 0)
        setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length)
      return
    }
    if (e.key === 'Enter' && safeIndex >= 0) {
      e.preventDefault()
      const picked = filtered[safeIndex]
      if (!picked || picked.disabled) return
      if (e.shiftKey && picked.secondaryAction) {
        picked.secondaryAction.onSelect()
      } else {
        picked.onSelect()
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={onKeyDown}
        className="animate-popover-enter flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-[14px] border border-outline-variant bg-surface-lowest shadow-2xl"
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 border-b border-outline-variant px-4 py-3">
          <Search className="size-4 shrink-0 text-on-surface-variant" aria-hidden />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-label="Search commands, playbooks, incidents, and saved runs"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveIndex(0)
            }}
            placeholder="Jump to view, run a playbook, or search Sentry issues…"
            className="min-w-0 flex-1 bg-transparent text-body-md text-on-surface outline-none placeholder:text-on-surface-variant"
          />
          <Kbd keys={['Esc']} />
        </div>

        {/* Grouped Command List */}
        <div
          id="command-palette-list"
          ref={listRef}
          role="listbox"
          aria-label="Command results"
          className="min-h-0 flex-1 overflow-y-auto p-2"
        >
          {groups.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-center">
              <p className="text-title-md text-on-surface">No matching commands</p>
              <p className="text-body-sm text-on-surface-variant">
                Try searching for a view, playbook name, or Sentry issue ID.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {groups.map(({ name, items }) => (
                <div key={name} className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between px-2.5 py-1">
                    <span className="text-label-sm font-medium text-on-surface-variant">
                      {name}
                    </span>
                    {name === 'Active incidents' && loadingIncidents && (
                      <span className="text-label-sm text-on-surface-variant">Loading…</span>
                    )}
                  </div>
                  {items.map(({ item, index }) => {
                    const active = index === safeIndex
                    return (
                      <div
                        key={item.id}
                        data-command-id={item.id}
                        role="option"
                        aria-selected={active}
                        aria-disabled={item.disabled || undefined}
                        onMouseEnter={() => setActiveIndex(index)}
                        className={`flex items-center gap-2 rounded-[9px] px-2.5 py-2 transition-colors duration-100 ${
                          active ? 'bg-surface-container text-on-surface' : 'text-on-surface'
                        } ${item.disabled ? 'opacity-45' : ''}`}
                      >
                        <button
                          type="button"
                          disabled={item.disabled}
                          onClick={item.onSelect}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none"
                        >
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-outline-variant bg-surface-low">
                            {item.icon}
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-label-lg text-on-surface">
                              {item.title}
                            </span>
                            {item.subtitle && (
                              <span className="truncate text-body-sm text-on-surface-variant">
                                {item.subtitle}
                              </span>
                            )}
                          </span>
                        </button>
                        {item.badge && (
                          <Badge tone={item.badge.tone ?? 'neutral'} className="shrink-0">
                            {item.badge.label}
                          </Badge>
                        )}
                        {item.secondaryAction && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              item.secondaryAction?.onSelect()
                            }}
                            className="btn-secondary shrink-0 px-2 py-1 text-xs"
                          >
                            <Zap className="size-3 text-info" aria-hidden />
                            <span>{item.secondaryAction.label}</span>
                          </button>
                        )}
                        {item.shortcut && <Kbd keys={item.shortcut} />}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between gap-3 border-t border-outline-variant bg-surface-low px-4 py-2 text-label-sm text-on-surface-variant">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <Kbd keys={['↑']} />
              <Kbd keys={['↓']} />
              <span>Navigate</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Kbd keys={['Enter']} />
              <span>Run</span>
            </span>
            <span className="hidden items-center gap-1.5 sm:inline-flex">
              <Kbd keys={['Shift', 'Enter']} />
              <span>Quick triage</span>
            </span>
          </div>
          <span className="tabular-nums">{filtered.length} items</span>
        </div>
      </div>
    </div>
  )
}
