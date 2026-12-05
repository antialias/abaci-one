/**
 * The answer pad's face (plan of record A44): the number keys, or the abacus
 * in their place. One choice for the device, remembered by the browser next
 * to the keyboard latch (`abaci.answerPadFace = 'abacus'`; any other value,
 * or none, reads as the keys).
 *
 * The choice is the kid's (the pad's corner button) or the teacher's (the
 * observer's show / hide abacus). What the pad shows is the choice where the
 * bound view offers the abacus, and the keys where it does not (Visualize,
 * Read the abacus): a view without it never changes the choice.
 */

import { useSyncExternalStore } from 'react'
import { safeStorage } from './answerPadVisibility'

export const ANSWER_PAD_FACE_STORAGE_KEY = 'abaci.answerPadFace'

export type AnswerPadFace = 'keys' | 'abacus'

export interface AnswerPadFaceStore {
  subscribe(listener: () => void): () => void
  get(): AnswerPadFace
  set(face: AnswerPadFace): void
}

/** A face store over a storage (the browser's own by default; tests pass theirs) */
export function createAnswerPadFaceStore(
  getStorage: () => Storage | null = safeStorage
): AnswerPadFaceStore {
  let face: AnswerPadFace | null = null
  const listeners = new Set<() => void>()

  const read = (): AnswerPadFace => {
    try {
      return getStorage()?.getItem(ANSWER_PAD_FACE_STORAGE_KEY) === 'abacus' ? 'abacus' : 'keys'
    } catch {
      return 'keys'
    }
  }

  function get(): AnswerPadFace {
    if (face === null) face = read()
    return face
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    get,
    set(next) {
      if (get() === next) return
      face = next
      try {
        const storage = getStorage()
        if (next === 'abacus') storage?.setItem(ANSWER_PAD_FACE_STORAGE_KEY, 'abacus')
        else storage?.removeItem(ANSWER_PAD_FACE_STORAGE_KEY)
      } catch {
        // Private mode or a full store: the choice still holds for this page
      }
      for (const listener of listeners) listener()
    },
  }
}

/** The browser's one face store */
export const answerPadFace = createAnswerPadFaceStore()

/** The chosen face now (the keys on the server and at hydration) */
export function useAnswerPadFaceChoice(store: AnswerPadFaceStore = answerPadFace): AnswerPadFace {
  return useSyncExternalStore(store.subscribe, store.get, () => 'keys')
}
