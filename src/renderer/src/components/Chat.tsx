import {
  ArrowUp,
  BookOpen,
  ChevronDown,
  EyeOff,
  GitBranch,
  Hash,
  History,
  LoaderCircle,
  Mic,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  AgentApi,
  Decision,
  InvestigationSummary,
  TriagePlaybook
} from '../../../shared/ipc-contract'
import type { Chat as ChatState } from '../state/useChat'
import { isBusy, type ChatMessage } from '../state/transcript'
import { useVoiceInput } from '../state/useVoiceInput'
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
  agent,
  chat,
  disabled,
  geminiKeySet = false,
  investigations = [],
  playbooks = [],
  onSelectInvestigation,
  onDeleteInvestigation,
  onNewInvestigation
}: {
  agent?: AgentApi
  chat: ChatState
  disabled: boolean
  geminiKeySet?: boolean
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
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-surface">
      <div
        aria-hidden
        className="splash-grid pointer-events-none absolute inset-0 opacity-85 dark:opacity-65"
      />
      {investigations.length > 0 && onSelectInvestigation && (
        <div className="relative z-10">
          <InvestigationSwitcher
            items={investigations}
            activeId={conversationId}
            busy={busy}
            onSelect={onSelectInvestigation}
            onDelete={onDeleteInvestigation}
            onNew={onNewInvestigation}
          />
        </div>
      )}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="relative z-10 min-h-0 flex-1 overflow-y-auto"
      >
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
      <div className="relative z-10">
        <Composer
          agent={agent}
          geminiKeySet={geminiKeySet}
          busy={busy}
          disabled={disabled}
          onSend={send}
          onStop={chat.stop}
        />
      </div>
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

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

function Composer({
  agent,
  geminiKeySet,
  busy,
  disabled,
  onSend,
  onStop
}: {
  agent?: AgentApi
  geminiKeySet: boolean
  busy: boolean
  disabled: boolean
  onSend: (text: string) => boolean
  onStop: () => void
}): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const appendTranscript = useCallback((spoken: string) => {
    setDraft((prev) => {
      const trimmed = prev.trimEnd()
      return trimmed ? `${trimmed} ${spoken}` : spoken
    })
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  const voice = useVoiceInput({
    agent,
    geminiKeySet,
    onTranscript: appendTranscript
  })

  const displayValue = voice.interimText
    ? draft.trimEnd()
      ? `${draft.trimEnd()} ${voice.interimText}`
      : voice.interimText
    : draft

  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [displayValue])

  const submit = (): void => {
    if (voice.status === 'listening') voice.stop()
    if (onSend(displayValue)) setDraft('')
  }
  const hasDraft = displayValue.trim().length > 0
  const listening = voice.status === 'listening'
  const transcribing = voice.status === 'transcribing'

  return (
    <div className="pointer-events-none px-5 pt-2 pb-5">
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) inputRef.current?.focus()
        }}
        className={`pointer-events-auto mx-auto flex max-w-3xl cursor-text flex-col rounded-[18px] border bg-surface-lowest/95 shadow-[0_6px_24px_rgba(15,23,42,0.06),0_1px_2px_rgba(15,23,42,0.04)] backdrop-blur-md transition-[border-color,box-shadow] duration-150 ease-out focus-within:border-outline focus-within:ring-2 focus-within:ring-primary/15 dark:shadow-[0_10px_32px_rgba(0,0,0,0.45),0_0_0_1px_rgba(255,255,255,0.04)] ${
          listening ? 'border-error/45 ring-2 ring-error/15' : 'border-outline-variant'
        }`}
      >
        <textarea
          aria-label="Message"
          ref={inputRef}
          rows={1}
          value={displayValue}
          disabled={disabled}
          placeholder={
            listening
              ? 'Listening… speak your incident query'
              : transcribing
                ? 'Transcribing voice…'
                : busy
                  ? 'Investigating…'
                  : 'Ask anything, paste an error, or triage a Sentry / Slack / Linear issue…'
          }
          onChange={(e) => {
            if (voice.error) voice.clearError()
            setDraft(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && listening) {
              e.preventDefault()
              e.stopPropagation()
              voice.stop()
              return
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          className="max-h-48 min-h-[46px] w-full resize-none overflow-y-auto bg-transparent px-4 pt-3.5 pb-1.5 text-[14.5px] leading-[22px] text-on-surface outline-none placeholder:text-on-surface-variant/75 disabled:opacity-50"
        />

        <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-2.5">
          <span className="flex min-w-0 items-center gap-2 pl-1 text-[11.5px] text-on-surface-variant/70 select-none">
            {listening ? (
              <>
                <span className="size-2 shrink-0 animate-pulse rounded-full bg-error" aria-hidden />
                <span className="truncate font-medium text-error tabular-nums">
                  Listening {formatElapsed(voice.elapsedSeconds)} · Click mic to finish
                </span>
              </>
            ) : transcribing ? (
              <span className="truncate text-info">Transcribing voice…</span>
            ) : voice.error ? (
              <span role="alert" className="truncate text-error">
                {voice.error}
              </span>
            ) : busy ? (
              <span>Esc to stop</span>
            ) : (
              <span>Enter to send · Shift+Enter for new line</span>
            )}
          </span>

          <div className="flex shrink-0 items-center gap-1.5">
            {!busy && (
              <button
                type="button"
                aria-label={
                  listening
                    ? 'Stop voice typing'
                    : transcribing
                      ? 'Transcribing voice'
                      : 'Voice typing'
                }
                aria-pressed={listening}
                title={
                  listening
                    ? 'Stop voice typing (Esc)'
                    : transcribing
                      ? 'Transcribing…'
                      : 'Voice typing'
                }
                disabled={disabled || transcribing}
                onClick={voice.toggle}
                className={`flex size-8 shrink-0 items-center justify-center rounded-full transition-[background-color,color,transform,box-shadow] duration-150 ease-out active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 ${
                  listening
                    ? 'bg-error/15 text-error ring-1 ring-error/40 hover:bg-error/20'
                    : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                }`}
              >
                {transcribing ? (
                  <LoaderCircle className="size-4 animate-spin text-info" aria-hidden />
                ) : (
                  <Mic className={`size-4 ${listening ? 'animate-pulse' : ''}`} aria-hidden />
                )}
              </button>
            )}

            {busy ? (
              <button
                type="button"
                aria-label="Stop"
                title="Stop run (Esc)"
                onClick={onStop}
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-on-surface text-surface-lowest shadow-xs transition-[opacity,transform] duration-150 ease-out hover:opacity-90 active:scale-95"
              >
                <Square className="size-3 fill-current" aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                aria-label="Send"
                title="Send message (Enter)"
                disabled={disabled || !hasDraft || transcribing}
                onClick={submit}
                className={`flex size-8 shrink-0 items-center justify-center rounded-full transition-[background-color,color,opacity,transform,box-shadow] duration-150 ease-out active:scale-95 disabled:cursor-not-allowed disabled:active:scale-100 ${
                  hasDraft && !disabled && !transcribing
                    ? 'bg-primary text-on-primary shadow-xs hover:bg-primary-container'
                    : 'bg-surface-high text-on-surface-variant/55'
                }`}
              >
                <ArrowUp className="size-4 stroke-[2.25]" aria-hidden />
              </button>
            )}
          </div>
        </div>
      </div>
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
