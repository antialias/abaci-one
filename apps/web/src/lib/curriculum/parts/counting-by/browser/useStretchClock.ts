'use client'

/**
 * Counting by's check-in timer (counting by CB5): while a stretch's prompt
 * shows, one `setTimeout` for the budget; when it fires, the screen asks
 * "Where are you now?". Stopped (cleared) whenever the prompt is not
 * showing, the tab is hidden or the session is covered, and re-armed in
 * full when it shows again; a timed check-in re-arms it from the kid's last
 * known index. At most three timed check-ins a stretch: after the third it
 * is not armed again.
 *
 * And the kind's own idle pause (CB5.3): a timed check-in card left
 * untouched for 90 s pauses the session once, with no stats. A key typed or
 * a resume starts that wait again.
 *
 * A bounded wait on the kid, not a race fix: no interval, no polling.
 */

import { useEffect, useRef } from 'react'

/** The most timed check-ins one stretch asks for (CB5.3; the server keeps at most this many) */
export const MAX_TIMED = 3
/** The shortest budget, whatever the pace (CB5.2) */
export const MIN_BUDGET_MS = 20_000
/** A timed check-in card untouched this long pauses the session (CB5.3) */
export const IDLE_PAUSE_MS = 90_000

/**
 * The budget (CB5.2): twice the kid's pace for the additions still to do,
 * plus 10 s, and never under 20 s. It is for a lost kid, not a slow one.
 */
export function budgetMs(secondsPerAddition: number, remainingAdditions: number): number {
  return Math.max(
    MIN_BUDGET_MS,
    Math.max(0, remainingAdditions) * secondsPerAddition * 2 * 1000 + 10_000
  )
}

export function useStretchClock({
  runKey,
  running,
  secondsPerAddition,
  remainingAdditions,
  timedSoFar,
  onDue,
  idle,
  idleKey,
  onIdle,
}: {
  /** The try the clock is for; undefined = none */
  runKey: string | undefined
  /** The prompt is showing: the stage is the prompt, the item is showing and the tab visible */
  running: boolean
  secondsPerAddition: number
  /** `count` − the kid's last known index */
  remainingAdditions: number
  /** Timed check-ins already made in the stretch */
  timedSoFar: number
  /** The budget ran out: ask where the kid is */
  onDue: (runKey: string) => void
  /** A timed check-in card is up, showing, and the session not paused */
  idle: boolean
  /** Changes when the kid touches the card (a key) or the session resumes: the wait starts again */
  idleKey: string
  /** The card was left untouched: pause */
  onIdle: () => void
}): void {
  const due = useRef(onDue)
  due.current = onDue
  const idled = useRef(onIdle)
  idled.current = onIdle

  const budget = budgetMs(secondsPerAddition, remainingAdditions)
  const armed = runKey !== undefined && running && timedSoFar < MAX_TIMED
  useEffect(() => {
    if (!armed || runKey === undefined) return
    const timer = setTimeout(() => due.current(runKey), budget)
    return () => clearTimeout(timer)
  }, [armed, runKey, budget, timedSoFar])

  useEffect(() => {
    if (!idle) return
    const timer = setTimeout(() => idled.current(), IDLE_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [idle, idleKey])
}
