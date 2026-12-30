/** The agent's live status, derived from the transcript and runtime readiness (pure, easy to test). */
import type { Settings } from '../../../shared/ipc-contract'
import { isBusy, type Transcript } from './transcript'

export interface AgentReadiness {
  configError: string | null
  settings: Pick<Settings, 'llmProvider' | 'geminiApiKeySet' | 'usage'> | null
}

export type AgentStatus =
  | { kind: 'idle' }
  | { kind: 'unavailable' }
  | { kind: 'needs_key'; provider: string }
  | { kind: 'limit_reached' }
  | { kind: 'thinking' }
  | { kind: 'replying' }
  | { kind: 'tool'; name: string }
  | { kind: 'awaiting'; name: string }

export function agentStatus(t: Transcript, readiness?: AgentReadiness): AgentStatus {
  if (isBusy(t)) {
    const reply = t.messages.at(-1)
    const awaiting = reply?.tools.find((tool) => tool.status.kind === 'awaiting')
    if (awaiting) return { kind: 'awaiting', name: awaiting.name }
    const running = reply?.tools.find(
      (tool) =>
        tool.status.kind === 'running' || (tool.status.kind === 'answered' && tool.status.approved)
    )
    if (running) return { kind: 'tool', name: running.name }
    return reply?.text ? { kind: 'replying' } : { kind: 'thinking' }
  }

  if (readiness?.configError) return { kind: 'unavailable' }

  const s = readiness?.settings
  if (s) {
    if (s.llmProvider === 'gemini' && !s.geminiApiKeySet) {
      return { kind: 'needs_key', provider: 'Gemini' }
    }
    if (s.usage.limit !== null && s.usage.tokensToday >= s.usage.limit) {
      return { kind: 'limit_reached' }
    }
  }

  return { kind: 'idle' }
}
