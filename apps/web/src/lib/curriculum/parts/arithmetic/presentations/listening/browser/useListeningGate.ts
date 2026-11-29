'use client'

/**
 * Listening's card (A36): a part's first item, and any item that finds the
 * audio clock not running (a reload, a phone that suspended it), shows in
 * place of the item until the kid's tap starts the clock and the part's
 * clips are loaded (C61 meanwhile). If nothing can say them: C62, and its
 * Try again does the same. A tap that resolves after the part changed or the
 * view went away does nothing.
 *
 * The tap (A37) starts the clock and primes the browser's speech inside the
 * tap itself (a phone allows either only there), then waits for the voice
 * chain, its manifest and the clips, all within one limit,
 * `PREPARE_LIMIT_MS`; whatever has not come by then is not had (its fetches
 * aborted): the browser's speech if the device has it, else C62 with Try
 * again. A clock still not running then is C62 too. The kid always has a
 * way forward. The limit is a bounded wait on answers the network or the
 * browser may never give, not a fix for a race.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ListeningPlayer } from './player'

/**
 * The tap's whole wait: the clock's start, the chain and manifest, every
 * clip of the part (up to ~30 of 15 to 40 KB, fetched together) and their
 * decoding. On a slow phone connection (~1 Mbit/s) a part's clips take
 * about 6 s; past 8 s a kid has waited long enough, and the browser's
 * speech says the part instead.
 */
export const PREPARE_LIMIT_MS = 8000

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

  // A tap in flight belongs to its part and to this mount; leaving either ends its wait
  const tapRef = useRef(0)
  const waitRef = useRef<{
    controller: AbortController
    timer: ReturnType<typeof setTimeout>
  } | null>(null)
  const endWait = useCallback(() => {
    const wait = waitRef.current
    waitRef.current = null
    if (!wait) return
    clearTimeout(wait.timer)
    wait.controller.abort()
  }, [])
  useEffect(() => {
    tapRef.current++
    setStatus('card')
    return () => {
      tapRef.current++
      endWait()
    }
  }, [partKey, endWait])

  const clipsRef = useRef(clipIds)
  clipsRef.current = clipIds

  const tap = useCallback(() => {
    const mine = ++tapRef.current
    endWait()
    setStatus('loading')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), PREPARE_LIMIT_MS)
    waitRef.current = { controller, timer }
    const expired = new Promise<void>((resolve) =>
      controller.signal.addEventListener('abort', () => resolve(), { once: true })
    )
    // Both inside the tap: a phone allows them only there
    player.primeSpeech()
    const unlocked = player.unlock()
    void Promise.race([unlocked, expired])
      .then(() => player.prepare(clipsRef.current, controller.signal))
      .then((mode) => {
        if (mine !== tapRef.current) return
        clearTimeout(timer)
        waitRef.current = null
        const runs = player.isRunning()
        setRunning(runs)
        if (mode === 'none' || !runs) {
          setStatus('broken')
          return
        }
        setPrepared(partKey)
        setStatus('card')
      })
  }, [player, partKey, endWait])

  const fail = useCallback(() => {
    setPrepared(null)
    setStatus('broken')
  }, [])

  return { ready: prepared === partKey && running, status, tap, fail }
}
