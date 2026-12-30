import { useId } from 'react'

/**
 * Minimalist geometric StackOwl brand mark.
 * Combines the vigilant owl brow/aperture eyes with stacked horizontal trace shield bars.
 */
export function StackOwlMark({
  className,
  showSignal = false
}: {
  className?: string
  /** Highlights the iris cores with the live-daemon emerald semantic dot. */
  showSignal?: boolean
}): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      {/* Owl crest & vigilant brow */}
      <path
        d="M3.5 4.25L8.25 6.75C9.4 6.1 10.65 5.75 12 5.75C13.35 5.75 14.6 6.1 15.75 6.75L20.5 4.25L19.4 8.2C20.1 9.2 20.5 10.45 20.5 11.9V13H3.5V11.9C3.5 10.45 3.9 9.2 4.6 8.2L3.5 4.25Z"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path
        d="M5.2 6.4L12 9.45L18.8 6.4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Aperture eyes */}
      <circle cx="8.8" cy="10.45" r="1.35" fill={showSignal ? 'var(--success)' : 'currentColor'} />
      <circle cx="15.2" cy="10.45" r="1.35" fill={showSignal ? 'var(--success)' : 'currentColor'} />
      {/* Diamond beak */}
      <path d="M12 11.35L13 12.65L12 13.85L11 12.65L12 11.35Z" fill="currentColor" />
      {/* Stacked trace shield bars */}
      <path d="M4.75 15.75H19.25" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
      <path d="M7.25 18.65H16.75" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <path d="M10.1 21.35H13.9" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  )
}

/**
 * Full architectural StackOwl squircle emblem matching the native app icon.
 * Supports staggered motion choreography for the splash screen.
 */
export function StackOwlEmblem({
  className,
  animated = false
}: {
  className?: string
  animated?: boolean
}): React.JSX.Element {
  const clipId = useId()

  return (
    <svg
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      <defs>
        <clipPath id={clipId}>
          <path d="M28 28.5L52 39.75C56.25 36.5 60 35.25 64 35.25C68 35.25 71.75 36.5 76 39.75L100 28.5L95 44.75C98 49 99.5 54.25 99.5 60.75V65.75H28.5V60.75C28.5 54.25 30 49 33 44.75L28 28.5Z" />
        </clipPath>
      </defs>

      {/* Squircle emblem housing */}
      <rect
        x="4"
        y="4"
        width="120"
        height="120"
        rx="28"
        className="fill-primary stroke-outline-variant"
        strokeWidth="1.5"
      />

      {/* Precision corner ticks */}
      <path
        d="M21 17H17V21M107 17H111V21M21 111H17V107M107 111H111V107"
        className="stroke-on-primary/20"
        strokeWidth="1.25"
        strokeLinecap="round"
      />

      {/* Owl crown & silhouette */}
      <path
        d="M28 28.5L52 39.75C56.25 36.5 60 35.25 64 35.25C68 35.25 71.75 36.5 76 39.75L100 28.5L95 44.75C98 49 99.5 54.25 99.5 60.75V65.75H28.5V60.75C28.5 54.25 30 49 33 44.75L28 28.5Z"
        className={`fill-on-primary ${animated ? 'splash-mark-reveal' : ''}`}
      />

      {/* Recessed eye sockets */}
      <circle cx="48.25" cy="54.25" r="9.75" className="fill-primary" />
      <circle cx="79.75" cy="54.25" r="9.75" className="fill-primary" />

      {/* Aperture rings */}
      <circle cx="48.25" cy="54.25" r="5.5" className="stroke-on-primary" strokeWidth="2" />
      <circle cx="79.75" cy="54.25" r="5.5" className="stroke-on-primary" strokeWidth="2" />

      {/* Live-daemon emerald iris cores */}
      <circle
        cx="48.25"
        cy="54.25"
        r="2.25"
        className={`fill-success ${animated ? 'splash-eye-pulse' : ''}`}
      />
      <circle
        cx="79.75"
        cy="54.25"
        r="2.25"
        className={`fill-success ${animated ? 'splash-eye-pulse' : ''}`}
      />

      {/* Clipped V-brow slice */}
      <path
        d="M25.5 33.25L64 50.5L102.5 33.25"
        className="stroke-primary"
        strokeWidth="3.5"
        strokeLinejoin="miter"
        clipPath={`url(#${clipId})`}
      />

      {/* Diamond beak */}
      <path d="M64 56.75L68.5 63L64 69L59.5 63L64 56.75Z" className="fill-primary" />
      <path d="M64 59.25L66.5 63L64 66.5L61.5 63L64 59.25Z" className="fill-on-primary" />

      {/* Stacked trace shield tiers */}
      <g className={animated ? 'splash-bar-1' : ''}>
        <path
          d="M29.25 72H98.75C97.75 76.75 96 81.25 93.5 85.25H34.5C32 81.25 30.25 76.75 29.25 72Z"
          className="fill-on-primary"
        />
        <rect x="41.5" y="76.75" width="45" height="3.75" rx="1.875" className="fill-primary" />
      </g>
      <path
        d="M38.25 90.25H89.75C86.25 94.75 81.75 98.5 76.5 101.5H51.5C46.25 98.5 41.75 94.75 38.25 90.25Z"
        className={`fill-on-primary/90 ${animated ? 'splash-bar-2' : ''}`}
      />
      <path
        d="M55.75 105.5H72.25L64 110.75L55.75 105.5Z"
        className={`fill-on-primary/75 ${animated ? 'splash-bar-3' : ''}`}
      />
    </svg>
  )
}
