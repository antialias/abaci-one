/**
 * A line's mark on the kid's report (A58, the owner's sketch): yes a full
 * green dot, getting there a half-filled amber one, not yet a red ring, and
 * "not enough yet" (or no mark set) a dashed grey ring.
 */

import type { LineState } from '@/lib/curriculum/kid-report/reading'

export const MARK_COLORS = {
  yes: '#2e9e6b',
  part: '#e2a31b',
  no: '#d9573e',
  grey: '#b9b3a3',
} as const

export function MarkIcon({ state, size = 20 }: { state: LineState; size?: number }) {
  const r = 8
  const common = { width: size, height: size, viewBox: '0 0 20 20' } as const
  switch (state) {
    case 'yes':
      return (
        <svg {...common} aria-hidden="true" data-mark="yes">
          <circle cx="10" cy="10" r={r + 1} fill={MARK_COLORS.yes} />
        </svg>
      )
    case 'getting-there':
      return (
        <svg {...common} aria-hidden="true" data-mark="getting-there">
          <circle cx="10" cy="10" r={r} fill="#fff" stroke={MARK_COLORS.part} strokeWidth="2" />
          <path d={`M10 2 A8 8 0 0 0 10 18 Z`} fill={MARK_COLORS.part} />
        </svg>
      )
    case 'not-yet':
      return (
        <svg {...common} aria-hidden="true" data-mark="not-yet">
          <circle cx="10" cy="10" r={r - 0.5} fill="none" stroke={MARK_COLORS.no} strokeWidth="3" />
        </svg>
      )
    default:
      return (
        <svg {...common} aria-hidden="true" data-mark={state}>
          <circle
            cx="10"
            cy="10"
            r={r}
            fill="none"
            stroke={MARK_COLORS.grey}
            strokeWidth="2"
            strokeDasharray="3.2 3"
          />
        </svg>
      )
  }
}
