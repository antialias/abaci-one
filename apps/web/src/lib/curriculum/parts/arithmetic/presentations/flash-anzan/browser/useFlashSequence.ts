'use client'

/**
 * The flash itself (K8): a 700 ms lead-in with nothing on the card, then
 * each term for 80 % of its interval and a blank card for the last 20 %,
 * then done. It runs only while `showing` is true; if `showing` turns false
 * before it is done it stops, and when `showing` is true again it plays
 * again from its first term and counts a replay. Once it is done,
 * `watchAgain` (the kid's Watch again, A43) plays the same terms again from
 * the lead-in at the same pace and counts `again`, apart from `replays`. A
 * new `runKey` (another try) starts it afresh. One timeout per step, cleared
 * on cleanup: no interval, no polling.
 */

import { useCallback, useEffect, useState } from 'react'

/** The card stays blank this long before the first term */
export const LEAD_IN_MS = 700
/** A term shows for this share of its interval; the card is blank for the rest */
export const SHOW_FRACTION = 0.8

export type FlashStep = 'idle' | 'lead' | 'term' | 'gap' | 'done'

export interface FlashSequence {
  step: FlashStep
  /** The term on the card (`term`), or the one just shown (`gap`) */
  index: number
  /** Times the flash started again from its first term because it stopped (a pause, a cover) */
  replays: number
  /** Times the kid asked to watch the flash again once it was done (A43) */
  again: number
  /** When each term of this run appeared, ms after the run began */
  termsRevealedAtMs: number[]
  /** When the last term went blank (epoch ms): the answer's clock starts there */
  lastBlankAt: number | null
}

interface State extends FlashSequence {
  key: string | undefined
  /** When this run began (epoch ms) */
  startedAt: number
  /** The run stopped before it was done; the next start is a replay */
  interrupted: boolean
}

function initial(key: string | undefined): State {
  return {
    key,
    step: 'idle',
    index: 0,
    replays: 0,
    again: 0,
    termsRevealedAtMs: [],
    lastBlankAt: null,
    startedAt: 0,
    interrupted: false,
  }
}

/** The state after the current step's time is up */
function advance(s: State, termCount: number, now: number): State {
  switch (s.step) {
    case 'lead':
      return { ...s, step: 'term', index: 0, termsRevealedAtMs: [now - s.startedAt] }
    case 'term':
      return {
        ...s,
        step: 'gap',
        lastBlankAt: s.index === termCount - 1 ? now : s.lastBlankAt,
      }
    case 'gap':
      return s.index + 1 >= termCount
        ? { ...s, step: 'done' }
        : {
            ...s,
            step: 'term',
            index: s.index + 1,
            termsRevealedAtMs: [...s.termsRevealedAtMs, now - s.startedAt],
          }
    default:
      return s
  }
}

function delayOf(step: FlashStep, perTermMs: number): number {
  if (step === 'lead') return LEAD_IN_MS
  const shown = Math.round(perTermMs * SHOW_FRACTION)
  return step === 'term' ? shown : perTermMs - shown
}

export function useFlashSequence({
  runKey,
  termCount,
  perTermMs,
  showing,
}: {
  /** The try the flash is for; undefined = none */
  runKey: string | undefined
  termCount: number
  perTermMs: number
  showing: boolean
}): FlashSequence & {
  /** Play the flash again from the lead-in; only once it is done (A43) */
  watchAgain: () => void
} {
  const [state, setState] = useState<State>(() => initial(runKey))
  // Another try: start afresh (adjusting state while rendering, not in an effect)
  const current = state.key === runKey ? state : initial(runKey)
  if (current !== state) setState(current)

  const { step, key } = current
  useEffect(() => {
    if (key === undefined || step === 'done' || termCount === 0) return
    if (!showing) {
      // Stopped mid-flash: the card goes blank and the run starts over when shown again
      if (step !== 'idle') {
        setState((s) => (s.key === key ? { ...s, step: 'idle', interrupted: true } : s))
      }
      return
    }
    if (step === 'idle') {
      setState((s) =>
        s.key === key && s.step === 'idle'
          ? {
              ...s,
              step: 'lead',
              index: 0,
              startedAt: Date.now(),
              termsRevealedAtMs: [],
              lastBlankAt: null,
              replays: s.interrupted ? s.replays + 1 : s.replays,
              interrupted: false,
            }
          : s
      )
      return
    }
    const timer = setTimeout(
      () => {
        setState((s) => (s.key === key ? advance(s, termCount, Date.now()) : s))
      },
      delayOf(step, perTermMs)
    )
    return () => clearTimeout(timer)
  }, [key, step, current.index, showing, termCount, perTermMs])

  // Watch again (A43): back to the start, as a stop does, but counted as the
  // kid's own ask (not a replay); the effect above then runs the lead-in
  const watchAgain = useCallback(() => {
    setState((s) =>
      s.key === key && s.step === 'done'
        ? { ...s, step: 'idle', again: s.again + 1, interrupted: false }
        : s
    )
  }, [key])

  return {
    step: current.step,
    index: current.index,
    replays: current.replays,
    again: current.again,
    termsRevealedAtMs: current.termsRevealedAtMs,
    lastBlankAt: current.lastBlankAt,
    watchAgain,
  }
}
