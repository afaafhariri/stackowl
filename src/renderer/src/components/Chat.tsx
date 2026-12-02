import {
  ArrowUp,
  ChevronDown,
  EyeOff,
  GitBranch,
  History,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Decision, InvestigationSummary } from '../../../shared/ipc-contract'
import type { Chat as ChatState } from '../state/useChat'
import { isBusy, type ChatMessage } from '../state/transcript'
import { Markdown } from './Markdown'
import { ApprovalCard, ToolCard } from './ToolCards'

const SUGGESTIONS = [
  { text: 'Triage top unresolved Sentry error', icon: ShieldAlert },
  { text: 'Check failing deploys in my repo', icon: GitBranch },
  { text: 'Run offline incident demo', icon: Play }
]

export function Chat({
  chat,
  disabled,
  investigations = [],
  onSelectInvestigation,
  onDeleteInvestigation,
  onNewInvestigation
}: {
  chat: ChatState
  disabled: boolean
  investigations?: InvestigationSummary[]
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
    <div className="flex min-h-0 flex-1 flex-col">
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
          <EmptyState onPick={(text) => send(text)} disabled={disabled} />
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
      <Composer busy={busy} disabled={disabled} onSend={send} onStop={chat.stop} />
    </div>
  )
}

function EmptyState({
  onPick,
  disabled
}: {
  onPick: (text: string) => void
  disabled: boolean
}): React.JSX.Element {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 px-6 text-center">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">StackOwl Incident Triage</h1>
        <p className="mt-2 text-sm text-muted">
          Investigate Sentry errors, correlate GitHub commits and PRs, and draft fixes. Secrets are
          redacted automatically and every external write waits for your approval.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {SUGGESTIONS.map(({ text, icon: Icon }) => (
          <button
            key={text}
            type="button"
            className="chip"
            disabled={disabled}
            onClick={() => onPick(text)}
          >
            <Icon className="size-4 text-muted" aria-hidden />
            {text}
          </button>
        ))}
      </div>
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
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-accent px-4 py-2.5 whitespace-pre-wrap text-white">
          {message.text}
        </div>
      </div>
    )
  }
  const thinking = live && !message.text && message.tools.every((t) => t.status.kind === 'finished')
  return (
    <div className="flex flex-col gap-3" data-testid="assistant-message">
      {message.hidden?.map((hidden) => (
        <div
          key={hidden.id}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-warn/30 bg-warn/10 px-3 py-1.5 text-xs text-warn"
        >
          <span className="inline-flex items-center gap-1 font-medium">
            <EyeOff className="size-3.5 shrink-0" aria-hidden />
            Redacted Secrets
          </span>
          <span className="text-ink/85">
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
        <div className="flex items-center gap-1 text-muted" aria-label="Thinking">
          <span className="dot" />
          <span className="dot [animation-delay:150ms]" />
          <span className="dot [animation-delay:300ms]" />
        </div>
      )}
      {message.ended === 'cancelled' && <p className="text-xs text-muted">Stopped.</p>}
      {message.ended === 'token_limit' && (
        <p className="text-xs text-warn">
          Stopped at today&apos;s token limit. Raise it in Settings to continue.
        </p>
      )}
      {message.ended === 'max_steps' && (
        <p className="text-xs text-muted">Stopped after the step limit.</p>
      )}
      {message.error && <p className="text-sm text-danger">{message.error}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="flex w-fit items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          <RotateCcw className="size-3.5" aria-hidden />
          Try again
        </button>
      )}
    </div>
  )
}

function Composer({
  busy,
  disabled,
  onSend,
  onStop
}: {
  busy: boolean
  disabled: boolean
  onSend: (text: string) => boolean
  onStop: () => void
}): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [draft])
  const submit = (): void => {
    if (onSend(draft)) setDraft('')
  }
  return (
    <div className="px-6 pb-5">
      <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-line bg-card px-3 py-2 focus-within:border-accent/60">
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
          className="max-h-48 min-h-9 flex-1 resize-none overflow-y-auto bg-transparent px-1 py-1.5 text-[15px] outline-none placeholder:text-muted"
        />
        {busy ? (
          <button
            type="button"
            aria-label="Stop"
            className="icon-btn bg-ink text-page"
            onClick={onStop}
          >
            <Square className="size-3.5 fill-current" aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Send"
            className="icon-btn bg-accent text-white disabled:opacity-40"
            disabled={disabled || !draft.trim()}
            onClick={submit}
          >
            <ArrowUp className="size-4" aria-hidden />
          </button>
        )}
      </div>
      <p className="mt-2 text-center text-xs text-muted">
        Enter to send · Shift+Enter for a new line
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
      className="relative flex items-center justify-between gap-2 border-b border-line bg-panel/60 px-4 py-2"
    >
      <button
        type="button"
        aria-label="Switch investigation"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((prev) => !prev)}
        className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-ink transition-colors hover:bg-hover disabled:opacity-50"
      >
        <History className="size-3.5 shrink-0 text-muted" aria-hidden />
        <span className="truncate font-medium">
          {active ? active.title : `Saved investigations (${items.length})`}
        </span>
        {active?.sentryIssue && (
          <span className="shrink-0 rounded bg-card px-1.5 py-0.5 font-mono text-[11px] text-muted">
            {active.sentryIssue}
          </span>
        )}
        <ChevronDown
          className={`size-3.5 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>

      {active && active.redactedCount > 0 && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-[11px] text-warn">
          <EyeOff className="size-3" aria-hidden />
          {active.redactedCount} redacted
        </span>
      )}

      {open && (
        <div
          role="region"
          aria-label="Saved investigations"
          className="absolute top-full left-4 z-20 mt-1 w-96 max-w-[calc(100%-2rem)] overflow-hidden rounded-xl border border-line bg-panel shadow-xl"
        >
          {onNew && (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onNew()
              }}
              className="flex w-full items-center gap-2 border-b border-line px-3 py-2 text-left text-xs font-medium text-accent transition-colors hover:bg-hover"
            >
              <Plus className="size-3.5" aria-hidden />
              New investigation
            </button>
          )}
          <ul className="max-h-72 divide-y divide-line overflow-y-auto">
            {items.map((item) => {
              const selected = item.id === activeId
              return (
                <li
                  key={item.id}
                  className={`flex items-start gap-2 px-3 py-2 transition-colors ${
                    selected ? 'bg-accent-soft/60' : 'hover:bg-hover'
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
                    <div className="truncate text-xs font-medium text-ink">{item.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                      {item.sentryIssue && (
                        <span className="rounded bg-card px-1.5 py-0.5 font-mono">
                          {item.sentryIssue}
                        </span>
                      )}
                      {item.repo && <span className="truncate font-mono">{item.repo}</span>}
                      {item.redactedCount > 0 && (
                        <span className="text-warn">{item.redactedCount} redacted</span>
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
                      className="rounded p-1 text-muted transition-colors hover:bg-card hover:text-danger"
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
