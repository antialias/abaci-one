/**
 * Minutes for the parts of a practice plan (practice-kinds A28.3).
 *
 * A part's minutes are `durationMinutes × (share / Σ shares)`: the division
 * first, which is today's order (`session-planner.ts`, the normalized weight
 * times the length). `durationMinutes × share / Σ` differs in the last bit
 * (20/3 against 10 × (2/3)) and changes an item count, so nothing here
 * multiplies first.
 *
 * A part under the floor sits out, the smallest first, until every part left
 * has the floor or one part is left. Minutes stay unrounded: the item count
 * takes them as they are; what a row stores and a tile shows is
 * `displayMinutes`.
 *
 * Pure and client-safe: the session planner and the start screen share it.
 */

export const FLOOR_MINUTES = 2

/** The floor is tested with this tolerance, so a part that is exactly a fifth of 10 minutes runs. */
export const FLOOR_TOLERANCE = 1e-9

export interface Allotment {
  key: string
  share: number
  /** `share / Σ running shares`: the part's fraction of the length */
  fraction: number
  /** `durationMinutes × fraction`, unrounded */
  minutes: number
}

export interface SatOut {
  key: string
  reason: 'too-short'
}

export interface Allotted {
  running: Allotment[]
  satOut: SatOut[]
}

function split(
  parts: readonly { key: string; share: number }[],
  durationMinutes: number
): Allotment[] {
  // Summed in plan order from 0, as today's `reduce` sums the enabled weights
  let total = 0
  for (const part of parts) total += part.share
  return parts.map((part) => {
    const fraction = part.share / total
    return { key: part.key, share: part.share, fraction, minutes: durationMinutes * fraction }
  })
}

/**
 * The running parts and their minutes, and the parts that sit out because
 * they would be under `floor`. Ties for the smallest: the later in plan order
 * sits out. A single part never sits out.
 */
export function allotMinutes(
  parts: readonly { key: string; share: number }[],
  durationMinutes: number,
  floor: number = FLOOR_MINUTES
): Allotted {
  let running = [...parts]
  const satOut: SatOut[] = []
  for (;;) {
    const allotted = split(running, durationMinutes)
    if (running.length <= 1) return { running: allotted, satOut }
    let smallest = -1
    for (let i = 0; i < allotted.length; i++) {
      if (allotted[i].minutes >= floor - FLOOR_TOLERANCE) continue
      if (smallest < 0 || allotted[i].minutes <= allotted[smallest].minutes) smallest = i
    }
    if (smallest < 0) return { running: allotted, satOut }
    satOut.push({ key: running[smallest].key, reason: 'too-short' })
    running = running.filter((_, i) => i !== smallest)
  }
}

/** The minutes a row stores and a tile shows: rounded, as today's `estimatedMinutes`. */
export function displayMinutes(minutes: number): number {
  return Math.round(minutes)
}
