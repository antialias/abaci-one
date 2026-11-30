'use client'

/**
 * A per-item clock shared by the kinds that time an item (multiply-divide
 * §7.1 moved it here from Friends' folder: Friends of 5 and 10 at levels 2
 * and 3, Times tables at levels 6 and 7). Time is up `limitMs`
 * after the item started showing. It runs only while `running` (the item is
 * showing and listening); if it stops before time is up, the next start is
 * in full and counts a replay. A new `runKey` (another try) starts afresh.
 * One timeout per run, cleared on cleanup: no interval, no polling. The bar
 * that shows it is drawn by an animation keyed by `run`, not by a tick.
 */

import { useEffect, useRef, useState } from 'react'

export interface ItemClock {
  /** Runs started for this try (0 = not yet); the bar restarts on each */
  run: number
  /** Times the clock started again in full after the item was covered */
  replays: number
  /** Counting down now */
  running: boolean
  /** Time is up (`onTimeUp` was called once) */
  expired: boolean
}

interface State extends ItemClock {
  key: string | undefined
}

const initial = (key: string | undefined): State => ({
  key,
  run: 0,
  replays: 0,
  running: false,
  expired: false,
})

export function useItemClock({
  runKey,
  limitMs,
  running: active,
  onTimeUp,
}: {
  /** The try the clock is for; undefined = none */
  runKey: string | undefined
  /** undefined = no clock (level 1) */
  limitMs: number | undefined
  /** The item is showing and listening */
  running: boolean
  /** Called once, when time is up, with the try's key */
  onTimeUp: (runKey: string) => void
}): ItemClock {
  const [state, setState] = useState<State>(() => initial(runKey))
  // Another try: start afresh (adjusting state while rendering, not in an effect)
  const current = state.key === runKey ? state : initial(runKey)
  if (current !== state) setState(current)

  const timeUp = useRef(onTimeUp)
  timeUp.current = onTimeUp

  const { key, running, expired } = current
  useEffect(() => {
    if (key === undefined || limitMs === undefined || expired) return
    if (!active) {
      // Stopped before time was up: the next start is in full
      if (running) setState((s) => (s.key === key ? { ...s, running: false } : s))
      return
    }
    if (!running) {
      setState((s) =>
        s.key === key && !s.running && !s.expired
          ? { ...s, run: s.run + 1, replays: s.run > 0 ? s.replays + 1 : s.replays, running: true }
          : s
      )
      return
    }
    const timer = setTimeout(() => {
      setState((s) => (s.key === key ? { ...s, running: false, expired: true } : s))
      timeUp.current(key)
    }, limitMs)
    return () => clearTimeout(timer)
  }, [key, limitMs, active, running, expired])

  return {
    run: current.run,
    replays: current.replays,
    running: current.running,
    expired: current.expired,
  }
}
