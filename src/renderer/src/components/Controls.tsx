import { ChevronDown } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface SegmentedTabOption<T extends string> {
  value: T
  label: React.ReactNode
  /** Plain string key used to re-measure pill width when dynamic labels (like counts) change. */
  measureKey?: string
}

/**
 * affectUI segmented tab control with a smoothly gliding active indicator pill.
 * Uses measured layout geometry (`offsetLeft` / `offsetWidth`) so switching tabs glides
 * smoothly rather than jumping between static boxes.
 */
export function SegmentedTabs<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  className = ''
}: {
  ariaLabel: string
  options: Array<SegmentedTabOption<T>>
  value: T
  onChange: (value: T) => void
  className?: string
}): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonMapRef = useRef<Map<T, HTMLButtonElement>>(new Map())
  const [pill, setPill] = useState<{ left: number; width: number; animate: boolean } | null>(null)
  const hasMeasuredRef = useRef(false)

  const measureKey = options.map((o) => `${o.value}:${o.measureKey ?? ''}`).join('|')

  const measure = useCallback(
    (animate: boolean) => {
      const activeBtn = buttonMapRef.current.get(value)
      if (!activeBtn) return
      const width = activeBtn.offsetWidth
      const left = activeBtn.offsetLeft
      if (width <= 0) return
      setPill((prev) => {
        if (prev && prev.left === left && prev.width === width && prev.animate === animate) {
          return prev
        }
        return { left, width, animate }
      })
      hasMeasuredRef.current = true
    },
    [value]
  )

  useLayoutEffect(() => {
    measure(hasMeasuredRef.current)
  }, [measure, measureKey])

  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => measure(false))
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure])

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`tab-bar relative ${className}`}
    >
      {pill && (
        <span
          aria-hidden
          className={`pointer-events-none absolute top-1 bottom-1 left-0 rounded-[6px] border border-outline-variant bg-surface-lowest shadow-2xs ${
            pill.animate
              ? 'transition-[transform,width] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none'
              : ''
          }`}
          style={{
            width: `${pill.width}px`,
            transform: `translate3d(${pill.left}px, 0, 0)`
          }}
        />
      )}
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            ref={(node) => {
              if (node) buttonMapRef.current.set(option.value, node)
              else buttonMapRef.current.delete(option.value)
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(option.value)}
            className={`tab-item relative z-10 whitespace-nowrap tabular-nums transition-colors duration-200 ease-out ${
              selected
                ? pill
                  ? 'text-on-surface'
                  : 'border border-outline-variant bg-surface-lowest text-on-surface'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Custom-chevron native `<select>` with balanced horizontal padding and clean focus states.
 */
export function SelectField({
  size = 'md',
  wrapperClassName = '',
  className = '',
  children,
  ...props
}: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> & {
  size?: 'sm' | 'md'
  wrapperClassName?: string
}): React.JSX.Element {
  const sizeClass = size === 'sm' ? 'py-1.5 pl-3 pr-8 text-xs' : 'py-2 pl-3 pr-9 text-[13px]'
  const iconClass = size === 'sm' ? 'right-2.5 size-3.5' : 'right-3 size-4'

  return (
    <div className={`relative inline-flex items-center ${wrapperClassName}`}>
      <select
        {...props}
        className={`input-field w-full cursor-pointer appearance-none leading-[18px] ${sizeClass} ${className}`}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className={`pointer-events-none absolute text-on-surface-variant transition-colors duration-150 ${iconClass}`}
      />
    </div>
  )
}
