import {
  ArrowUp,
  BookOpen,
  ChevronDown,
  EyeOff,
  GitBranch,
  Hash,
  History,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Decision, InvestigationSummary, TriagePlaybook } from '../../../shared/ipc-contract'
import type { Chat as ChatState } from '../state/useChat'
import { isBusy, type ChatMessage } from '../state/transcript'
import { StackOwlEmblem } from './BrandMark'
import { Markdown } from './Markdown'
import { ApprovalCard, ToolCard } from './ToolCards'
import { Badge } from './ui/badge'
import { ThinkingLoader } from './ui/thinking-loader'

const SUGGESTIONS = [
  { text: 'Triage top unresolved Sentry error', icon: ShieldAlert, iconTone: 'text-error' },
  { text: 'Check failing deploys in my repo', icon: GitBranch, iconTone: 'text-purple' },
  { text: 'Check #incidents on Slack', icon: Hash, iconTone: 'text-purple' },
  { text: 'Run offline incident demo', icon: Play, iconTone: 'text-info' }
]

export function Chat({
  chat,
  disabled,
  investigations = [],
  playbooks = [],
  onSelectInvestigation,
  onDeleteInvestigation,
  onNewInvestigation
}: {
  chat: ChatState
  disabled: boolean
  investigations?: InvestigationSummary[]
  playbooks?: TriagePlaybook[]
  onSelectInvestigation?: (id: string) => void
  onDeleteInvestigation?: (id: string) => void
  onNewInvestigation?: () => void
}): React.JSX.Element {
  const { transcript, conversationId } = chat
  const busy = isBusy(transcript)
  const bottomRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const atBottomRef = useRef(true)
  const onScroll = (): void => {
    const el = scrollRef.current
    if (el) atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }
  const send = (text: string): boolean => {
    atBottomRef.current = true
    return chat.send(text)
  }

  const last = transcript.messages.at(-1)
  const prev = transcript.messages.at(-2)
  const retryText =
    !busy &&
    !disabled &&
    last?.role === 'assistant' &&
    prev?.role === 'user' &&
    (Boolean(last.error) || last.ended === 'cancelled' || last.ended === 'token_limit')
      ? prev.text
      : null

  useEffect(() => {
    if (atBottomRef.current) bottomRef.current?.scrollIntoView?.({ block: 'end' })
  }, [transcript])

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface">
      {investigations.length > 0 && onSelectInvestigation && (
        <InvestigationSwitcher
          items={investigations}
          activeId={conversationId}
          busy={busy}
          onSelect={onSelectInvestigation}
          onDelete={onDeleteInvestigation}
          onNew={onNewInvestigation}
        />
      )}
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        {transcript.messages.length === 0 ? (
          <EmptyState onPick={(text) => send(text)} playbooks={playbooks} disabled={disabled} />
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8">
            {transcript.messages.map((message, i) => (
              <Message
                key={message.id}
                message={message}
                live={busy && i === transcript.messages.length - 1}
                onAnswer={chat.answer}
                onRetry={
                  retryText !== null && i === transcript.messages.length - 1
                    ? () => send(retryText)
                    : undefined
                }
              />
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>
      <Composer
        busy={busy}
        disabled={disabled}
        playbooks={playbooks}
        onSend={send}
        onStop={chat.stop}
      />
    </div>
  )
}

function EmptyState({
  onPick,
  playbooks,
  disabled
}: {
  onPick: (text: string) => void
  playbooks: TriagePlaybook[]
  disabled: boolean
}): React.JSX.Element {
  return (
    <div className="animate-panel-enter flex min-h-full flex-col items-center justify-center gap-6 px-6 py-8 text-center">
      <div className="flex max-w-lg flex-col items-center">
        <div className="mb-4 [--on-primary:#fafafa] [--primary:#18181b] dark:[--on-primary:#fafafa] dark:[--primary:#27272e]">
          <StackOwlEmblem className="size-14 transition-transform duration-200 ease-out hover:scale-[1.04]" />
        </div>
        <Badge tone="purple" dot className="mb-2.5">
          Local-first triage console
        </Badge>
        <h1 className="text-headline-lg text-on-surface">StackOwl Incident Triage</h1>
        <p className="mt-2 text-body-md text-on-surface-variant">
          Investigate Sentry errors, correlate GitHub commits and PRs, and draft fixes. Secrets are
          redacted automatically and every external write waits for your approval.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2.5">
        {SUGGESTIONS.map(({ text, icon: Icon, iconTone }) => (
          <button
            key={text}
            type="button"
            className="chip"
            disabled={disabled}
            onClick={() => onPick(text)}
          >
            <Icon className={`size-4 ${iconTone}`} aria-hidden />
            <span>{text}</span>
          </button>
        ))}
      </div>
      {playbooks.length > 0 && (
        <div className="flex w-full max-w-2xl flex-col gap-2.5 pt-2 text-left">
          <div className="flex items-center justify-center gap-1.5 text-label-sm font-medium text-on-surface-variant">
            <BookOpen className="size-3.5 text-purple" aria-hidden />
            <span>Triage playbooks</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {playbooks.slice(0, 6).map((pb) => (
              <button
                key={pb.id}
                type="button"
                disabled={disabled}
                onClick={() => onPick(pb.prompt)}
                className="interactive-card flex flex-col gap-1.5 rounded-[10px] border border-outline-variant bg-surface-lowest p-3.5 text-left hover:border-outline hover:bg-surface-container/40 disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-label-lg text-on-surface">{pb.name}</span>
                  <Badge tone="purple" className="shrink-0">
                    {pb.tag}
                  </Badge>
                </div>
                {pb.description && (
                  <p className="line-clamp-2 text-body-sm text-on-surface-variant">
                    {pb.description}
                  </p>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Message({
  message,
  live,
  onAnswer,
  onRetry
}: {
  message: ChatMessage
  live: boolean
  onAnswer: (toolCallId: string, decision: Decision) => void
  onRetry?: () => void
}): React.JSX.Element {
  if (message.role === 'user') {
    return (
      <div className="animate-message-enter flex justify-end">
        <div className="max-w-[82%] rounded-[14px] rounded-br-[4px] bg-primary px-4 py-2.5 text-body-md whitespace-pre-wrap text-on-primary shadow-xs">
          {message.text}
        </div>
      </div>
    )
  }
  const thinking = live && !message.text && message.tools.every((t) => t.status.kind === 'finished')
  return (
    <div className="animate-message-enter flex flex-col gap-3" data-testid="assistant-message">
      {message.hidden?.map((hidden) => (
        <div
          key={hidden.id}
          className="flex flex-wrap items-center gap-2 rounded-[8px] border border-warning/30 bg-warning-container px-3 py-2 text-body-sm text-on-warning-container"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <EyeOff className="size-3.5 shrink-0" aria-hidden />
            Redacted Secrets
          </span>
          <span>
            Hidden from the model: {hidden.labels.join(', ')}{' '}
            {hidden.source === 'message' ? (
              'in your message'
            ) : (
              <>
                in <span className="font-mono">{hidden.toolName}</span>&apos;s result
              </>
            )}
          </span>
        </div>
      ))}
      {message.tools.map((tool) =>
        tool.status.kind === 'awaiting' ? (
          <ApprovalCard
            key={tool.id}
            tool={tool}
            description={tool.status.description}
            scopes={tool.status.scopes}
            untrustedSources={tool.status.untrustedSources}
            onAnswer={(decision) => onAnswer(tool.id, decision)}
          />
        ) : (
          <ToolCard key={tool.id} tool={tool} />
        )
      )}
      {message.text && <Markdown text={message.text} />}
      {thinking && (
        <div aria-label="Thinking" className="w-fit">
          <ThinkingLoader
            size="sm"
            variant="pill"
            phases={['Thinking', 'Correlating stack trace', 'Checking context']}
          />
        </div>
      )}
      {message.ended === 'cancelled' && (
        <p className="text-label-sm text-on-surface-variant">Stopped.</p>
      )}
      {message.ended === 'token_limit' && (
        <p className="text-label-sm text-warning">
          Stopped at today&apos;s token limit. Raise it in Settings to continue.
        </p>
      )}
      {message.ended === 'max_steps' && (
        <p className="text-label-sm text-on-surface-variant">Stopped after the step limit.</p>
      )}
      {message.error && (
        <p className="rounded-[8px] border border-error/30 bg-error-container px-3 py-2 text-body-sm text-on-error-container">
          {message.error}
        </p>
      )}
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-secondary w-fit px-3 py-1.5 text-xs">
          <RotateCcw className="size-3.5" aria-hidden />
          <span>Try again</span>
        </button>
      )}
    </div>
  )
}

function Composer({
  busy,
  disabled,
  playbooks,
  onSend,
  onStop
}: {
  busy: boolean
  disabled: boolean
  playbooks: TriagePlaybook[]
  onSend: (text: string) => boolean
  onStop: () => void
}): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const [playbooksOpen, setPlaybooksOpen] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [draft])
  useEffect(() => {
    if (!playbooksOpen) return
    const onPointerDown = (event: MouseEvent): void => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setPlaybooksOpen(false)
      }
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPlaybooksOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [playbooksOpen])
  const submit = (): void => {
    if (onSend(draft)) setDraft('')
  }
  return (
    <div className="border-t border-outline-variant bg-surface-lowest px-6 py-4">
      <div
        ref={popoverRef}
        className="relative mx-auto flex max-w-3xl items-end gap-2 rounded-[8px] border border-outline-variant bg-surface p-2 transition-colors duration-100 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary"
      >
        {playbooks.length > 0 && (
          <button
            type="button"
            aria-label="Insert playbook"
            aria-expanded={playbooksOpen}
            title="Insert a triage playbook"
            disabled={disabled || busy}
            onClick={() => setPlaybooksOpen((prev) => !prev)}
            className="btn-icon size-9 shrink-0"
          >
            <BookOpen className="size-4 text-purple" aria-hidden />
          </button>
        )}
        {playbooksOpen && (
          <div
            role="menu"
            aria-label="Triage playbooks"
            className="animate-popover-enter absolute bottom-full left-0 z-20 mb-2 w-80 max-w-[calc(100vw-3rem)] overflow-hidden rounded-[10px] border border-outline-variant bg-surface-lowest shadow-lg"
          >
            <div className="border-b border-outline-variant bg-surface-low px-3 py-2 text-label-sm font-medium text-on-surface-variant">
              Launch a triage playbook
            </div>
            <ul className="max-h-64 divide-y divide-outline-variant overflow-y-auto">
              {playbooks.map((pb) => (
                <li key={pb.id}>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlaybooksOpen(false)
                      if (onSend(pb.prompt)) setDraft('')
                    }}
                    className="flex w-full flex-col gap-0.5 px-3 py-2.5 text-left transition-colors hover:bg-surface-low"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-label-lg text-on-surface">{pb.name}</span>
                      <Badge tone="purple" className="shrink-0">
                        {pb.tag}
                      </Badge>
                    </div>
                    {pb.description && (
                      <span className="line-clamp-1 text-body-sm text-on-surface-variant">
                        {pb.description}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <textarea
          aria-label="Message"
          ref={inputRef}
          rows={1}
          value={draft}
          disabled={disabled}
          placeholder={
            busy ? 'Investigating…' : 'Paste an error, Sentry issue, or ask about GitHub…'
          }
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          className="max-h-48 min-h-9 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-1.5 text-body-md text-on-surface outline-none placeholder:text-on-surface-variant"
        />
        {busy ? (
          <button
            type="button"
            aria-label="Stop"
            className="icon-btn bg-primary text-on-primary hover:opacity-90"
            onClick={onStop}
          >
            <Square className="size-3.5 fill-current" aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Send"
            className="icon-btn bg-primary text-on-primary hover:opacity-90 disabled:opacity-40"
            disabled={disabled || !draft.trim()}
            onClick={submit}
          >
            <ArrowUp className="size-4" aria-hidden />
          </button>
        )}
      </div>
      <p className="mt-2 text-center text-label-sm text-on-surface-variant">
        Enter to send · Shift+Enter for a new line · Esc to stop
      </p>
    </div>
  )
}

function InvestigationSwitcher({
  items,
  activeId,
  busy,
  onSelect,
  onDelete,
  onNew
}: {
  items: InvestigationSummary[]
  activeId: string | null
  busy: boolean
  onSelect: (id: string) => void
  onDelete?: (id: string) => void
  onNew?: () => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const active = items.find((item) => item.id === activeId)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div
      ref={containerRef}
      className="relative flex items-center justify-between gap-2 border-b border-outline-variant bg-surface-low px-6 py-2"
    >
      <button
        type="button"
        aria-label="Switch investigation"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((prev) => !prev)}
        className="flex min-w-0 items-center gap-2 rounded-[6px] border border-outline-variant bg-surface-lowest px-2.5 py-1.5 text-left text-label-sm text-on-surface transition-colors duration-100 hover:bg-surface-container disabled:opacity-50"
      >
        <History className="size-3.5 shrink-0 text-on-surface-variant" aria-hidden />
        <span className="truncate font-medium">
          {active ? active.title : `Saved investigations (${items.length})`}
        </span>
        {active?.sentryIssue && (
          <span className="shrink-0 rounded-[4px] bg-surface-low px-1.5 py-0.5 text-mono-sm text-on-surface-variant">
            {active.sentryIssue}
          </span>
        )}
        <ChevronDown
          className={`size-3.5 shrink-0 text-on-surface-variant transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>

      {active && active.redactedCount > 0 && (
        <Badge tone="warning" icon={<EyeOff className="size-3" aria-hidden />}>
          {active.redactedCount} redacted
        </Badge>
      )}

      {open && (
        <div
          role="region"
          aria-label="Saved investigations"
          className="animate-popover-enter absolute top-full left-6 z-20 mt-1.5 w-96 max-w-[calc(100%-3rem)] overflow-hidden rounded-[8px] border border-outline-variant bg-surface-lowest shadow-md"
        >
          {onNew && (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onNew()
              }}
              className="flex w-full items-center gap-2 border-b border-outline-variant px-3 py-2.5 text-left text-label-lg text-on-surface transition-colors hover:bg-surface-low"
            >
              <Plus className="size-3.5" aria-hidden />
              <span>New investigation</span>
            </button>
          )}
          <ul className="max-h-72 divide-y divide-outline-variant overflow-y-auto">
            {items.map((item) => {
              const selected = item.id === activeId
              return (
                <li
                  key={item.id}
                  className={`flex items-start gap-2 px-3 py-2.5 transition-colors ${
                    selected ? 'bg-surface-low' : 'hover:bg-surface-low/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false)
                      onSelect(item.id)
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-label-lg text-on-surface">{item.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-label-sm text-on-surface-variant tabular-nums">
                      {item.sentryIssue && (
                        <span className="rounded-[4px] border border-outline-variant bg-surface-lowest px-1.5 py-0.5 font-mono text-[11px]">
                          {item.sentryIssue}
                        </span>
                      )}
                      {item.repo && <span className="truncate font-mono">{item.repo}</span>}
                      {item.redactedCount > 0 && (
                        <span className="text-warning">{item.redactedCount} redacted</span>
                      )}
                      <span>
                        {new Date(item.updatedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric'
                        })}
                      </span>
                    </div>
                  </button>
                  {onDelete && (
                    <button
                      type="button"
                      aria-label={`Delete investigation ${item.title}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onDelete(item.id)
                      }}
                      className="rounded-[6px] p-1.5 text-on-surface-variant transition-colors hover:bg-error-container hover:text-on-error-container"
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
