import { useCallback, useEffect, useState } from 'react'

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function readStoredWidth(storageKey: string, fallback: number, min: number, max: number): number {
  try {
    const raw = window.localStorage?.getItem(storageKey)
    if (!raw) return fallback
    const parsed = Number(raw)
    if (Number.isFinite(parsed)) return clamp(parsed, min, max)
  } catch {
    // Ignore storage failures
  }
  return fallback
}

/**
 * Manages a persisted, clamped pixel width for a VS Code-style resizable pane.
 */
export function useResizablePane({
  storageKey,
  defaultWidth,
  minWidth,
  maxWidth
}: {
  storageKey: string
  defaultWidth: number
  minWidth: number
  maxWidth: number
}): {
  width: number
  resize: (next: number) => void
  reset: () => void
  minWidth: number
  maxWidth: number
} {
  const [width, setWidth] = useState<number>(() =>
    readStoredWidth(storageKey, defaultWidth, minWidth, maxWidth)
  )

  useEffect(() => {
    try {
      window.localStorage?.setItem(storageKey, String(Math.round(width)))
    } catch {
      // Ignore storage failures
    }
  }, [storageKey, width])

  const resize = useCallback(
    (next: number) => setWidth(clamp(next, minWidth, maxWidth)),
    [minWidth, maxWidth]
  )

  const reset = useCallback(() => setWidth(defaultWidth), [defaultWidth])

  return { width, resize, reset, minWidth, maxWidth }
}
