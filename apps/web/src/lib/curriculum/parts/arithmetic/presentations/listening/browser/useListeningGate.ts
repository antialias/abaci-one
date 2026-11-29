'use client'

/**
 * Listening's card (A36): a part's first item, and any item that finds the
 * audio clock not running (a reload, a phone that suspended it), shows in
 * place of the item until the kid's tap starts the clock and the part's
 * clips are loaded (C61 meanwhile). If nothing can say them: C62, and its
 * Try again does the same. A tap that resolves after the part changed or the
 * view went away does nothing.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ListeningPlayer } from './player'

export type GateStatus = 'card' | 'loading' | 'broken'

export interface ListeningGate {
  /** The item may run: this part's clips are ready and the audio clock runs */
  ready: boolean
  status: GateStatus
  tap(): void
  /** Something could not be said after all: C62 */
  fail(): void
}

export function useListeningGate(
  player: ListeningPlayer,
  partKey: string,
  clipIds: readonly string[]
): ListeningGate {
  const [prepared, setPrepared] = useState<string | null>(null)
  const [status, setStatus] = useState<GateStatus>('card')
  const [running, setRunning] = useState(() => player.isRunning())

  useEffect(() => player.onClockChange(() => setRunning(player.isRunning())), [player])

  // A tap in flight belongs to its part and to this mount
  const tapRef = useRef(0)
  useEffect(() => {
    tapRef.current++
    setStatus('card')
    return () => {
      tapRef.current++
    }
  }, [partKey])

  const clipsRef = useRef(clipIds)
  clipsRef.current = clipIds

  const tap = useCallback(() => {
    const mine = ++tapRef.current
    setStatus('loading')
    // The clock starts inside the tap (a phone allows it only there)
    const unlocked = player.unlock()
    void unlocked
      .then(() => player.prepare(clipsRef.current))
      .then((mode) => {
        if (mine !== tapRef.current) return
        setRunning(player.isRunning())
        if (mode === 'none') {
          setStatus('broken')
          return
        }
        setPrepared(partKey)
        setStatus('card')
      })
  }, [player, partKey])

  const fail = useCallback(() => {
    setPrepared(null)
    setStatus('broken')
  }, [])

  return { ready: prepared === partKey && running, status, tap, fail }
}
