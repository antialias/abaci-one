'use client'

/**
 * The focus light's live side (A45), run by the session shell: the level the
 * screen shows, the live stall, the stall cue, and the reward's sound and
 * sparkle. The page draws the level and the cue as attributes on the
 * practice shell (`data-light`, `data-stalled`; `FocusLight.css`).
 *
 * - The level is `lightOf` over the plan's saved tries and the screen's own
 *   verdicts of tries not saved yet, so it steps on the screen's verdict and
 *   settles on the server's (once a try is saved, its saved verdict is used).
 * - Live stall: once the problem's own clock (elapsed less paused and hidden
 *   time, the clock the shell records with) passes its stall time, one level
 *   less (what `lightOf` will say once that try lands). No timer runs while
 *   the session is paused or the tab hidden; it is armed again on the resume
 *   and when the tab shows. Opening help cancels it for that try (a helped
 *   try holds the light).
 * - The stall cue: once per problem, past the stall time and quiet for 4 s;
 *   it ends on any input (a tap, a key, or the answer changing by any route:
 *   the camera reader, the remote control), an answer or a pause.
 *
 * Timers are armed from known times (the problem's start, the last input);
 * nothing polls.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import {
  type LightLevel,
  type LightTry,
  lightOf,
  lightTriesOf,
  paceFor,
  stallTimeOf,
} from './lightOf'
import { practiceSounds } from './practiceSounds'
import { createStallCue, type StallCue } from './stallCue'

export interface FocusLightState {
  level: LightLevel
  stalled: boolean
  /** Help is open: the light is not drawn (its level is kept for when help closes) */
  helpOpen: boolean
}

/**
 * The answer in progress, from the observer broadcast a kind makes: every
 * kind fills that field, and it changes however the answer was set (a key, a
 * tap, the camera reader, the remote control). The stall cue counts any
 * change of it as input. Read here, not in the kind-blind shell.
 */
export function answerInProgressOf(broadcast: { studentAnswer?: string } | null): string | null {
  return broadcast?.studentAnswer ?? null
}

/** The sparkle under the answer: where, and which (a new key each right answer) */
export interface Sparkle {
  key: number
  x: number
  y: number
}

/** The problem whose clock is running (the lifecycle's attempt) */
export interface WatchedTry {
  tryId: string
  startTime: number
  accumulatedPauseMs: number
  /** Its part's presentation */
  presentation: string
}

export interface UseFocusLightOptions {
  parts: readonly SessionPart[]
  results: readonly SlotResult[]
  /** The outbox's tries (pending, then landed in this tab), by id; dropped ones flagged */
  outboxTries: readonly { tryId: string; dropped?: boolean }[]
  /** The problem on screen, or null */
  current: WatchedTry | null
  /**
   * A cue may come: the item is showing and taking answers (no pause, no
   * help, no cover, the paced kinds' sequence done)
   */
  cueAllowed: boolean
  /** The session is paused (the lifecycle's pause: the problem's clock is stopped) */
  paused: boolean
  /** Help is open on the problem on screen */
  helpOpen: boolean
  /** The answer in progress as the observer's broadcast has it, or null */
  answer: string | null
  onChange?: (state: FocusLightState) => void
}

/**
 * The problem's rectangle: the reward sits centred just under its bottom
 * edge. A kind whose container is larger than the box the kid sees marks that
 * box `data-focus-box` (Counting by's trail).
 */
function problemRect(): DOMRect | null {
  const items = document.querySelectorAll(
    '[data-component="active-session"] [data-element="problem-container"]'
  )
  const el = items[items.length - 1]
  if (!el) return null
  return (el.querySelector('[data-focus-box]') ?? el).getBoundingClientRect()
}

export function useFocusLight({
  parts,
  results,
  outboxTries,
  current,
  cueAllowed,
  paused,
  helpOpen,
  answer,
  onChange,
}: UseFocusLightOptions) {
  // The screen's own verdicts of the tries it sent (first tries, retries,
  // skips, time-ups; a do-over waits for its save)
  const [screenTries, setScreenTries] = useState<(LightTry & { tryId: string })[]>([])
  // A screen verdict counts while its try is in the outbox (pending, or
  // landed in this tab) and before the outbox has it at all (the verdict can
  // show as the write is queued); once the outbox has let it go it counts
  // only as a saved try (a dropped write never lands)
  const seenInOutbox = useRef(new Set<string>())
  const live = useMemo(() => {
    const ids = new Set<string>()
    for (const t of outboxTries) {
      seenInOutbox.current.add(t.tryId)
      if (!t.dropped) ids.add(t.tryId)
    }
    return ids
  }, [outboxTries])
  const tries = useMemo(
    () =>
      lightTriesOf(
        parts,
        results,
        screenTries.filter((t) => live.has(t.tryId) || !seenInOutbox.current.has(t.tryId))
      ),
    [parts, results, screenTries, live]
  )
  const level = lightOf(tries).level

  const tryId = current?.tryId ?? null
  const answered = useMemo(
    () =>
      tryId !== null &&
      (screenTries.some((t) => t.tryId === tryId) || results.some((r) => r.tryId === tryId)),
    [tryId, screenTries, results]
  )
  const presentation = current?.presentation ?? null
  const stallMs = useMemo(
    () => (presentation ? stallTimeOf(paceFor(tries, presentation)) : 0),
    [tries, presentation]
  )

  // The tab's visibility (no cue while it is hidden)
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden')
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  // Help opened on this try: its live stall is cancelled (the light holds in help)
  const [helpedOf, setHelpedOf] = useState<string | null>(null)
  useEffect(() => {
    if (helpOpen && tryId !== null) setHelpedOf(tryId)
  }, [helpOpen, tryId])
  const helped = helpedOf !== null && helpedOf === tryId

  // Live stall, on the problem's own clock: while it runs (not paused, the
  // tab showing), due when elapsed less the paused and hidden time folded in
  // so far reaches the stall time. The lifecycle folds a pause or a hidden
  // span into `accumulatedPauseMs` in the same update that ends it, so the
  // re-armed timer reads the clock as the shell will record it.
  const [liveStallOf, setLiveStallOf] = useState<string | null>(null)
  const startTime = current?.startTime
  const pausedMs = current?.accumulatedPauseMs
  const clockRunning = !paused && visible
  useEffect(() => {
    if (tryId === null || startTime === undefined || pausedMs === undefined) return
    if (answered || helped || !clockRunning) return
    const due = startTime + pausedMs + stallMs
    const timer = setTimeout(() => setLiveStallOf(tryId), Math.max(0, due - Date.now()))
    return () => clearTimeout(timer)
  }, [tryId, startTime, pausedMs, stallMs, answered, helped, clockRunning])
  const liveStalled = liveStallOf !== null && liveStallOf === tryId && !answered && !helped
  const shownLevel = (liveStalled ? Math.max(0, level - 1) : level) as LightLevel

  // The stall cue
  const [cuedOf, setCuedOf] = useState<string | null>(null)
  const cueRef = useRef<StallCue | null>(null)
  if (cueRef.current === null) {
    cueRef.current = createStallCue({
      onCue: (key) => {
        setCuedOf(key)
        practiceSounds.call()
      },
    })
  }
  useEffect(() => () => cueRef.current?.dispose(), [])
  const watchable =
    tryId !== null && startTime !== undefined && !answered && cueAllowed && visible
  useEffect(() => {
    cueRef.current?.watch(
      watchable && tryId !== null && startTime !== undefined && pausedMs !== undefined
        ? { key: tryId, startedAt: startTime, excludedMs: pausedMs, stallMs }
        : null
    )
  }, [watchable, tryId, startTime, pausedMs, stallMs])
  // A pause, a cover, an answer: the cue ends (and does not come back on its own)
  useEffect(() => {
    if (!watchable) setCuedOf(null)
  }, [watchable])
  const stalled = watchable && cuedOf !== null && cuedOf === tryId

  // Any input: the cue ends, the quiet starts again, and the sound may play
  // (its context made and resumed inside the gesture)
  useEffect(() => {
    const onInput = () => {
      cueRef.current?.input(Date.now())
      setCuedOf(null)
    }
    const onGesture = () => practiceSounds.unlock()
    const onKey = () => {
      onInput()
      onGesture()
    }
    document.addEventListener('pointerdown', onInput, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerup', onGesture, true)
    document.addEventListener('touchend', onGesture, true)
    return () => {
      document.removeEventListener('pointerdown', onInput, true)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerup', onGesture, true)
      document.removeEventListener('touchend', onGesture, true)
    }
  }, [])

  // The answer changing by any route (a tap, a key, the camera reader, the
  // remote control) is input; a new problem's empty answer is not
  const answerSeen = useRef<{ tryId: string | null; answer: string | null }>({
    tryId: null,
    answer: null,
  })
  useEffect(() => {
    const seen = answerSeen.current
    answerSeen.current = { tryId, answer }
    if (tryId === null || seen.tryId !== tryId || seen.answer === answer) return
    cueRef.current?.input(Date.now())
    setCuedOf(null)
  }, [tryId, answer])

  // The page hears the level and the cue
  useEffect(() => {
    onChange?.({ level: shownLevel, stalled, helpOpen })
  }, [onChange, shownLevel, stalled, helpOpen])
  // Gone (a game break, another kind's shell): the light stays, the cue ends
  const shownRef = useRef(shownLevel)
  shownRef.current = shownLevel
  useEffect(() => () => onChange?.({ level: shownRef.current, stalled: false, helpOpen: false }), [onChange])

  // The reward
  const [sparkle, setSparkle] = useState<Sparkle | null>(null)
  const triesRef = useRef(tries)
  triesRef.current = tries

  /**
   * The screen's verdict, at the moment its feedback shows: the try joins the
   * light (null for a do-over, which waits for its save), and a right one
   * gets its sparkle and its pluck at the level the light now shows.
   */
  const onVerdict = useCallback((isCorrect: boolean, screenTry: (LightTry & { tryId: string }) | null) => {
    if (screenTry) setScreenTries((prev) => [...prev, screenTry])
    setCuedOf(null)
    if (!isCorrect) return
    const next = screenTry ? lightOf([...triesRef.current, screenTry]).level : shownRef.current
    practiceSounds.right(next)
    // Placed once the verdict's own render has laid the problem out (the
    // feedback can move it), in the frame before it paints
    const key = Date.now()
    requestAnimationFrame(() => {
      const rect = problemRect()
      if (rect) setSparkle({ key, x: rect.left + rect.width / 2, y: rect.bottom })
    })
  }, [])

  const clearSparkle = useCallback(() => setSparkle(null), [])

  return { level: shownLevel, stalled, sparkle, clearSparkle, onVerdict }
}
