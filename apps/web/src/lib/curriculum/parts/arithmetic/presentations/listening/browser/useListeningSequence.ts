'use client'

/**
 * An item's spoken numbers (A36): a 700 ms lead-in, then each number, on
 * the player's audio clock; then done, and the answer's clock starts. It
 * runs only while `active` (the item showing, the tab visible, the sound
 * unlocked and loaded); when `active` turns false before it is done the
 * sound stops at once, and when it is true again the item starts from its
 * first number and, if a number had been said, counts a replay. A new
 * `runKey` (another try) starts afresh. A new `restart` (Try again after a
 * failed run) runs the same try again, its replays carried on. The steps come from the player's
 * reports (the sources' `ended` events): no timer, no polling.
 */

import { useEffect, useRef, useState } from 'react'
import type { Spoke } from '../presentation'
import type { ListeningPlayer, PlayItem } from './player'

/** Silence before the first number */
export const LEAD_IN_MS = 700

export type ListeningStep = 'idle' | 'lead' | 'speaking' | 'between' | 'done' | 'failed'

export interface ListeningSequence {
  step: ListeningStep
  /** The number being said (`speaking`), else null */
  index: number | null
  /** Numbers said so far in this run */
  said: number
  replays: number
  /** When the last word ended (epoch ms): the answer's clock starts there */
  endedAt: number | null
  /** How this run was said */
  spoke: Spoke | null
}

interface State extends ListeningSequence {
  key: string | undefined
  restart: number
  /** A run stopped after a number was said: the next start is a replay */
  interrupted: boolean
}

function initial(key: string | undefined, restart: number): State {
  return {
    key,
    restart,
    step: 'idle',
    index: null,
    said: 0,
    replays: 0,
    endedAt: null,
    spoke: null,
    interrupted: false,
  }
}

export function useListeningSequence({
  runKey,
  restart = 0,
  item,
  gapMs,
  active,
  player,
}: {
  /** The try the numbers are for; undefined = none */
  runKey: string | undefined
  /** Bumped to run a failed try again; its replays carry on */
  restart?: number
  item: PlayItem
  gapMs: number
  active: boolean
  player: ListeningPlayer
}): ListeningSequence {
  const [state, setState] = useState<State>(() => initial(runKey, restart))
  // Adjusting state while rendering, not in an effect: another try starts
  // afresh; the same try run again after a failure keeps its replays, and a
  // number said before the failure makes the next run a replay
  const current =
    state.key !== runKey
      ? initial(runKey, restart)
      : state.restart !== restart
        ? {
            ...state,
            restart,
            ...(state.step === 'failed'
              ? {
                  step: 'idle' as const,
                  index: null,
                  interrupted: state.interrupted || state.said > 0,
                }
              : {}),
          }
        : state
  if (current !== state) setState(current)

  // What the run says, read when it starts (a new array each render is the same item)
  const itemRef = useRef(item)
  itemRef.current = item
  const gapRef = useRef(gapMs)
  gapRef.current = gapMs

  const { key } = current
  const finished = current.step === 'done' || current.step === 'failed'
  const count = item.texts.length
  const runs = active && key !== undefined && count > 0 && !finished

  useEffect(() => {
    if (!runs) return
    let live = true
    const mine = (s: State) => live && s.key === key
    setState((s) =>
      s.key === key
        ? {
            ...s,
            step: 'lead',
            index: null,
            said: 0,
            endedAt: null,
            spoke: player.mode === 'none' ? null : player.mode,
            replays: s.interrupted ? s.replays + 1 : s.replays,
            interrupted: false,
          }
        : s
    )
    player.play(itemRef.current, gapRef.current, LEAD_IN_MS, {
      onStart: (i) =>
        setState((s) => (mine(s) ? { ...s, step: 'speaking', index: i, said: i + 1 } : s)),
      onWordEnd: (i) =>
        setState((s) => (mine(s) && s.index === i ? { ...s, step: 'between', index: null } : s)),
      onEnd: () => {
        const at = Date.now()
        setState((s) => (mine(s) ? { ...s, step: 'done', index: null, endedAt: at } : s))
      },
      onError: () => setState((s) => (mine(s) ? { ...s, step: 'failed', index: null } : s)),
    })
    return () => {
      live = false
      player.stop()
      // Stopped before the end: silent now, and the next start is from the first number
      setState((s) =>
        s.key === key && s.step !== 'done' && s.step !== 'failed'
          ? { ...s, step: 'idle', index: null, interrupted: s.interrupted || s.said > 0 }
          : s
      )
    }
  }, [runs, key, player])

  return {
    step: current.step,
    index: current.index,
    said: current.said,
    replays: current.replays,
    endedAt: current.endedAt,
    spoke: current.spoke,
  }
}
