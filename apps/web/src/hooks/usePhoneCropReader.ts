'use client'

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { RemoteCameraFrame } from './useRemoteCameraDesktop'

interface UsePhoneCropReaderOptions {
  /** Forget the reads so far (the stability hook's reset) */
  onForget: () => void
  /**
   * Whether a marker loss makes earlier reads stale (default true). False for
   * a laptop calibration, which doesn't depend on the markers.
   */
  forgetOnMarkerLoss?: boolean
}

interface UsePhoneCropReaderReturn {
  /** Pass to useRemoteCameraDesktop, to see every frame as it arrives */
  onFrame: (frame: RemoteCameraFrame) => void
  /**
   * Claim a frame for its one read. Null if it was already claimed, or if it
   * arrived before the last marker loss. Otherwise a check to make when the
   * read ends: false means a marker was lost meanwhile, so drop the result.
   */
  claimRead: (frame: RemoteCameraFrame) => (() => boolean) | null
}

/**
 * Lets each phone crop be read at most once, and forgets reads from before a
 * marker was lost.
 *
 * In Auto mode a phone that stops seeing all four markers sends raw frames
 * without corners instead of crops; raw frames with corners are only training
 * data and change nothing. The loss is noticed as each frame arrives, not from
 * React state: React can batch several frames into one render and so never
 * show the lost one. For the same reason each crop keeps the epoch it arrived
 * in, so one first rendered after the loss is still known to be from before.
 */
export function usePhoneCropReader({
  onForget,
  forgetOnMarkerLoss = true,
}: UsePhoneCropReaderOptions): UsePhoneCropReaderReturn {
  const epochRef = useRef(0)
  const cropSinceLossRef = useRef(false)
  const frameEpochsRef = useRef(new WeakMap<RemoteCameraFrame, number>())
  const claimedRef = useRef(new WeakSet<RemoteCameraFrame>())

  const optionsRef = useRef({ onForget, forgetOnMarkerLoss })
  useLayoutEffect(() => {
    optionsRef.current = { onForget, forgetOnMarkerLoss }
  })

  const onFrame = useCallback((frame: RemoteCameraFrame) => {
    if (frame.mode !== 'raw') {
      cropSinceLossRef.current = true
    } else if (
      !frame.detectedCorners &&
      cropSinceLossRef.current &&
      optionsRef.current.forgetOnMarkerLoss
    ) {
      cropSinceLossRef.current = false
      epochRef.current += 1
      optionsRef.current.onForget()
    }
    frameEpochsRef.current.set(frame, epochRef.current)
  }, [])

  const claimRead = useCallback((frame: RemoteCameraFrame) => {
    const epoch = epochRef.current
    if (claimedRef.current.has(frame)) return null
    if ((frameEpochsRef.current.get(frame) ?? epoch) !== epoch) return null
    claimedRef.current.add(frame)
    return () => epochRef.current === epoch
  }, [])

  return { onFrame, claimRead }
}

/**
 * Runs `read` when it changes (so memoize it on stable values) and whenever
 * the returned function is called: give that to the <img>'s onLoad, for a crop
 * whose picture wasn't decoded yet. An async read never overlaps another; when
 * it ends, `read` runs again for a crop that arrived meanwhile. `read` returns
 * nothing when it has nothing to read.
 */
export function useCropReadTrigger(read: () => Promise<void> | undefined): () => void {
  const readRef = useRef(read)
  const isReadingRef = useRef(false)

  // A layout effect, so `read` always has the frame whose picture is in the
  // <img>: any later, and the new picture could be read as the previous frame
  useLayoutEffect(() => {
    readRef.current = read
  })

  const trigger = useCallback(() => {
    if (isReadingRef.current) return
    const reading = readRef.current()
    if (!reading) return
    isReadingRef.current = true
    reading.finally(() => {
      isReadingRef.current = false
      trigger()
    })
  }, [])

  useEffect(() => {
    trigger()
  }, [read, trigger])

  return trigger
}

/**
 * Calls `onAccepted` once for each newly accepted (stable) number. After a
 * reset the same number counts as new, but only once it's stable again.
 *
 * `generation` changes in the same React update that clears the stable value,
 * so an effect still holding the old number also holds its old generation and
 * can't report it again.
 */
export function useAcceptedValue(
  { stableValue, generation }: { stableValue: number | null; generation: number },
  onAccepted: (value: number) => void,
  enabled = true
): void {
  const lastRef = useRef<{ value: number; generation: number } | null>(null)
  useEffect(() => {
    if (!enabled || stableValue === null) return
    const last = lastRef.current
    if (last && last.value === stableValue && last.generation === generation) return
    lastRef.current = { value: stableValue, generation }
    onAccepted(stableValue)
  }, [enabled, stableValue, generation, onAccepted])
}
