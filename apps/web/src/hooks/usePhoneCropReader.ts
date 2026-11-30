'use client'

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

/**
 * Returns a function that takes a received frame (the object, not its picture)
 * for its one read. False if that frame was already taken.
 */
export function useClaimFrame(): (frame: object) => boolean {
  const claimedRef = useRef(new WeakSet<object>())
  return useCallback((frame: object) => {
    if (claimedRef.current.has(frame)) return false
    claimedRef.current.add(frame)
    return true
  }, [])
}

/**
 * Runs `read` when it changes (so memoize it on stable values) and whenever
 * the returned function is called: give that to the <img>'s onLoad, for a
 * picture that wasn't decoded yet. An async `read` returns its promise, and
 * `read` runs again when that ends, for a frame that arrived meanwhile. So
 * `read` must claim its frame, and return nothing when it reads nothing.
 */
export function useCropReadTrigger(read: () => Promise<void> | undefined): () => void {
  const readRef = useRef(read)

  // A layout effect, so `read` always has the frame whose picture is in the
  // <img>: any later, and the new picture could be read as the previous frame
  useLayoutEffect(() => {
    readRef.current = read
  })

  const trigger = useCallback(() => {
    readRef.current()?.finally(trigger)
  }, [])

  useEffect(() => {
    trigger()
  }, [read, trigger])

  return trigger
}
