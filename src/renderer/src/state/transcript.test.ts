import { describe, expect, it } from 'vitest'
import type { RunEvent } from '../../../shared/ipc-contract'
import {
  type Action,
  initialTranscript,
  isAwaiting,
  isBusy,
  restoredToChatMessages,
  transcriptReducer,
  type Transcript
} from './transcript'

const play = (actions: Action[], from: Transcript = initialTranscript): Transcript =>
  actions.reduce(transcriptReducer, from)
const ev = (runId: string, event: RunEvent): Action => ({ type: 'event', params: { runId, event } })

describe('transcriptReducer', () => {
  it('ignores empty input and input while busy', () => {
    const t = play([
      { type: 'begin', text: '   ', id: '1' },
      { type: 'begin', text: ' hi ', id: '2' },
      { type: 'begin', text: 'again', id: '3' }
    ])
    expect(t.messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'hi'],
      ['assistant', '']
    ])
  })

  it('reset clears a finished chat but not one that is still running', () => {
    const running = play([{ type: 'begin', text: 'hi', id: '1' }])
    expect(play([{ type: 'reset' }], running)).toBe(running)
    const finished = play(
      [{ type: 'started', runId: 'r1' }, ev('r1', { type: 'done', reason: 'stop' })],
      running
    )
    expect(play([{ type: 'reset' }], finished)).toEqual(initialTranscript)
  })

  it('streams text and finishes', () => {
    const t = play([
      { type: 'begin', text: 'hi', id: '1' },
      { type: 'started', runId: 'r1' },
      ev('r1', { type: 'text_delta', text: 'Hel' }),
      ev('r1', { type: 'text_delta', text: 'lo' }),
      ev('r1', { type: 'done', reason: 'stop' })
    ])
    expect(t.messages[1]).toMatchObject({ text: 'Hello', ended: 'stop' })
    expect(isBusy(t)).toBe(false)
  })

  it('adopts the run when events beat the start response, and ignores other runs', () => {
    const t = play([
      { type: 'begin', text: 'hi', id: '1' },
      ev('r1', { type: 'text_delta', text: 'x' }),
      { type: 'started', runId: 'r1' },
      ev('other', { type: 'text_delta', text: 'y' })
    ])
    expect(t.run).toEqual({ kind: 'running', runId: 'r1' })
    expect(t.messages[1].text).toBe('x')
  })

  it('tracks a tool through approval to its result, answered once', () => {
    let t = play([
      { type: 'begin', text: 'send it', id: '1' },
      { type: 'started', runId: 'r1' },
      ev('r1', {
        type: 'tool_call',
        toolCallId: 'c1',
        toolName: 'email_send',
        input: { to: 'a@b.co' }
      }),
      ev('r1', {
        type: 'confirmation_request',
        scopes: ['once', 'task', 'always'],
        untrustedSources: [],
        toolCallId: 'c1',
        toolName: 'email_send',
        description: 'Sends.',
        input: { to: 'a@b.co' }
      })
    ])
    expect(isAwaiting(t, 'c1')).toBe(true)
    t = play([{ type: 'answered', toolCallId: 'c1', approved: false }], t)
    expect(isAwaiting(t, 'c1')).toBe(false)
    expect(t.messages[1].tools[0].status).toEqual({ kind: 'answered', approved: false })
    t = play(
      [
        ev('r1', {
          type: 'tool_result',
          toolCallId: 'c1',
          toolName: 'email_send',
          result: { status: 'rejected' }
        })
      ],
      t
    )
    expect(t.messages[1].tools[0].status).toEqual({
      kind: 'finished',
      result: { status: 'rejected' },
      approved: false
    })
  })

  it('ends the run on errors and failed starts', () => {
    let t = play([
      { type: 'begin', text: 'a', id: '1' },
      { type: 'started', runId: 'r1' },
      ev('r1', { type: 'error', message: 'boom' })
    ])
    expect(t.messages[1].error).toBe('boom')
    expect(isBusy(t)).toBe(false)
    t = play(
      [
        { type: 'begin', text: 'b', id: '2' },
        { type: 'failed_to_start', message: 'nope' }
      ],
      t
    )
    expect(t.messages[3].error).toBe('nope')
    expect(isBusy(t)).toBe(false)
  })

  it('attaches redacted secret labels to the matching tool call', () => {
    const t = play([
      { type: 'begin', text: 'triage', id: '1' },
      { type: 'started', runId: 'r1' },
      ev('r1', {
        type: 'tool_call',
        toolCallId: 'c1',
        toolName: 'sentry_get_issue_details',
        input: { issue_id: '904218' }
      }),
      ev('r1', {
        type: 'redacted',
        source: 'tool',
        toolName: 'sentry_get_issue_details',
        toolCallId: 'c1',
        hidden: ['Bearer token', 'database URL']
      }),
      ev('r1', {
        type: 'tool_call',
        toolCallId: 'c2',
        toolName: 'github_get_commit_diff',
        input: { repo: 'acme/web', sha: '1234567' }
      }),
      // Fallback match by toolName when toolCallId is omitted.
      ev('r1', {
        type: 'redacted',
        source: 'tool',
        toolName: 'github_get_commit_diff',
        hidden: ['AWS access key']
      })
    ])
    expect(t.messages[1].tools[0].redacted).toEqual(['Bearer token', 'database URL'])
    expect(t.messages[1].tools[1].redacted).toEqual(['AWS access key'])
    expect(t.messages[1].hidden).toHaveLength(2)
  })

  it('loads restored investigation messages when idle and ignores load while busy', () => {
    const restored = restoredToChatMessages([
      { id: 'u1', role: 'user', text: 'Investigate CHECKOUT-412', tools: [] },
      {
        id: 'a1',
        role: 'assistant',
        text: 'Found culprit commit.',
        tools: [
          {
            id: 't1',
            name: 'sentry_update_issue',
            input: { issue_id: '904218', status: 'resolved' },
            result: { status: 'rejected' },
            rejected: true
          }
        ]
      }
    ])
    const loaded = play([{ type: 'load', messages: restored }])
    expect(loaded.messages).toHaveLength(2)
    expect(loaded.messages[1]?.tools[0]?.status).toEqual({
      kind: 'finished',
      result: { status: 'rejected' },
      approved: false
    })

    const running = play([{ type: 'begin', text: 'running', id: '2' }], loaded)
    expect(play([{ type: 'load', messages: [] }], running)).toBe(running)
  })
})
