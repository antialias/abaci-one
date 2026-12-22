import 'server-only'

import { getRedisClient, isRedisAvailable } from '@/lib/redis'

/**
 * Redis copies of finished sessions' projected answers (`evidence-query.ts`).
 *
 * Nothing ever invalidates an entry. Its key names one state of one session
 * row: the row's id and its `row_version`, which every write moves on
 * (`row-cas.ts`). A corrected, voided or re-reviewed session therefore has a
 * new key, and the old entry is never asked for again.
 *
 * Only SQL run by hand can change a row and leave its version alone. Such a
 * repair should add 1 to `row_version`; if it doesn't, the copy lasts until
 * it expires.
 */
const ENTRY_LIFETIME_SECONDS = 7 * 24 * 60 * 60

/** Past this, reading the rows is the better bet: Redis answers in a few ms. */
const READ_DEADLINE_MS = 500

/** The entries found, by key. Empty without Redis, or when it fails or stalls. */
export async function readEvidenceCache(keys: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  const redis = getRedisClient()
  if (keys.length === 0 || !redis || !isRedisAvailable()) return found

  let deadline: ReturnType<typeof setTimeout> | undefined
  try {
    const values = await Promise.race([
      redis.mget([...keys]),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(new Error('Redis read timed out')), READ_DEADLINE_MS)
      }),
    ])
    values.forEach((value, index) => {
      if (value !== null) found.set(keys[index], value)
    })
  } catch (error) {
    console.error('[bkt-evidence] cache read failed; reading the sessions instead', error)
  } finally {
    clearTimeout(deadline)
  }
  return found
}

/** Store entries for the next reader. Never waited for, never throws. */
export function writeEvidenceCache(entries: ReadonlyMap<string, string>): void {
  const redis = getRedisClient()
  if (entries.size === 0 || !redis || !isRedisAvailable()) return

  const pipeline = redis.pipeline()
  for (const [key, value] of entries) pipeline.set(key, value, 'EX', ENTRY_LIFETIME_SECONDS)
  pipeline.exec().catch((error) => {
    console.error('[bkt-evidence] cache write failed', error)
  })
}
