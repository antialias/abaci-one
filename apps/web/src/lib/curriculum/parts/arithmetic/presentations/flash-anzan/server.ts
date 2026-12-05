/**
 * The server's half of a Flash try (K8): the payload it stores, built from
 * the part (its level and pacing, never the client's) and the screen's own
 * observations (the reveal times, the replays, the taps on Watch again,
 * A43), kept only when they are well formed. Pure.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import { replaysOf } from '../paced/settings'
import { type FlashPayload, flashAgainOf, flashPartOf } from './presentation'

/** At most this many reveal times (the ladder's longest flash is 7 terms) */
const MAX_TERMS = 20

function revealTimesOf(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_TERMS) return undefined
  if (!value.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)) return undefined
  return value.map((v) => Math.round(v as number))
}

/** A Flash try's stored payload */
export function flashPayloadOf(part: object, sent: TryPayload): FlashPayload {
  const { level, pacing } = flashPartOf(part)
  const termsRevealedAtMs = revealTimesOf(sent.termsRevealedAtMs)
  const replays = replaysOf(sent.replays)
  // The taps on Watch again (A43), kept only when well formed; a malformed
  // count is dropped, not refused (the answer is still the kid's)
  const again = flashAgainOf(sent)
  return {
    kind: 'arithmetic',
    presentation: 'flash_anzan',
    level,
    pacing,
    ...(termsRevealedAtMs ? { termsRevealedAtMs } : {}),
    ...(replays !== undefined ? { replays } : {}),
    ...(again !== undefined ? { again } : {}),
  }
}
