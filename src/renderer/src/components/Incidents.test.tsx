// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeAgent } from '../test/fakeAgent'
import { Incidents } from './Incidents'

afterEach(cleanup)

describe('Incidents queue', () => {
  it('renders offline demo incidents with badges and triggers structured Investigate prompt', async () => {
    const agent = new FakeAgent()
    const onInvestigate = vi.fn()
    render(
      <Incidents
        agent={agent}
        busy={false}
        disabled={false}
        onInvestigate={onInvestigate}
        onOpenSettings={vi.fn()}
      />
    )

    expect(await screen.findByText('Offline demo')).toBeTruthy()
    expect(screen.getByText('acme-shop / checkout-api')).toBeTruthy()
    expect(screen.getByText('CHECKOUT-412')).toBeTruthy()
    expect(screen.getByText('fatal')).toBeTruthy()
    expect(screen.getByText('1.5K events')).toBeTruthy()
    expect(screen.getByText('319 users')).toBeTruthy()
    expect(screen.getByText('Unhandled')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Investigate CHECKOUT-412' }))
    expect(onInvestigate).toHaveBeenCalledTimes(1)
    expect(onInvestigate.mock.calls[0]?.[0]).toContain('CHECKOUT-412 (ID 904218)')
    expect(onInvestigate.mock.calls[0]?.[0]).toContain('acme-shop/checkout-api')
  })

  it('reloads incidents when changing time window, sort order, or clicking Refresh', async () => {
    const agent = new FakeAgent()
    render(
      <Incidents
        agent={agent}
        busy={false}
        disabled={false}
        onInvestigate={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    )

    await screen.findByText('CHECKOUT-412')
    expect(agent.calls[0]).toEqual(['listIncidents', { statsPeriod: '24h', sort: 'freq' }])

    fireEvent.change(screen.getByLabelText('Time window'), { target: { value: '7d' } })
    await waitFor(() =>
      expect(agent.calls.at(-1)).toEqual(['listIncidents', { statsPeriod: '7d', sort: 'freq' }])
    )

    fireEvent.change(screen.getByLabelText('Sort incidents'), { target: { value: 'user' } })
    await waitFor(() =>
      expect(agent.calls.at(-1)).toEqual(['listIncidents', { statsPeriod: '7d', sort: 'user' }])
    )

    fireEvent.click(screen.getByRole('button', { name: 'Refresh incidents' }))
    await waitFor(() => expect(agent.calls).toHaveLength(4))
  })

  it('disables Investigate buttons while an investigation is busy', async () => {
    const agent = new FakeAgent()
    render(
      <Incidents
        agent={agent}
        busy={true}
        disabled={false}
        onInvestigate={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    )

    await screen.findByText('CHECKOUT-412')
    expect(screen.getByRole('status').textContent).toContain('already running in Chat')
    expect(
      (screen.getByRole('button', { name: 'Investigate CHECKOUT-412' }) as HTMLButtonElement)
        .disabled
    ).toBe(true)
  })

  it('prompts to open Settings when Sentry is not connected or configured', async () => {
    const agent = new FakeAgent()
    agent.incidentsResult = {
      status: 'not_connected',
      message: "Sentry isn't connected yet. Add a Sentry auth token in Settings."
    }
    const onOpenSettings = vi.fn()
    render(
      <Incidents
        agent={agent}
        busy={false}
        disabled={false}
        onInvestigate={vi.fn()}
        onOpenSettings={onOpenSettings}
      />
    )

    expect(await screen.findByText('Connect Sentry to load live incidents')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it('shows an error alert with Retry when Sentry fails', async () => {
    const agent = new FakeAgent()
    agent.incidentsResult = {
      status: 'error',
      message: 'Sentry rejected the auth token.'
    }
    render(
      <Incidents
        agent={agent}
        busy={false}
        disabled={false}
        onInvestigate={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    )

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Sentry rejected the auth token.'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(agent.calls).toHaveLength(2))
  })

  it('shows a calm empty state when there are no unresolved incidents', async () => {
    const agent = new FakeAgent()
    agent.incidentsResult = {
      status: 'ok',
      demo: false,
      org: 'acme',
      project: 'api',
      issues: []
    }
    render(
      <Incidents
        agent={agent}
        busy={false}
        disabled={false}
        onInvestigate={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    )

    expect(await screen.findByText('No unresolved incidents in this window.')).toBeTruthy()
  })

  it('filters the queue by search query and severity tab and updates the split-pane inspector', async () => {
    const agent = new FakeAgent()
    render(
      <Incidents
        agent={agent}
        busy={false}
        disabled={false}
        onInvestigate={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    )

    await screen.findByText('CHECKOUT-412')
    // Inspector defaults to the first issue with exact counts.
    expect(screen.getByText('Issue CHECKOUT-412')).toBeTruthy()
    expect(screen.getByText('1,482')).toBeTruthy()

    // Clicking the second card updates the inspector pane.
    fireEvent.click(screen.getByText('CHECKOUT-409'))
    expect(screen.getByText('Issue CHECKOUT-409')).toBeTruthy()
    expect(screen.getByText('214')).toBeTruthy()

    // Switching to Fatal tab filters out the error-level issue.
    fireEvent.click(screen.getByRole('tab', { name: 'Fatal (1)' }))
    expect(screen.queryByText('CHECKOUT-409')).toBeNull()
    expect(screen.getByText('CHECKOUT-412')).toBeTruthy()

    // Searching filters cleanly.
    fireEvent.click(screen.getByRole('tab', { name: 'All (2)' }))
    fireEvent.change(screen.getByPlaceholderText('Filter by ID, service, or file path...'), {
      target: { value: 'retry.js' }
    })
    expect(screen.queryByText('CHECKOUT-412')).toBeNull()
    expect(screen.getByText('CHECKOUT-409')).toBeTruthy()
  })
})
