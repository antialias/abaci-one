/**
 * The stall cue's scheduler (A45): at most one cue per problem, at the first
 * moment both hold: the problem's own clock (which leaves out paused and
 * hidden time) is past its stall time, and the kid has made no input for
 * `FOCUS_LIGHT.stallQuietMs`. One timer, armed from those two known times and
 * armed again when either moves (an input, a resume, a new problem); never a
 * polling loop.
 */

import { FOCUS_LIGHT } from './lightOf'

/** The problem being watched; null while no cue may come (paused, hidden, covered, not taking answers) */
export interface StallWatch {
  /** The problem on screen: a new key may cue again */
  key: string
  /** When its clock started (epoch ms) */
  startedAt: number
  /** Time left out of its clock so far (paused, hidden) */
  excludedMs: number
  /** Its stall time */
  stallMs: number
}

/** When the cue is due: past the stall time, and quiet for long enough */
export function stallCueDueAt(watch: StallWatch, lastInputAt: number): number {
  return Math.max(
    watch.startedAt + watch.excludedMs + watch.stallMs,
    lastInputAt + FOCUS_LIGHT.stallQuietMs
  )
}

export interface StallCue {
  /** What is on screen now (null: no cue may come) */
  watch(next: StallWatch | null): void
  /** The kid touched a key, the pad or a bead */
  input(at?: number): void
  dispose(): void
}

export function createStallCue({
  onCue,
  now = () => Date.now(),
}: {
  onCue: (key: string) => void
  now?: () => number
}): StallCue {
  let watching: StallWatch | null = null
  let lastInputAt = Number.NEGATIVE_INFINITY
  let cuedKey: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const clear = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const arm = () => {
    clear()
    const w = watching
    if (!w || cuedKey === w.key) return
    const due = stallCueDueAt(w, lastInputAt)
    timer = setTimeout(
      () => {
        timer = null
        if (watching !== w) return
        cuedKey = w.key
        onCue(w.key)
      },
      Math.max(0, due - now())
    )
  }

  return {
    watch(next) {
      watching = next
      arm()
    },
    input(at = now()) {
      lastInputAt = at
      arm()
    },
    dispose() {
      clear()
      watching = null
    },
  }
}
