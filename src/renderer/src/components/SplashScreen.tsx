import { ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { StackOwlEmblem } from './BrandMark'

const STAGES = [
  'Initializing local sandbox…',
  'Secret redaction & network guard active',
  'Ready for incident triage'
] as const

const STAGE_TWO_MS = 420
const STAGE_THREE_MS = 900
const MIN_DISPLAY_MS = 1350
const EXIT_DURATION_MS = 280

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Architectural launch splash overlay matching the StackOwl affectUI design system.
 * Choreographs emblem entrance, stacked trace tiers, and security readiness before fading cleanly
 * into the main workspace. Clicking anywhere or pressing Escape dismisses immediately.
 */
export function SplashScreen({
  ready,
  version,
  onDone
}: {
  ready: boolean
  version: string | null
  onDone: () => void
}): React.JSX.Element {
  const [stage, setStage] = useState(0)
  const [minElapsed, setMinElapsed] = useState(() => prefersReducedMotion())
  const [dismissed, setDismissed] = useState(false)

  const exiting = dismissed || (ready && minElapsed)

  const beginExit = useCallback(() => {
    setDismissed(true)
  }, [])

  // Progress through initialization beats.
  useEffect(() => {
    if (prefersReducedMotion()) return
    const t1 = window.setTimeout(() => setStage(1), STAGE_TWO_MS)
    const t2 = window.setTimeout(() => setStage(2), STAGE_THREE_MS)
    const t3 = window.setTimeout(() => setMinElapsed(true), MIN_DISPLAY_MS)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.clearTimeout(t3)
    }
  }, [])

  // Notify parent after the exit transition finishes.
  useEffect(() => {
    if (!exiting) return
    const delay = prefersReducedMotion() ? 0 : EXIT_DURATION_MS
    const t = window.setTimeout(onDone, delay)
    return () => window.clearTimeout(t)
  }, [exiting, onDone])

  // Allow keyboard dismissal (Esc / Enter / Space).
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        beginExit()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [beginExit])

  const progress = exiting ? 100 : stage === 0 ? 34 : stage === 1 ? 72 : 100
  const shortVersion = version ? `v${version.replace(/^v/, '')}` : null

  return (
    <div
      data-testid="splash-screen"
      onClick={beginExit}
      className={`splash-backdrop fixed inset-0 z-50 flex flex-col items-center justify-center bg-surface px-6 select-none transition-all duration-[280ms] ease-[cubic-bezier(0.2,0,0,1)] ${
        exiting ? 'pointer-events-none scale-[1.015] opacity-0' : 'opacity-100'
      }`}
    >
      {/* Subtle architectural coordinate grid */}
      <div
        aria-hidden
        className="splash-grid pointer-events-none absolute inset-0 opacity-85 dark:opacity-65"
      />

      {/* Center Emblem + Identity */}
      <div className="relative flex flex-col items-center gap-6 text-center">
        <div className="relative flex items-center justify-center">
          {/* Expanding signal halo */}
          <span
            aria-hidden
            className="splash-ring pointer-events-none absolute size-28 rounded-[30px] border border-outline-variant"
          />
          <div className="splash-emblem-enter relative rounded-[26px] shadow-sm [--on-primary:#fafafa] [--primary:#18181b] dark:[--on-primary:#fafafa] dark:[--primary:#27272e]">
            <StackOwlEmblem className="size-24" animated />
          </div>
        </div>

        <div className="splash-copy-enter flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-2.5">
            <span className="font-headline text-[30px] leading-[36px] font-semibold tracking-[-0.6px] text-on-surface">
              StackOwl
            </span>
            {shortVersion && <span className="badge-numeric">{shortVersion}</span>}
          </div>
          <p className="text-body-sm text-on-surface-variant">
            Local-first incident triage console
          </p>
        </div>

        {/* Precision readiness rail */}
        <div className="splash-copy-enter flex w-64 flex-col items-center gap-2.5">
          <div className="h-1 w-full overflow-hidden rounded-full bg-surface-high">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 ease-[cubic-bezier(0.2,0,0,1)]"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex items-center gap-1.5 text-label-sm text-on-surface-variant">
            <ShieldCheck className="size-3.5 text-success" aria-hidden />
            <span className="tabular-nums">{STAGES[stage]}</span>
          </div>
        </div>
      </div>

      {/* Subtle footer skip hint */}
      <div className="absolute bottom-6 text-label-sm text-on-surface-variant/70">
        Click or press Esc to continue
      </div>
    </div>
  )
}
