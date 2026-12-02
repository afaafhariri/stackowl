import { TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { AgentApi, AgentInfo, PostmortemExportMode } from '../../shared/ipc-contract'
import { AgentPanel, type ExportFeedback } from './components/AgentPanel'
import { Chat } from './components/Chat'
import { Incidents } from './components/Incidents'
import { Rail, type View } from './components/Rail'
import { Settings } from './components/Settings'
import { isBusy } from './state/transcript'
import { useActivity } from './state/useActivity'
import { useChat } from './state/useChat'
import { useInvestigations } from './state/useInvestigations'
import { useSettings } from './state/useSettings'

/** The mock ignores LLM_MODEL_ID, so it isn't shown for it. */
function modelLabel(provider: string, modelId: string | null): string {
  if (provider === 'mock') return 'mock (offline demo)'
  return modelId ? `${provider} \u00b7 ${modelId}` : provider
}

export default function App({ agent = window.agent }: { agent?: AgentApi }): React.JSX.Element {
  const [view, setView] = useState<View>('chat')
  const [info, setInfo] = useState<AgentInfo | null>(null)
  const chat = useChat(agent)
  const settings = useSettings(agent)
  const activity = useActivity(agent)
  const investigations = useInvestigations(agent)
  const { stop, reset } = chat

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.metaKey || e.ctrlKey
      if (e.key === 'Escape') {
        stop()
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        reset()
        setView('chat')
      } else if (mod && e.key.toLowerCase() === 'i') {
        e.preventDefault()
        setView('incidents')
      } else if (mod && e.key === ',') {
        e.preventDefault()
        setView('settings')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stop, reset])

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
  const canExport =
    configError === null &&
    chat.conversationId !== null &&
    chat.transcript.messages.length > 0 &&
    !isBusy(chat.transcript)

  return (
    <div className="flex h-full">
      <Rail
        view={view}
        onChange={setView}
        onNewChat={() => {
          chat.reset()
          setView('chat')
        }}
        newChatDisabled={isBusy(chat.transcript)}
      />
      <main className="flex min-w-0 flex-1 flex-col">
        {configError && (
          <div
            role="alert"
            className="flex items-center gap-2 border-b border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger"
          >
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            Agent unavailable: {configError}
          </div>
        )}
        {view === 'incidents' ? (
          <Incidents
            agent={agent}
            busy={isBusy(chat.transcript)}
            disabled={configError !== null}
            onInvestigate={(prompt) => {
              if (chat.startNew(prompt)) setView('chat')
            }}
            onOpenSettings={() => setView('settings')}
          />
        ) : view === 'chat' ? (
          <Chat
            chat={chat}
            disabled={configError !== null}
            investigations={investigations.items}
            onSelectInvestigation={handleSelectInvestigation}
            onDeleteInvestigation={handleDeleteInvestigation}
            onNewInvestigation={() => chat.reset()}
          />
        ) : (
          <Settings state={settings} version={info?.version ?? null} />
        )}
      </main>
      <AgentPanel
        transcript={chat.transcript}
        model={model}
        usage={s?.usage ?? null}
        activity={activity}
        canExport={canExport}
        onExportPostmortem={handleExportPostmortem}
      />
    </div>
  )
}
