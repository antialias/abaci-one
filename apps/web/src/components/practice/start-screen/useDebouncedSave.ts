'use client'

/**
 * The start dialog's preferences save (moved here unchanged from
 * `StartPracticeModal.tsx`): the latest settings go out 1 s after the last
 * change, at once on close and on Start (`flush`), and the header shows
 * `Saving...`, `Saved` (fading after 3 s) or `Save failed`.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

export const SAVE_DEBOUNCE_MS = 1000
const SAVED_FADE_MS = 3000

export interface DebouncedSave<T> {
  /** Save `value` 1 s after the last call */
  schedule: (value: T) => void
  /** Save the pending value now, if there is one */
  flush: () => void
  status: SaveStatus
}

/**
 * `save` runs the request and reports back through its callbacks; it may
 * change identity between renders (a mutation object), the latest is used.
 */
export function useDebouncedSave<T>(
  save: (value: T, callbacks: { onSuccess: () => void; onError: () => void }) => void,
  delayMs = SAVE_DEBOUNCE_MS
): DebouncedSave<T> {
  const saveRef = useRef(save)
  saveRef.current = save
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fadeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRef = useRef<{ value: T } | null>(null)
  const mountedRef = useRef(true)
  const [status, setStatus] = useState<SaveStatus>('idle')

  const saveNow = useCallback((value: T) => {
    saveRef.current(value, {
      onSuccess: () => {
        if (!mountedRef.current) return
        setStatus('saved')
        fadeTimer.current = setTimeout(() => setStatus('idle'), SAVED_FADE_MS)
      },
      onError: () => {
        if (!mountedRef.current) return
        setStatus('error')
      },
    })
  }, [])

  const schedule = useCallback(
    (value: T) => {
      pendingRef.current = { value }
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
      if (fadeTimer.current) clearTimeout(fadeTimer.current)
      setStatus('saving')
      debounceTimer.current = setTimeout(() => {
        const pending = pendingRef.current
        pendingRef.current = null
        debounceTimer.current = null
        if (pending) saveNow(pending.value)
      }, delayMs)
    },
    [saveNow, delayMs]
  )

  const flush = useCallback(() => {
    const pending = pendingRef.current
    if (!pending) return
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current)
      debounceTimer.current = null
    }
    if (fadeTimer.current) clearTimeout(fadeTimer.current)
    pendingRef.current = null
    saveNow(pending.value)
  }, [saveNow])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
      if (fadeTimer.current) clearTimeout(fadeTimer.current)
      pendingRef.current = null
    }
  }, [])

  return { schedule, flush, status }
}
