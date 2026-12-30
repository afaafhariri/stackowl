// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../App'
import { FakeAgent } from '../test/fakeAgent'

afterEach(cleanup)

describe('Command palette (Cmd/Ctrl+K)', () => {
  it('opens on Cmd+K, filters commands, and launches a saved playbook', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)

    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    const dialog = await screen.findByRole('dialog', { name: 'Command palette' })
    const input = within(dialog).getByRole('combobox')

    fireEvent.change(input, { target: { value: 'rollback' } })
    expect(within(dialog).getByText('Post-deploy rollback check')).toBeTruthy()

    fireEvent.keyDown(dialog, { key: 'Enter' })

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
    )
    await waitFor(() => expect(agent.calls.some(([name]) => name === 'startRun')).toBe(true))
    const startCall = agent.calls.find(([name]) => name === 'startRun')
    expect(String(startCall?.[2])).toContain('post-deploy rollback check')
  })

  it('finds active Sentry incidents and jumps to Triage queue when selected', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)

    fireEvent.click(screen.getByRole('button', { name: 'Open command palette' }))
    const dialog = await screen.findByRole('dialog', { name: 'Command palette' })

    await waitFor(() => expect(within(dialog).getByText(/CHECKOUT-412/)).toBeTruthy())
    const input = within(dialog).getByRole('combobox')
    fireEvent.change(input, { target: { value: 'CHECKOUT-409' } })
    expect(within(dialog).getByText(/CHECKOUT-409/)).toBeTruthy()

    fireEvent.keyDown(dialog, { key: 'Enter' })

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Incidents' })).toBeTruthy())
  })

  it('shows watchdog unread badge on Triage queue and navigates on open-incident event', async () => {
    const agent = new FakeAgent()
    render(<App agent={agent} />)

    agent.pushWatchdogStatus({
      state: 'idle',
      lastCheckedAt: '2026-12-01T14:30:00Z',
      unreadCount: 2,
      lastError: null,
      alerts: [
        {
          id: 'a1',
          issueId: '904218',
          shortId: 'CHECKOUT-412',
          title: 'TypeError in chargeCustomer',
          level: 'fatal',
          count: 1482,
          project: 'checkout-api',
          reason: 'fatal',
          detectedAt: '2026-12-01T14:30:00Z',
          read: false
        }
      ]
    })

    const incidentsNav = screen.getByRole('button', { name: 'Incidents' })
    expect(incidentsNav.textContent).toContain('2')

    agent.triggerOpenIncident('904218')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Incidents' })).toBeTruthy())
    expect(agent.calls.some(([name, id]) => name === 'markWatchdogRead' && id === '904218')).toBe(
      true
    )
  })
})
