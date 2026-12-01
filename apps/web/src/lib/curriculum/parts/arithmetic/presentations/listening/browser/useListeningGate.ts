'use client'

/**
 * Listening's card (A36): a part's first item, and any item that finds the
 * audio clock not running (a reload, a phone that suspended it), shows in
 * place of the item until the part's sounds are had and the kid's tap has
 * started the clock.
 *
 * The sounds first, the tap second (A37.2). As soon as the view holds a part
 * (it mounts under the part-change screen, and again after a game break and
 * the abacus notice), the voice chain, its manifest and the part's clips are
 * fetched and decoded. C61 shows meanwhile, and Start only once the part can
 * be said. The kid's wait has one limit, `PREPARE_LIMIT_MS`, counted from
 * when the card is on screen (a fetch under the part-change screen keeps no
 * one waiting and is not cut short): whatever has not come by then is not
 * had (its fetches aborted), and the part is said by the browser's speech if
 * the device has it, else C62 with Try again.
 *
 * So the tap asks for the audio session again and starts the clock, and the
 * item begins at once. It says the silent word that lets a phone speak only
 * when the part is not said by its clips (the player's rule). Before, the
 * first tap said the silent word, asked for the session, made the clock and
 * started it, and then fetched and decoded; on an iPhone the clock ran when
 * the sounds were in and stopped a moment later, so Start came back and had
 * to be tapped again. That second tap did only what every tap does now.
 *
 * A clock that has not started within the same limit after a tap is C62
 * too, and so is a run that fails; its Try again fetches again. A load or a
 * tap that settles after the part changed or the view went away does
 * nothing. The kid always has a way forward. The limit is a bounded wait on
 * answers the network or the browser may never give, not a fix for a race.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ListeningPlayer } from './player'

/**
 * A wait's limit: the chain and manifest, every clip of the part (up to ~30
 * of 15 to 40 KB, fetched together) and their decoding; and, for a tap, the
 * clock's start. On a slow phone connection (~1 Mbit/s) a part's clips take
 * about 6 s; past 8 s a kid has waited long enough, and the browser's
 * speech says the part instead.
 */
export const PREPARE_LIMIT_MS = 8000

export type GateStatus = 'card' | 'loading' | 'broken'

export interface ListeningGate {
  /** The item may run: this part's sounds are had, the kid tapped, and the audio clock runs */
  ready: boolean
  status: GateStatus
  tap(): void
  /** Something could not be said after all: C62 */
  fail(): void
}

/** One wait under the limit: `signal` aborts at the limit, or when the wait is ended */
interface Wait {
  signal: AbortSignal
  /** Settles when `signal` aborts */
  expired: Promise<void>
  /** Someone is waiting on it from now: the limit counts (once; nothing after it is over) */
  count(): void
  /** The answer came: the limit is off */
  settle(): void
  /** Its part or its view is gone: nothing more is fetched for it */
  end(): void
}

function startWait(): Wait {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let over = false
  const stop = () => {
    over = true
    clearTimeout(timer)
  }
  const expired = new Promise<void>((resolve) =>
    controller.signal.addEventListener('abort', () => resolve(), { once: true })
  )
  return {
    signal: controller.signal,
    expired,
    count: () => {
      if (over || timer !== undefined) return
      timer = setTimeout(() => controller.abort(), PREPARE_LIMIT_MS)
    },
    settle: stop,
    end: () => {
      stop()
      controller.abort()
    },
  }
}

/** `showing`: the card can be seen (no part-change screen, pause or interlude over it) */
export function useListeningGate(
  player: ListeningPlayer,
  partKey: string,
  clipIds: readonly string[],
  showing: boolean
): ListeningGate {
  // Each is the part it is true of, so another part starts from nothing
  /** Its sounds are had, in a way that can say it */
  const [loaded, setLoaded] = useState<string | null>(null)
  /** The kid's tap started it */
  const [started, setStarted] = useState<string | null>(null)
  /** C62 */
  const [broken, setBroken] = useState<string | null>(null)
  const [running, setRunning] = useState(() => player.isRunning())

  useEffect(() => player.onClockChange(() => setRunning(player.isRunning())), [player])

  const clipsRef = useRef(clipIds)
  clipsRef.current = clipIds
  const showingRef = useRef(showing)
  showingRef.current = showing

  // A load or a tap in flight belongs to its part and to this mount; leaving either ends its wait
  const loadRef = useRef<{ turn: number; wait: Wait | null }>({ turn: 0, wait: null })
  const tapRef = useRef<{ turn: number; wait: Wait | null }>({ turn: 0, wait: null })

  const load = useCallback(() => {
    loadRef.current.wait?.end()
    const mine = ++loadRef.current.turn
    const wait = startWait()
    if (showingRef.current) wait.count()
    loadRef.current.wait = wait
    setLoaded(null)
    void player.prepare(clipsRef.current, wait.signal).then((mode) => {
      if (mine !== loadRef.current.turn) return
      wait.settle()
      loadRef.current.wait = null
      if (mode === 'none') setBroken(partKey)
      else setLoaded(partKey)
    })
  }, [player, partKey])

  // The part's sounds, as soon as it is on the view: before any tap
  useEffect(() => {
    const loads = loadRef.current
    const taps = tapRef.current
    load()
    return () => {
      loads.turn++
      loads.wait?.end()
      loads.wait = null
      taps.turn++
      taps.wait?.end()
      taps.wait = null
    }
  }, [load])

  // The limit is the kid's wait: it counts from when the card is first seen
  useEffect(() => {
    if (showing) loadRef.current.wait?.count()
  }, [showing])

  const isBroken = broken === partKey
  const tap = useCallback(() => {
    tapRef.current.wait?.end()
    const mine = ++tapRef.current.turn
    const wait = startWait()
    wait.count()
    tapRef.current.wait = wait
    setStarted(partKey)
    // Both inside the tap: a phone allows them only there
    player.primeSpeech()
    void Promise.race([player.unlock(), wait.expired]).then(() => {
      if (mine !== tapRef.current.turn) return
      wait.settle()
      tapRef.current.wait = null
      const runs = player.isRunning()
      setRunning(runs)
      if (!runs) setBroken(partKey)
    })
    // Try again: the sounds are fetched again
    if (isBroken) {
      setBroken(null)
      load()
    }
  }, [player, partKey, isBroken, load])

  const fail = useCallback(() => setBroken(partKey), [partKey])

  const isLoaded = loaded === partKey
  return {
    ready: isLoaded && !isBroken && started === partKey && running,
    status: isBroken ? 'broken' : isLoaded ? 'card' : 'loading',
    tap,
    fail,
  }
}
