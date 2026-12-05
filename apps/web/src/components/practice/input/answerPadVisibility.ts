/**
 * The answer pad's keyboard latch (plan of record A40): one fact for the
 * whole session, remembered by the browser.
 *
 * - Starts shown, unless this browser remembers `hidden`.
 * - The first physical key that answers (a digit, Enter, Backspace, Delete,
 *   Escape; not a repeat, no modifier, not composing, not typed into a text
 *   field) hides the pad and remembers it.
 * - The corner button shows it again and forgets; the next physical key
 *   hides it again. Nothing else resets it.
 *
 * Tapping an on-screen key fires no `keydown`, so the pad never hides itself.
 * Whether the pad is visible and whether a kind takes physical keys are
 * independent: the kinds' key listeners are always on.
 */

import { useSyncExternalStore } from 'react'
import { isTypingTarget } from './isTypingTarget'

export const ANSWER_PAD_STORAGE_KEY = 'abaci.answerPad'

/** A key that answers: these hide the pad when typed on a physical keyboard */
const ANSWER_KEYS = new Set(['Enter', 'Backspace', 'Delete', 'Escape'])

export function isLatchKey(e: KeyboardEvent): boolean {
  if (e.repeat || e.isComposing) return false
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  if (!/^[0-9]$/.test(e.key) && !ANSWER_KEYS.has(e.key)) return false
  return !isTypingTarget(e.target)
}

export interface AnswerPadVisibility {
  subscribe(listener: () => void): () => void
  isHidden(): boolean
  hide(): void
  show(): void
  /** Listens for the first answering key on `doc`; returns the detach */
  attachLatch(doc: Document): () => void
}

/** The browser's storage, or null (the server, private mode) */
export function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** A latch over a storage (the browser's own by default; tests pass theirs) */
export function createAnswerPadVisibility(
  getStorage: () => Storage | null = safeStorage
): AnswerPadVisibility {
  let hidden: boolean | null = null
  const listeners = new Set<() => void>()

  const read = (): boolean => {
    try {
      // Any value but 'hidden' (none, or an older shape) reads as shown
      return getStorage()?.getItem(ANSWER_PAD_STORAGE_KEY) === 'hidden'
    } catch {
      return false
    }
  }

  const write = (value: 'hidden' | null) => {
    try {
      const storage = getStorage()
      if (!storage) return
      if (value) storage.setItem(ANSWER_PAD_STORAGE_KEY, value)
      else storage.removeItem(ANSWER_PAD_STORAGE_KEY)
    } catch {
      // Private mode or a full store: the latch still holds for this page
    }
  }

  const set = (next: boolean) => {
    if (isHidden() === next) return
    hidden = next
    for (const listener of listeners) listener()
  }

  function isHidden(): boolean {
    if (hidden === null) hidden = read()
    return hidden
  }

  function hide() {
    write('hidden')
    set(true)
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    isHidden,
    hide,
    show() {
      write(null)
      set(false)
    },
    attachLatch(doc) {
      const onKeyDown = (e: KeyboardEvent) => {
        if (!isHidden() && isLatchKey(e)) hide()
      }
      doc.addEventListener('keydown', onKeyDown)
      return () => doc.removeEventListener('keydown', onKeyDown)
    },
  }
}

/** The browser's one latch */
export const answerPadVisibility = createAnswerPadVisibility()

/** Whether the latch hides the pad now (shown on the server and at hydration) */
export function useAnswerPadHidden(visibility: AnswerPadVisibility = answerPadVisibility): boolean {
  return useSyncExternalStore(visibility.subscribe, visibility.isHidden, () => false)
}
