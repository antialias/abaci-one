/**
 * The glitch notes' line icons (images 1–5): 16 px, stroked in the note's
 * colour, no fill. Decorative: the text says everything (`aria-hidden`).
 */

const base = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  focusable: false,
}

/** Two arrows chasing round (images 1, 3, 5): the screen caught up */
export function RefreshIcon() {
  return (
    <svg {...base} aria-hidden="true" data-icon="refresh">
      <path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" />
      <path d="M4 3v5h5" />
      <path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" />
      <path d="M20 21v-5h-5" />
    </svg>
  )
}

/** A four-point sparkle (image 2): you were right */
export function SparkleIcon() {
  return (
    <svg {...base} aria-hidden="true" data-icon="sparkle">
      <path d="M12 3c.5 4.5 2.5 6.5 9 9-6.5 2.5-8.5 4.5-9 9-.5-4.5-2.5-6.5-9-9 6.5-2.5 8.5-4.5 9-9z" />
    </svg>
  )
}

/** A cloud (image 4): an answer waiting to be saved */
export function CloudIcon() {
  return (
    <svg {...base} aria-hidden="true" data-icon="cloud">
      <path d="M7 18h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.3 10.1 4 4 0 0 0 7 18z" />
    </svg>
  )
}
