// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ActivityEntry, RunEvent } from '../../shared/ipc-contract'
import App from './App'
import { FakeAgent } from './test/fakeAgent'

/** The chat column only (the agent panel repeats some words, like "Rejected"). */
const chatArea = (): ReturnType<typeof within> => within(screen.getByRole('main'))

async function sendMessage(agent: FakeAgent, text: string): Promise<void> {
  const box = screen.getByLabelText('Message')
  fireEvent.change(box, { target: { value: text } })
  fireEvent.keyDown(box, { key: 'Enter' })
  await waitFor(() => expect(agent.calls.some(([name]) => name === 'startRun')).toBe(true))
  // Let the startRun response land so the run is adopted.
  await act(async () => {})
}

const draft = { repo: 'acme/api', title: 'Checkout 500 spike', body: 'Correlated to deploy' }

afterEach(cleanup)

describe('chat screen', () => {
  it('sends on Enter and streams the reply as text', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, '  hello  ')

    expect(agent.calls[0]?.[2]).toBe('hello')
    expect(chatArea().getByText('hello')).toBeTruthy()
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('')

    agent.emit({ type: 'text_delta', text: 'Hi ' })
    agent.emit({ type: 'text_delta', text: '**there**' })
    agent.emit({ type: 'done', reason: 'stop' })

    expect(chatArea().getByText('there').tagName).toBe('STRONG')
    expect(screen.getByLabelText('Send')).toBeTruthy()
  })

  it('Shift+Enter does not send', () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    const box = screen.getByLabelText('Message')
    fireEvent.change(box, { target: { value: 'line one' } })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(agent.calls).toEqual([])
  })

  it('Stop cancels the running run', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'long task')

    fireEvent.click(screen.getByLabelText('Stop'))
    expect(agent.calls.at(-1)).toEqual(['cancelRun', 'run-1'])

    agent.emit({ type: 'done', reason: 'cancelled' })
    expect(chatArea().getByText('Stopped.')).toBeTruthy()
  })

  it('shows tool calls and their results as cards', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'my PRs')

    agent.emit({
      type: 'tool_call',
      toolCallId: 't1',
      toolName: 'github_list_pull_requests',
      input: {}
    })
    expect(chatArea().getByText('Running')).toBeTruthy()
    agent.emit({
      type: 'tool_result',
      toolCallId: 't1',
      toolName: 'github_list_pull_requests',
      result: { total: 2 }
    })
    expect(chatArea().getByText('Done')).toBeTruthy()
    expect(screen.getByTestId('tool-t1').textContent).toContain('"total": 2')
  })

  it('approval card shows exact arguments and sends one answer', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'send it')

    agent.emit({
      type: 'tool_call',
      toolCallId: 't1',
      toolName: 'github_create_issue',
      input: draft
    })
    agent.emit({
      type: 'confirmation_request',
      scopes: ['once', 'task', 'always'],
      untrustedSources: [],
      toolCallId: 't1',
      toolName: 'github_create_issue',
      description: 'Create an incident issue',
      input: draft
    })

    const card = screen.getByRole('group', { name: 'Approve github_create_issue?' })
    expect(card.textContent).toContain('acme/api')
    expect(card.textContent).toContain('Checkout 500 spike')
    fireEvent.click(within(card).getByRole('button', { name: 'Raw JSON' }))
    expect(card.textContent).toContain('"repo": "acme/api"')
    const approve = screen.getByRole('button', { name: 'Approve once' })
    expect(document.activeElement).not.toBe(approve)

    fireEvent.click(approve)
    expect(agent.calls.at(-1)).toEqual([
      'respond',
      'run-1',
      't1',
      { approved: true, scope: 'once' }
    ])
    // Answered once: the card is gone, so a second click is impossible.
    expect(screen.queryByRole('button', { name: 'Approve once' })).toBeNull()
    expect(chatArea().getByText('Approved, running')).toBeTruthy()
  })

  it('Reject sends a rejection with a reason', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'send it')
    agent.emit({
      type: 'confirmation_request',
      scopes: ['once', 'task', 'always'],
      untrustedSources: [],
      toolCallId: 't1',
      toolName: 'github_create_issue',
      description: 'Create an incident issue',
      input: draft
    })

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    const last = agent.calls.at(-1)
    expect(last?.slice(0, 3)).toEqual(['respond', 'run-1', 't1'])
    expect(last?.[3]).toMatchObject({ approved: false, reason: expect.any(String) })
    expect(chatArea().getByText('Rejected')).toBeTruthy()

    agent.emit({
      type: 'tool_result',
      toolCallId: 't1',
      toolName: 'github_create_issue',
      result: { status: 'rejected', reason: 'no' }
    })
    expect(chatArea().getByText('Rejected')).toBeTruthy()
  })

  it('shows run errors in the reply', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'hi')
    agent.emit({ type: 'error', message: 'Add your Gemini API key in Settings to start chatting.' })
    expect(
      chatArea().getByText('Add your Gemini API key in Settings to start chatting.')
    ).toBeTruthy()
  })

  it('Try again re-sends the last question after an error, but not after a normal reply', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    const tryAgain = (): HTMLElement | null => screen.queryByRole('button', { name: 'Try again' })
    await sendMessage(agent, 'hi')
    expect(tryAgain()).toBeNull()

    agent.emit({ type: 'error', message: 'Gemini is overloaded.' })
    fireEvent.click(tryAgain()!)
    expect(agent.calls.at(-1)).toEqual(['startRun', agent.calls[0]?.[1], 'hi'])
    await act(async () => {})
    expect(tryAgain()).toBeNull()

    agent.emit({ type: 'done', reason: 'stop' })
    expect(tryAgain()).toBeNull()
  })

  it('suggestion chips send their text', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    fireEvent.click(screen.getByRole('button', { name: 'Triage top unresolved Sentry error' }))
    await waitFor(() => expect(agent.calls[0]?.[2]).toBe('Triage top unresolved Sentry error'))
  })

  it('a config error shows a banner and disables the composer', async () => {
    const agent = new FakeAgent('LLM_MODEL_ID is required')
    render(<App agent={agent} />)
    expect((await screen.findByRole('alert')).textContent).toContain('LLM_MODEL_ID is required')
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).disabled).toBe(true)
  })
})

describe('agent panel', () => {
  it('shows live status and the session log', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    const panel = within(screen.getByRole('complementary', { name: 'Agent' }))
    expect(panel.getByRole('status', { name: 'Agent status' }).textContent).toBe('Ready')

    await sendMessage(agent, 'send it')
    agent.emit({
      type: 'confirmation_request',
      scopes: ['once', 'task', 'always'],
      untrustedSources: [],
      toolCallId: 't1',
      toolName: 'github_create_issue',
      description: 'Create an incident issue',
      input: draft
    })
    expect(panel.getByRole('status', { name: 'Agent status' }).textContent).toContain(
      'Waiting for your approval'
    )
    expect(panel.getByText('mock (offline demo)')).toBeTruthy()
  })

  it('shows Needs Gemini API key instead of Ready when Gemini is selected without a key', async () => {
    const agent = new FakeAgent()
    agent.model = { provider: 'gemini', modelId: 'gemini-2.5-flash', source: 'default' }
    render(<App agent={agent} />)

    const panel = within(screen.getByRole('complementary', { name: 'Agent' }))
    await waitFor(() =>
      expect(panel.getByRole('status', { name: 'Agent status' }).textContent).toBe(
        'Needs Gemini API key'
      )
    )

    // Clicking Configure in Settings opens Settings, and saving the key flips status to Ready.
    fireEvent.click(panel.getByRole('button', { name: 'Configure in Settings' }))
    const keyInput = await screen.findByLabelText('Gemini API key')
    fireEvent.change(keyInput, { target: { value: 'AIza-live-key' } })
    fireEvent.click(within(keyInput.closest('form')!).getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(panel.getByRole('status', { name: 'Agent status' }).textContent).toBe('Ready')
    )
  })
})

describe('activity log', () => {
  const entry = (id: string, at: Date, label: string, detail?: string): ActivityEntry => ({
    id,
    at: at.toISOString(),
    tone: 'neutral',
    label,
    ...(detail ? { detail } : {})
  })

  it('shows the saved log grouped by day and adds new entries live', async () => {
    const agent = new FakeAgent()
    const now = new Date()
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 15, 30)
    agent.activityLog = [
      entry('a', yesterday, 'You asked', 'What PRs need my review?'),
      entry('b', new Date(yesterday.getTime() + 60_000), 'Used a tool', 'github_list_pull_requests')
    ]
    render(<App agent={agent} />)
    const panel = within(screen.getByRole('complementary', { name: 'Agent' }))
    const earlier = within(await panel.findByRole('region', { name: 'Yesterday' }))
    expect(earlier.getByText('github_list_pull_requests')).toBeTruthy()
    expect(panel.queryByRole('region', { name: 'Today' })).toBeNull()

    agent.record(entry('c', now, 'Approved once', 'github_create_issue'))
    const today = within(panel.getByRole('region', { name: 'Today' }))
    expect(today.getByText('Approved once')).toBeTruthy()
    // Newest day first, and each entry only once even if it also comes back from a reload.
    expect(panel.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Today', 'Yesterday'])
    expect(panel.getAllByText('Approved once')).toHaveLength(1)
  })

  it('works under StrictMode, which runs effects and updates twice', async () => {
    const agent = new FakeAgent()
    agent.activityLog = [entry('a', new Date(), 'Replied')]
    render(
      <StrictMode>
        <App agent={agent} />
      </StrictMode>
    )
    const panel = within(screen.getByRole('complementary', { name: 'Agent' }))
    expect(await panel.findByText('Replied')).toBeTruthy()
    agent.record(entry('b', new Date(), 'Stopped'))
    expect(panel.getByText('Stopped')).toBeTruthy()
    expect(panel.getAllByText('Replied')).toHaveLength(1)
  })

  it('says when there is nothing yet', async () => {
    render(<App agent={new FakeAgent()} />)
    const panel = within(screen.getByRole('complementary', { name: 'Agent' }))
    expect(await panel.findByText('Nothing yet.')).toBeTruthy()
  })
})

describe('approval scopes', () => {
  const ask = (
    scopes: Array<'once' | 'task' | 'always'>,
    untrustedSources: string[] = []
  ): RunEvent => ({
    type: 'confirmation_request',
    scopes,
    untrustedSources,
    toolCallId: 't1',
    toolName: 'github_create_issue',
    description: 'Create an incident issue',
    input: draft
  })

  it('offers every scope on a clean task and sends the chosen one', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'send it')
    agent.emit(ask(['once', 'task', 'always']))
    for (const name of ['Approve once', 'Allow for this task', 'Always allow']) {
      expect(screen.getByRole('button', { name })).toBeTruthy()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Always allow' }))
    expect(agent.calls.at(-1)).toEqual([
      'respond',
      'run-1',
      't1',
      { approved: true, scope: 'always' }
    ])
  })

  it('after an untrusted read, explains why and offers only "once"', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'file an incident ticket')
    agent.emit(ask(['once'], ['sentry_get_issue_details']))
    const card = screen.getByRole('group', { name: 'Approve github_create_issue?' })
    expect(card.textContent).toContain('outside sources (sentry_get_issue_details)')
    expect(screen.getByRole('button', { name: 'Approve once' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Allow for this task' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Always allow' })).toBeNull()
  })

  it('marks a write that ran without asking', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'create ticket')
    agent.emit({
      type: 'tool_call',
      toolCallId: 't1',
      toolName: 'github_create_issue',
      input: draft
    })
    agent.emit({
      type: 'auto_approved',
      toolCallId: 't1',
      toolName: 'github_create_issue',
      scope: 'always'
    })
    expect(chatArea().getByText('Always allowed')).toBeTruthy()
  })
})

describe('hidden secrets', () => {
  it('says what was hidden from the model, and marks the tool card with a Redacted Secrets pill', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'my token is ghp_x')
    agent.emit({
      type: 'tool_call',
      toolCallId: 't-red',
      toolName: 'github_list_issues',
      input: {}
    })
    agent.emit({ type: 'redacted', source: 'message', hidden: ['GitHub token'] })
    agent.emit({
      type: 'redacted',
      source: 'tool',
      toolCallId: 't-red',
      toolName: 'github_list_issues',
      hidden: ['AWS access key']
    })
    const chat = chatArea()
    expect(chat.getByText(/Hidden from the model: GitHub token in your message/)).toBeTruthy()
    expect(chat.getByText(/Hidden from the model: AWS access key/).textContent).toContain(
      "github_list_issues's result"
    )
    expect(screen.getByTestId('tool-t-red').textContent).toContain('Redacted Secrets (1)')
  })
})

describe('token usage', () => {
  it('shows tokens used today in the panel and explains a stop at the limit', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    const panel = within(screen.getByRole('complementary', { name: 'Agent' }))
    expect(await panel.findByText('1.2K / 1M')).toBeTruthy()

    await sendMessage(agent, 'big task')
    agent.usage = { tokensToday: 1_000_000, limit: 1_000_000 }
    agent.emit({ type: 'usage', tokensToday: 1_000_000, limit: 1_000_000 })
    expect(await panel.findByText('1M / 1M')).toBeTruthy()
    agent.emit({ type: 'done', reason: 'token_limit' })
    expect(chatArea().getByText(/Stopped at today's token limit/)).toBeTruthy()
  })
})

describe('new chat and shortcuts', () => {
  const startRuns = (agent: FakeAgent): unknown[][] =>
    agent.calls.filter(([name]) => name === 'startRun')

  it('New chat clears the chat and starts a new conversation', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'first')

    const newChat = screen.getByLabelText('New chat') as HTMLButtonElement
    expect(newChat.disabled).toBe(true)
    agent.emit({ type: 'done', reason: 'stop' })
    expect(newChat.disabled).toBe(false)

    fireEvent.click(newChat)
    expect(chatArea().queryByText('first')).toBeNull()

    await sendMessage(agent, 'second')
    await waitFor(() => expect(startRuns(agent)).toHaveLength(2))
    const [a, b] = startRuns(agent)
    expect(b?.[1]).not.toBe(a?.[1])
  })

  it('Esc stops a run, Cmd+N starts a new chat and Ctrl+, opens Settings', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)
    await sendMessage(agent, 'long task')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(agent.calls.at(-1)).toEqual(['cancelRun', 'run-1'])
    agent.emit({ type: 'done', reason: 'cancelled' })

    fireEvent.keyDown(window, { key: 'n', metaKey: true })
    expect(chatArea().queryByText('long task')).toBeNull()

    fireEvent.keyDown(window, { key: ',', ctrlKey: true })
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy()

    fireEvent.keyDown(window, { key: 'i', metaKey: true })
    expect(await screen.findByRole('heading', { name: 'Incidents' })).toBeTruthy()
  })
})

describe('incidents queue flow', () => {
  it('opens Incidents from the rail and launches a fresh triage run on Investigate', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)

    fireEvent.click(screen.getByLabelText('Incidents'))
    expect(await screen.findByText('CHECKOUT-412')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Investigate CHECKOUT-412' }))
    await waitFor(() => expect(agent.calls.some(([name]) => name === 'startRun')).toBe(true))

    const startCall = agent.calls.find(([name]) => name === 'startRun')
    expect(startCall?.[2]).toContain('CHECKOUT-412 (ID 904218)')
    // Switched back to Chat and shows the user's structured triage message.
    expect(screen.getByLabelText('Message')).toBeTruthy()
    expect(chatArea().getByText(/Investigate Sentry incident CHECKOUT-412/)).toBeTruthy()
  })
})

describe('investigation switcher and postmortem export', () => {
  const savedInvestigation = {
    id: 'inv-saved-412',
    title: 'Investigate CHECKOUT-412 timeout spike',
    createdAt: '2026-12-01T14:00:00.000Z',
    updatedAt: '2026-12-01T14:06:00.000Z',
    sentryIssue: 'CHECKOUT-412',
    repo: 'acme-shop/checkout-api',
    model: 'Offline demo',
    redactedCount: 2,
    redactedLabels: ['auth token', 'database URL'],
    untrustedSources: ['sentry_get_issue_details'],
    messageCount: 2,
    messages: [
      { id: 'u-1', role: 'user' as const, text: 'Investigate CHECKOUT-412', tools: [] },
      {
        id: 'a-1',
        role: 'assistant' as const,
        text: 'Root cause is missing metadata check in charge.ts.',
        tools: [
          {
            id: 't-1',
            name: 'sentry_get_issue_details',
            input: { issue_id: '904218' },
            result: { issue: { short_id: 'CHECKOUT-412' } },
            rejected: false
          }
        ]
      }
    ]
  }

  it('reopens a saved investigation from the switcher and exports its postmortem', async () => {
    const agent = new FakeAgent()
    agent.investigations = [savedInvestigation]
    render(<App agent={agent} />)

    const panel = within(screen.getByRole('complementary', { name: 'Agent' }))
    const exportBtn = panel.getByRole('button', { name: 'Export Postmortem' }) as HTMLButtonElement
    // Disabled before any investigation is active.
    expect(exportBtn.disabled).toBe(true)

    // Open the investigation switcher and load the saved incident.
    const switcher = await screen.findByRole('button', { name: 'Switch investigation' })
    fireEvent.click(switcher)
    fireEvent.click(screen.getByText('Investigate CHECKOUT-412 timeout spike'))

    expect(
      await chatArea().findByText('Root cause is missing metadata check in charge.ts.')
    ).toBeTruthy()
    expect(chatArea().getByText('sentry_get_issue_details')).toBeTruthy()
    expect(exportBtn.disabled).toBe(false)

    // Export postmortem via the AgentPanel button.
    fireEvent.click(exportBtn)
    await waitFor(() =>
      expect(agent.calls).toContainEqual(['exportPostmortem', 'inv-saved-412', 'save'])
    )
    expect(await panel.findByText(/Saved postmortem-2026-12-02-inv-saved-412\.md/)).toBeTruthy()
  })

  it('deletes a saved investigation from the switcher and resets when active', async () => {
    const agent = new FakeAgent()
    agent.investigations = [savedInvestigation]
    render(<App agent={agent} />)

    const switcher = await screen.findByRole('button', { name: 'Switch investigation' })
    fireEvent.click(switcher)
    fireEvent.click(screen.getByText('Investigate CHECKOUT-412 timeout spike'))
    expect(
      await chatArea().findByText('Root cause is missing metadata check in charge.ts.')
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Switch investigation' }))
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Delete investigation Investigate CHECKOUT-412 timeout spike'
      })
    )
    await waitFor(() =>
      expect(agent.calls).toContainEqual(['deleteInvestigation', 'inv-saved-412'])
    )
    expect(chatArea().queryByText('Root cause is missing metadata check in charge.ts.')).toBeNull()
  })
})

describe('agent logs view and theme toggle', () => {
  it('opens Agent logs from the sidebar, filters warnings, and opens saved runs', async () => {
    const agent = new FakeAgent()
    const now = new Date().toISOString()
    agent.activityLog = [
      { id: 'a1', at: now, tone: 'neutral', label: 'Used a tool', detail: 'sentry_list_issues' },
      { id: 'a2', at: now, tone: 'warn', label: 'Hidden secret', detail: 'Bearer token' }
    ]
    agent.investigations = [
      {
        id: 'inv-log-1',
        title: 'Checkout retry timeout',
        createdAt: now,
        updatedAt: now,
        sentryIssue: 'CHECKOUT-412',
        repo: 'acme-shop/checkout-api',
        model: 'Offline demo',
        redactedCount: 1,
        redactedLabels: ['Bearer token'],
        untrustedSources: [],
        messageCount: 2,
        messages: [
          { id: 'm1', role: 'user', text: 'Investigate CHECKOUT-412', tools: [] },
          { id: 'm2', role: 'assistant', text: 'Found timeout in retry.ts', tools: [] }
        ]
      }
    ]

    render(<App agent={agent} />)
    fireEvent.click(screen.getByRole('button', { name: 'Agent logs' }))
    expect(await screen.findByRole('heading', { name: 'Agent logs' })).toBeTruthy()
    expect(chatArea().getByText('sentry_list_issues', { exact: false })).toBeTruthy()

    // Filter to warnings only.
    fireEvent.click(chatArea().getByRole('tab', { name: /Warnings/ }))
    expect(chatArea().queryByText('sentry_list_issues', { exact: false })).toBeNull()
    expect(chatArea().getByText('Bearer token', { exact: false })).toBeTruthy()

    // Select a saved run and jump straight back to Chat.
    fireEvent.click(chatArea().getByRole('tab', { name: /Saved runs/ }))
    fireEvent.click(chatArea().getByText('Checkout retry timeout'))
    fireEvent.click(chatArea().getByRole('button', { name: 'Open in chat' }))
    expect(await chatArea().findByText('Found timeout in retry.ts')).toBeTruthy()
  })

  it('toggles dark mode class on the document root using an icon-only switch and supports pane resizing', () => {
    window.localStorage?.removeItem('stackowl:theme')
    window.localStorage?.removeItem('stackowl:pane:sidebar')
    document.documentElement.classList.remove('dark')
    render(<App agent={new FakeAgent()} />)

    // No top header banner; command palette trigger lives in the sidebar next to the theme toggle.
    expect(screen.queryByRole('banner')).toBeNull()
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' })
    const paletteBtn = within(sidebar).getByRole('button', { name: 'Open command palette' })
    expect(paletteBtn.textContent).not.toContain('Search or jump')

    // Theme toggle has no text labels.
    expect(screen.queryByText('Dark mode')).toBeNull()
    expect(screen.queryByText('Charcoal surfaces')).toBeNull()
    const toggle = screen.getByRole('switch', { name: 'Toggle dark mode' })
    const initial = toggle.getAttribute('aria-checked') === 'true'
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-checked')).toBe(String(!initial))
    expect(document.documentElement.classList.contains('dark')).toBe(!initial)

    // Sidebar sash resizes via keyboard and resets on Home.
    const sash = screen.getByRole('separator', { name: 'Resize sidebar' })
    expect(sash.getAttribute('aria-valuenow')).toBe('240')
    fireEvent.keyDown(sash, { key: 'ArrowRight' })
    expect(sash.getAttribute('aria-valuenow')).toBe('256')
    fireEvent.keyDown(sash, { key: 'Home' })
    expect(sash.getAttribute('aria-valuenow')).toBe('240')
  })

  it('shows the missing setup indicator only when configuration items are missing', async () => {
    const agent = new FakeAgent()
    await agent.setSecret('gemini_api_key', 'AIza-test')
    await agent.setSecret('github_token', 'ghp_test')
    await agent.setSecret('sentry_token', 'sntryu_test')
    render(<App agent={agent} />)

    // Only Sentry org is missing -> box appears with only that item.
    const indicator = await screen.findByRole('button', { name: 'Missing setup' })
    expect(indicator.textContent).toContain('Sentry org')
    expect(indicator.textContent).not.toContain('Gemini API key')
    expect(indicator.textContent).not.toContain('GitHub token')
    expect(indicator.textContent).not.toContain('mock')

    // Clicking opens Settings; saving Sentry org makes the indicator disappear.
    fireEvent.click(indicator)
    const sentry = within(await screen.findByRole('region', { name: 'Sentry' }))
    fireEvent.change(sentry.getByLabelText('Sentry organization'), { target: { value: 'acme' } })
    fireEvent.click(sentry.getByRole('button', { name: 'Save Sentry settings' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Missing setup' })).toBeNull())

    // Removing a saved key brings the indicator back showing only that missing key.
    const githubField = screen.getByLabelText('GitHub token')
    fireEvent.click(within(githubField.closest('form')!).getByRole('button', { name: 'Remove' }))
    const returned = await screen.findByRole('button', { name: 'Missing setup' })
    expect(returned.textContent).toContain('GitHub token')
    expect(returned.textContent).not.toContain('Sentry org')
  })
})
