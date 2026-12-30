import { useEffect, useRef, useState } from 'react'

const KEYBOARD_STEP_PX = 16

/**
 * VS Code-style vertical sash handle between two horizontal panes.
 * - Drag to resize smoothly with pointer capture semantics.
 * - Double-click (or press Home) to reset to default width.
 * - Left/Right arrow keys adjust width in 16px increments.
 */
export function ResizeHandle({
  ariaLabel,
  value,
  min,
  max,
  side = 'right',
  onResize,
  onReset,
  className = ''
}: {
  ariaLabel: string
  value: number
  min: number
  max: number
  /**
   * Which edge of the resized pane this handle sits on:
   * - `'right'`: dragging right increases width (left sidebar, left split column)
   * - `'left'`: dragging left increases width (right agent panel)
   */
  side?: 'left' | 'right'
  onResize: (nextWidth: number) => void
  onReset: () => void
  className?: string
}): React.JSX.Element {
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null)

  useEffect(() => {
    if (!dragging) return
    const prevCursor = document.body.style.cursor
    const prevSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    const onMove = (event: PointerEvent): void => {
      const state = dragRef.current
      if (!state) return
      const delta = event.clientX - state.startX
      const next = side === 'right' ? state.startWidth + delta : state.startWidth - delta
      onResize(next)
    }

    const onUp = (): void => {
      dragRef.current = null
      setDragging(false)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      document.body.style.cursor = prevCursor
      document.body.style.userSelect = prevSelect
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [dragging, onResize, side])

  return (
    <div
      role="separator"
      aria-label={ariaLabel}
      aria-orientation="vertical"
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title="Drag to resize · Double-click to reset"
      onDoubleClick={onReset}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        dragRef.current = { startX: event.clientX, startWidth: value }
        setDragging(true)
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          onResize(side === 'right' ? value + KEYBOARD_STEP_PX : value - KEYBOARD_STEP_PX)
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault()
          onResize(side === 'right' ? value - KEYBOARD_STEP_PX : value + KEYBOARD_STEP_PX)
        } else if (event.key === 'Home') {
          event.preventDefault()
          onReset()
        }
      }}
      className={`group relative z-20 w-px shrink-0 cursor-col-resize bg-outline-variant outline-none select-none focus-visible:bg-primary ${className}`}
    >
      {/* Generous invisible hit area like VS Code sashes */}
      <span aria-hidden className="absolute inset-y-0 -right-1.5 -left-1.5" />
      {/* Active / hover highlight line */}
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-y-0 left-1/2 w-[3px] -translate-x-1/2 transition-opacity duration-150 ease-out ${
          dragging
            ? 'bg-primary opacity-100'
            : 'bg-primary/60 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
        }`}
      />
    </div>
  )
}
