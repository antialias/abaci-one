/**
 * Number size's ladder (number size N1): the digits of the widest term at
 * each level, level 1 first. Level L means the kid's ordinary problems are
 * `SIZES[L − 1]` digits wide and the part's stretch problems reach one step
 * wider, `SIZES[L]`. The third step (4 digits) waits on the number audio and
 * the rods (N10). Pure, client-safe.
 */

/** Digits of the widest term at each level, level 1 first */
export const SIZES = [2, 3] as const

export const SIZE_STEPS = SIZES.length

function clampLevel(level: number): number {
  return Math.min(SIZE_STEPS, Math.max(1, Math.round(level)))
}

/** The digits of the widest ordinary term at a level (clamped to the ladder) */
export function sizeDigitsAt(level: number): number {
  return SIZES[clampLevel(level) - 1]
}

/** The digits a stretch problem reaches at a level; null at the top */
export function stretchDigitsAt(level: number): number | null {
  const l = clampLevel(level)
  return l < SIZE_STEPS ? SIZES[l] : null
}

/** C85: `2-digit numbers` */
export function sizeLabel(level: number): string {
  return `${sizeDigitsAt(level)}-digit numbers`
}

export const SIZE_LABELS: readonly string[] = SIZES.map((_, i) => sizeLabel(i + 1))

/**
 * The candidate terms a step draws instead of enumerating the range
 * (`ProblemConstraints.sampleCandidates`, N4): none up to 2 digits (today's
 * enumeration), 120 at 3, 200 from 4
 */
export function sampleCandidatesFor(digits: number): number | undefined {
  if (digits <= 2) return undefined
  return digits === 3 ? 120 : 200
}

/** The highest level whose ordinary terms fit `widestTermDigits` (at least 1) */
export function levelCapForDigits(widestTermDigits: number): number {
  return Math.max(1, SIZES.filter((d) => d <= widestTermDigits).length)
}
