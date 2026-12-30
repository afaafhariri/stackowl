import { describe, expect, it } from 'vitest'
import type { RunEvent } from '../../../shared/ipc-contract'
import { agentStatus } from './activity'
import { initialTranscript, transcriptReducer, type Action, type Transcript } from './transcript'

const play = (...actions: Action[]): Transcript =>
  actions.reduce(transcriptReducer, initialTranscript)
const ev = (event: RunEvent): Action => ({ type: 'event', params: { runId: 'r', event } })
const draft = { repo: 'acme/api', title: 'Checkout 500', body: 'Details' }

const begin: Action = { type: 'begin', text: 'open incident', id: 'm1' }
const started: Action = { type: 'started', runId: 'r' }
const call = ev({
  type: 'tool_call',
  toolCallId: 't',
  toolName: 'github_create_issue',
  input: draft
})
const ask = ev({
  type: 'confirmation_request',
  scopes: ['once', 'task', 'always'],
  untrustedSources: [],
  toolCallId: 't',
  toolName: 'github_create_issue',
  description: 'Create issue',
  input: draft
})

describe('agent status', () => {
  it('follows a run from thinking to approval to done', () => {
    expect(agentStatus(initialTranscript)).toEqual({ kind: 'idle' })
    expect(agentStatus(play(begin, started))).toEqual({ kind: 'thinking' })
    expect(agentStatus(play(begin, started, call))).toEqual({
      kind: 'tool',
      name: 'github_create_issue'
    })
    expect(agentStatus(play(begin, started, call, ask))).toEqual({
      kind: 'awaiting',
      name: 'github_create_issue'
    })
    expect(agentStatus(play(begin, started, ev({ type: 'text_delta', text: 'Hi' })))).toEqual({
      kind: 'replying'
    })
    expect(agentStatus(play(begin, started, ev({ type: 'done', reason: 'stop' })))).toEqual({
      kind: 'idle'
    })
  })

  it('reports unavailable, missing API key, and token limit states when idle', () => {
    expect(agentStatus(initialTranscript, { configError: 'Bad config', settings: null })).toEqual({
      kind: 'unavailable'
    })

    expect(
      agentStatus(initialTranscript, {
        configError: null,
        settings: {
          llmProvider: 'gemini',
          geminiApiKeySet: false,
          usage: { tokensToday: 0, limit: 1_000_000 }
        }
      })
    ).toEqual({ kind: 'needs_key', provider: 'Gemini' })

    expect(
      agentStatus(initialTranscript, {
        configError: null,
        settings: {
          llmProvider: 'gemini',
          geminiApiKeySet: true,
          usage: { tokensToday: 1_000_000, limit: 1_000_000 }
        }
      })
    ).toEqual({ kind: 'limit_reached' })

    // Offline demo mode is ready even without a Gemini API key.
    expect(
      agentStatus(initialTranscript, {
        configError: null,
        settings: {
          llmProvider: 'mock',
          geminiApiKeySet: false,
          usage: { tokensToday: 100, limit: 1_000_000 }
        }
      })
    ).toEqual({ kind: 'idle' })
  })
})
