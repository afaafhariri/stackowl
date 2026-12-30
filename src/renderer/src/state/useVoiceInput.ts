import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentApi } from '../../../shared/ipc-contract'

export type VoiceStatus = 'idle' | 'listening' | 'transcribing'

export interface VoiceInputState {
  status: VoiceStatus
  elapsedSeconds: number
  interimText: string
  error: string | null
  toggle(): void
  stop(): void
  clearError(): void
}

interface BrowserSpeechRecognitionAlternative {
  transcript: string
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean
  length: number
  [index: number]: BrowserSpeechRecognitionAlternative
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number
  results: {
    length: number
    [index: number]: BrowserSpeechRecognitionResult
  }
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string
}

interface BrowserSpeechRecognition {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm'
  }
  const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
  return preferred.find((type) => MediaRecorder.isTypeSupported(type)) ?? 'audio/webm'
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error('Could not read recorded audio.'))
    reader.readAsDataURL(blob)
  })
}

function friendlyMediaError(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name: unknown }).name)
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Microphone permission denied.'
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'No microphone found on this device.'
    }
  }
  return 'Could not access the microphone.'
}

/**
 * Voice typing for the Chat composer.
 * - Uses MediaRecorder + Gemini audio transcription when a Gemini API key is saved (reliable in
 *   Electron on macOS/Windows/Linux without Chrome-only Web Speech keys).
 * - Falls back to the browser Web Speech API when available.
 */
export function useVoiceInput({
  agent,
  geminiKeySet,
  onTranscript
}: {
  agent?: AgentApi
  geminiKeySet: boolean
  onTranscript: (text: string) => void
}): VoiceInputState {
  const [status, setStatus] = useState<VoiceStatus>('idle')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [interimText, setInterimText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null)
  const timerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const onTranscriptRef = useRef(onTranscript)
  useEffect(() => {
    onTranscriptRef.current = onTranscript
  }, [onTranscript])

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  const stop = useCallback(() => {
    stopTimer()
    setInterimText('')
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
      return
    }
    if (recognitionRef.current) {
      const rec = recognitionRef.current
      recognitionRef.current = null
      try {
        rec.stop()
      } catch {
        // Already stopped.
      }
      setStatus('idle')
    }
  }, [stopTimer])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopTimer()
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.ondataavailable = null
        recorderRef.current.onstop = null
        recorderRef.current.stop()
      }
      releaseStream()
      recognitionRef.current?.abort()
      recognitionRef.current = null
    }
  }, [stopTimer, releaseStream])

  const startMediaRecorder = useCallback(async () => {
    if (!agent?.transcribeAudio) {
      setError('Voice transcription is unavailable.')
      return
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('Microphone recording is not supported on this device.')
      return
    }

    setError(null)
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      if (mountedRef.current) setError(friendlyMediaError(err))
      return
    }

    if (!mountedRef.current) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }

    const mimeType = pickRecorderMimeType()
    const recorder = new MediaRecorder(stream, { mimeType })
    streamRef.current = stream
    recorderRef.current = recorder
    chunksRef.current = []

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunksRef.current.push(event.data)
    }

    recorder.onstop = () => {
      stopTimer()
      releaseStream()
      recorderRef.current = null
      const blob = new Blob(chunksRef.current, { type: mimeType })
      chunksRef.current = []
      if (!mountedRef.current) return
      if (blob.size === 0) {
        setStatus('idle')
        setError('No audio captured. Try speaking again.')
        return
      }
      setStatus('transcribing')
      void blobToBase64(blob)
        .then((base64) => agent.transcribeAudio!(base64, mimeType))
        .then((res) => {
          if (!mountedRef.current) return
          setStatus('idle')
          if (!res.ok) {
            setError(res.error.message)
            return
          }
          const clean = res.value.text.trim()
          if (!clean) {
            setError('No speech detected.')
            return
          }
          onTranscriptRef.current(clean)
        })
        .catch(() => {
          if (!mountedRef.current) return
          setStatus('idle')
          setError('Could not transcribe audio. Try again.')
        })
    }

    recorder.start()
    setElapsedSeconds(0)
    setStatus('listening')
    timerRef.current = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1)
    }, 1000)
  }, [agent, releaseStream, stopTimer])

  const startWebSpeech = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setError('Save a Gemini API key in Settings to enable voice typing.')
      return
    }
    setError(null)
    const recognition = new Ctor()
    recognition.continuous = true
    recognition.interimResults = true
    recognition.lang = navigator.language || 'en-US'

    recognition.onresult = (event) => {
      let finalChunk = ''
      let interimChunk = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        const text = result?.[0]?.transcript ?? ''
        if (result?.isFinal) finalChunk += text
        else interimChunk += text
      }
      if (finalChunk.trim()) {
        onTranscriptRef.current(finalChunk.trim())
      }
      setInterimText(interimChunk.trim())
    }

    recognition.onerror = (event) => {
      stopTimer()
      recognitionRef.current = null
      setInterimText('')
      setStatus('idle')
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setError('Microphone permission denied.')
      } else if (event.error === 'no-speech') {
        setError('No speech detected.')
      } else if (event.error === 'network') {
        setError('Save a Gemini API key in Settings for voice typing in Electron.')
      } else if (event.error !== 'aborted') {
        setError(`Voice typing failed (${event.error}).`)
      }
    }

    recognition.onend = () => {
      stopTimer()
      recognitionRef.current = null
      setInterimText('')
      if (mountedRef.current) setStatus('idle')
    }

    try {
      recognition.start()
      recognitionRef.current = recognition
      setElapsedSeconds(0)
      setStatus('listening')
      timerRef.current = window.setInterval(() => {
        setElapsedSeconds((s) => s + 1)
      }, 1000)
    } catch {
      setError('Could not start voice typing.')
      setStatus('idle')
    }
  }, [stopTimer])

  const toggle = useCallback(() => {
    if (status === 'transcribing') return
    if (status === 'listening') {
      stop()
      return
    }
    if (geminiKeySet && agent?.transcribeAudio) {
      void startMediaRecorder()
    } else {
      startWebSpeech()
    }
  }, [agent, geminiKeySet, startMediaRecorder, startWebSpeech, status, stop])

  const clearError = useCallback(() => setError(null), [])

  return {
    status,
    elapsedSeconds,
    interimText,
    error,
    toggle,
    stop,
    clearError
  }
}
