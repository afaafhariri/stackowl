// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { FakeAgent } from '../test/fakeAgent'

const originalSpeech = (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition
const originalWebkitSpeech = (window as unknown as { webkitSpeechRecognition?: unknown })
  .webkitSpeechRecognition

afterEach(() => {
  cleanup()
  ;(window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition = originalSpeech
  ;(window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition =
    originalWebkitSpeech
  vi.restoreAllMocks()
})

describe('Voice typing in Chat composer', () => {
  it('shows a helpful hint when neither Web Speech nor a Gemini API key is configured', async () => {
    ;(window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition = undefined
    ;(window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition =
      undefined

    const agent = new FakeAgent()
    render(<App agent={agent} />)

    const mic = await screen.findByRole('button', { name: 'Voice typing' })
    fireEvent.click(mic)

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('Gemini API key')
  })

  it('transcribes live speech via Web Speech API fallback into the composer textarea', async () => {
    let instance: {
      onresult: ((event: unknown) => void) | null
      onend: (() => void) | null
      start: () => void
      stop: () => void
      abort: () => void
    } | null = null

    class FakeSpeechRecognition {
      continuous = false
      interimResults = false
      lang = 'en-US'
      onresult: ((event: unknown) => void) | null = null
      onerror: ((event: unknown) => void) | null = null
      onend: (() => void) | null = null
      start = vi.fn()
      stop = vi.fn(() => {
        this.onend?.()
      })
      abort = vi.fn()
      constructor() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        instance = this
      }
    }

    ;(window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition =
      FakeSpeechRecognition

    const agent = new FakeAgent()
    render(<App agent={agent} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Voice typing' }))
    expect(screen.getByRole('button', { name: 'Stop voice typing' })).toBeTruthy()

    act(() => {
      instance?.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: { isFinal: true, length: 1, 0: { transcript: 'Check checkout 504 spike' } }
        }
      })
    })

    const box = screen.getByLabelText('Message') as HTMLTextAreaElement
    expect(box.value).toBe('Check checkout 504 spike')

    fireEvent.click(screen.getByRole('button', { name: 'Stop voice typing' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Voice typing' })).toBeTruthy())
  })

  it('records audio and uses Gemini transcription when a Gemini API key is saved', async () => {
    const agent = new FakeAgent()
    await agent.setSecret('gemini_api_key', 'AIza-test-key-123456')
    agent.transcribeResult = 'Investigate CHECKOUT-412 on Sentry'

    const stopTrack = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: stopTrack }]
        }))
      }
    })

    class FakeMediaRecorder {
      static isTypeSupported = (): boolean => true
      state = 'inactive'
      ondataavailable: ((e: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      start(): void {
        this.state = 'recording'
      }
      stop(): void {
        this.state = 'inactive'
        this.ondataavailable?.({ data: new Blob(['fake-audio'], { type: 'audio/webm' }) })
        this.onstop?.()
      }
    }
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)

    render(<App agent={agent} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Voice typing' })).toBeTruthy())

    // Wait for settings to hydrate so geminiKeySet is true.
    await act(async () => {})

    fireEvent.click(screen.getByRole('button', { name: 'Voice typing' }))
    const stopBtn = await screen.findByRole('button', { name: 'Stop voice typing' })

    fireEvent.click(stopBtn)
    await waitFor(() =>
      expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe(
        'Investigate CHECKOUT-412 on Sentry'
      )
    )
    expect(stopTrack).toHaveBeenCalledTimes(1)
    expect(agent.calls.some(([name]) => name === 'transcribeAudio')).toBe(true)
  })
})
