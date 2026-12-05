/**
 * A model loaded on first use, kept once loaded, and tried again after a failure: a load that
 * gives nothing (none served, an unusable model, a store that can't be reached) or throws (a
 * network blip, no WebGL) is remembered for RETRY_AFTER_FAILURE_MS, and the next ask after that
 * loads again. No timers: the clock is read when a caller asks, as in activeModel.ts.
 */

import { RETRY_AFTER_FAILURE_MS } from './activeModel'

export interface RetryingLoader<T> {
  /** The loaded thing, or null: nothing yet, or a failure within the last RETRY_AFTER_FAILURE_MS */
  get(): Promise<T | null>
  /** Forget the loaded thing and any failure */
  reset(): void
}

export function createRetryingLoader<T>(
  load: () => Promise<T | null>,
  onError: (error: unknown) => void,
  now: () => number = () => Date.now()
): RetryingLoader<T> {
  let loaded: T | null = null
  let loading: Promise<T | null> | null = null
  let failedAt: number | null = null
  return {
    get() {
      if (loaded !== null) return Promise.resolve(loaded)
      if (loading) return loading
      if (failedAt !== null && now() - failedAt < RETRY_AFTER_FAILURE_MS) {
        return Promise.resolve(null)
      }
      const attempt = load()
        .then((value) => {
          loaded = value
          failedAt = value === null ? now() : null
          return value
        })
        .catch((error: unknown) => {
          onError(error)
          failedAt = now()
          return null
        })
        .finally(() => {
          loading = null
        })
      loading = attempt
      return attempt
    },
    reset() {
      loaded = null
      loading = null
      failedAt = null
    },
  }
}
