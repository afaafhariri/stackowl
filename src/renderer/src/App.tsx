import { TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { AgentApi, AgentInfo, PostmortemExportMode } from '../../shared/ipc-contract'
import { AgentLogs } from './components/AgentLogs'
import { AgentPanel, type ExportFeedback } from './components/AgentPanel'
import { Chat } from './components/Chat'
import { CommandPalette } from './components/CommandPalette'
import { ConsoleHeader } from './components/ConsoleHeader'
import { Incidents } from './components/Incidents'
import { Rail, type View } from './components/Rail'
import { ResizeHandle } from './components/ResizeHandle'
import { Settings } from './components/Settings'
import { SplashScreen } from './components/SplashScreen'
import { isBusy } from './state/transcript'
import { useActivity } from './state/useActivity'
import { useChat } from './state/useChat'
import { useInvestigations } from './state/useInvestigations'
import { useResizablePane } from './state/useResizablePane'
import { useSettings } from './state/useSettings'
import { useTheme } from './state/useTheme'
import { useWatchdog } from './state/useWatchdog'

/** The mock ignores LLM_MODEL_ID, so it isn't shown for it. */
function modelLabel(provider: string, modelId: string | null): string {
  if (provider === 'mock') return 'mock (offline demo)'
  return modelId ? `${provider} \u00b7 ${modelId}` : provider
}

const DEFAULT_SHOW_SPLASH = import.meta.env.MODE !== 'test'

export default function App({
  agent = window.agent,
  showSplash = DEFAULT_SHOW_SPLASH
}: {
  agent?: AgentApi
  showSplash?: boolean
}): React.JSX.Element {
  const [view, setView] = useState<View>('chat')
  const [info, setInfo] = useState<AgentInfo | null>(null)
  const [splashVisible, setSplashVisible] = useState(showSplash)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [focusedIssueId, setFocusedIssueId] = useState<string | null>(null)
  const { theme, toggleTheme } = useTheme()
  const sidebarPane = useResizablePane({
    storageKey: 'stackowl:pane:sidebar',
    defaultWidth: 240,
    minWidth: 196,
    maxWidth: 360
  })
  const agentPane = useResizablePane({
    storageKey: 'stackowl:pane:agent-panel',
    defaultWidth: 288,
    minWidth: 220,
    maxWidth: 440
  })
  const chat = useChat(agent)
  const settings = useSettings(agent)
  const activity = useActivity(agent)
  const investigations = useInvestigations(agent)
  const watchdog = useWatchdog(agent)
  const { stop, reset } = chat

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((prev) => !prev)
      } else if (e.key === 'Escape') {
        if (paletteOpen) {
          setPaletteOpen(false)
        } else {
          stop()
        }
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        setPaletteOpen(false)
        reset()
        setView('chat')
      } else if (mod && e.key.toLowerCase() === 'i') {
        e.preventDefault()
        setPaletteOpen(false)
        setView('incidents')
      } else if (mod && e.key.toLowerCase() === 'l') {
        e.preventDefault()
        setPaletteOpen(false)
        setView('logs')
      } else if (mod && e.key === ',') {
        e.preventDefault()
        setPaletteOpen(false)
        setView('settings')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stop, reset, paletteOpen])

  useEffect(
    () =>
      agent.onOpenIncident?.((issueId) => {
        setFocusedIssueId(issueId)
        setView('incidents')
        if (issueId) void watchdog.markRead(issueId)
      }),
    [agent, watchdog]
  )

  useEffect(() => {
    void agent.info().then((result) => result.ok && setInfo(result.value))
  }, [agent])

  // Keep today's token count and saved investigations current after runs finish.
  const { refresh } = settings
  const { refresh: refreshInvestigations } = investigations
  useEffect(
    () =>
      agent.onRunEvent(({ event }) => {
        if (event.type === 'usage' || event.type === 'done' || event.type === 'error') {
          void refresh()
        }
        if (event.type === 'done') {
          void refreshInvestigations()
        }
      }),
    [agent, refresh, refreshInvestigations]
  )

  const handleSelectInvestigation = useCallback(
    (id: string) => {
      void agent.getInvestigation(id).then((result) => {
        if (result.ok && result.value) {
          chat.load(result.value)
          setView('chat')
        }
      })
    },
    [agent, chat]
  )

  const handleDeleteInvestigation = useCallback(
    (id: string) => {
      void investigations.remove(id).then((removed) => {
        if (removed && chat.conversationId === id) chat.reset()
      })
    },
    [investigations, chat]
  )

  const handleExportPostmortem = useCallback(
    async (mode: PostmortemExportMode): Promise<ExportFeedback> => {
      if (!chat.conversationId) {
        return { ok: false, message: 'No investigation to export.' }
      }
      const result = await agent.exportPostmortem(chat.conversationId, mode)
      if (!result.ok) {
        return { ok: false, message: result.error.message }
      }
      if (mode === 'markdown') {
        try {
          await navigator.clipboard?.writeText(result.value.markdown)
          return { ok: true, message: `Copied ${result.value.filename}` }
        } catch {
          return { ok: false, message: 'Could not access clipboard.' }
        }
      }
      return result.value.saved
        ? { ok: true, message: `Saved ${result.value.filename}` }
        : { ok: true, message: 'Export cancelled' }
    },
    [agent, chat.conversationId]
  )

  const configError = info?.configError ?? null
  const s = settings.settings
  const model = s ? modelLabel(s.llmProvider, s.llmModelId) : null
  const workspaceName =
    s?.sentryOrg || (s?.llmProvider === 'mock' ? 'acme-shop' : 'local-workspace')
  const canExport =
    configError === null &&
    chat.conversationId !== null &&
    chat.transcript.messages.length > 0 &&
    !isBusy(chat.transcript)

  const dismissSplash = useCallback(() => setSplashVisible(false), [])

  return (
    <div className="flex h-full bg-surface text-on-surface">
      {splashVisible && (
        <SplashScreen
          ready={info !== null}
          version={info?.version ?? null}
          onDone={dismissSplash}
        />
      )}
      <Rail
        view={view}
        onChange={setView}
        onNewChat={() => {
          chat.reset()
          setView('chat')
        }}
        newChatDisabled={isBusy(chat.transcript)}
        configError={configError}
        settings={s}
        investigationsCount={investigations.items.length}
        activityCount={activity.length}
        unreadAlertsCount={watchdog.status.unreadCount}
        theme={theme}
        onToggleTheme={toggleTheme}
        width={sidebarPane.width}
      />

      <ResizeHandle
        ariaLabel="Resize sidebar"
        value={sidebarPane.width}
        min={sidebarPane.minWidth}
        max={sidebarPane.maxWidth}
        side="right"
        onResize={sidebarPane.resize}
        onReset={sidebarPane.reset}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <ConsoleHeader
          view={view}
          workspaceName={workspaceName}
          onOpenCommandPalette={() => setPaletteOpen(true)}
        />

        {configError && (
          <div
            role="alert"
            className="flex items-center gap-2 border-b border-error/30 bg-error-container px-6 py-2.5 text-body-sm text-on-error-container"
          >
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            <span>Agent unavailable: {configError}</span>
          </div>
        )}

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div key={view} className="animate-view-enter flex min-h-0 min-w-0 flex-1 flex-col">
            {view === 'incidents' ? (
              <Incidents
                agent={agent}
                busy={isBusy(chat.transcript)}
                disabled={configError !== null}
                investigations={investigations.items}
                playbooks={s?.playbooks ?? []}
                watchdog={watchdog}
                selectedIssueId={focusedIssueId}
                onSelectIssue={setFocusedIssueId}
                onInvestigate={(prompt) => {
                  if (chat.startNew(prompt)) setView('chat')
                }}
                onSelectInvestigation={handleSelectInvestigation}
                onOpenSettings={() => setView('settings')}
              />
            ) : view === 'logs' ? (
              <AgentLogs
                activity={activity}
                investigations={investigations.items}
                onOpenInvestigation={handleSelectInvestigation}
              />
            ) : view === 'chat' ? (
              <Chat
                chat={chat}
                disabled={configError !== null}
                investigations={investigations.items}
                playbooks={s?.playbooks ?? []}
                onSelectInvestigation={handleSelectInvestigation}
                onDeleteInvestigation={handleDeleteInvestigation}
                onNewInvestigation={() => chat.reset()}
              />
            ) : (
              <Settings state={settings} watchdog={watchdog} />
            )}
          </div>
        </main>
      </div>

      <ResizeHandle
        ariaLabel="Resize agent panel"
        value={agentPane.width}
        min={agentPane.minWidth}
        max={agentPane.maxWidth}
        side="left"
        onResize={agentPane.resize}
        onReset={agentPane.reset}
        className="hidden lg:block"
      />

      <AgentPanel
        transcript={chat.transcript}
        readiness={{ configError, settings: s }}
        model={model}
        usage={s?.usage ?? null}
        activity={activity}
        canExport={canExport}
        onExportPostmortem={handleExportPostmortem}
        onOpenLogs={() => setView('logs')}
        onOpenSettings={() => setView('settings')}
        version={info?.version ?? null}
        width={agentPane.width}
      />

      {paletteOpen && (
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          agent={agent}
          theme={theme}
          busy={isBusy(chat.transcript)}
          disabled={configError !== null}
          canExport={canExport}
          playbooks={s?.playbooks ?? []}
          investigations={investigations.items}
          onNavigate={setView}
          onNewChat={() => {
            chat.reset()
            setView('chat')
          }}
          onToggleTheme={toggleTheme}
          onRunPrompt={(prompt) => {
            if (chat.startNew(prompt)) setView('chat')
          }}
          onSelectInvestigation={handleSelectInvestigation}
          onInspectIncident={(issueId) => {
            setFocusedIssueId(issueId)
            setView('incidents')
          }}
          onExportPostmortem={(mode) => {
            void handleExportPostmortem(mode)
          }}
          onCheckWatchdog={() => {
            void watchdog.checkNow()
          }}
        />
      )}
    </div>
  )
}
