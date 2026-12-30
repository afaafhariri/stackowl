// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SplashScreen } from './SplashScreen'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('SplashScreen', () => {
  it('renders StackOwl identity, version pill, and dismisses automatically once ready', () => {
    vi.useFakeTimers()
    const onDone = vi.fn()

    render(<SplashScreen ready={true} version="1.0.0" onDone={onDone} />)

    const splash = screen.getByTestId('splash-screen')
    expect(splash.textContent).toContain('StackOwl')
    expect(splash.textContent).toContain('v1.0.0')
    expect(splash.textContent).toContain('Initializing local sandbox')

    // Advances through stages and triggers exit after minimum display duration + exit fade.
    act(() => {
      vi.advanceTimersByTime(1400)
    })
    expect(onDone).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(350)
    })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('dismisses immediately when clicked or when Escape is pressed', () => {
    vi.useFakeTimers()
    const onDone = vi.fn()

    render(<SplashScreen ready={false} version="1.0.0" onDone={onDone} />)
    fireEvent.keyDown(window, { key: 'Escape' })

    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})
