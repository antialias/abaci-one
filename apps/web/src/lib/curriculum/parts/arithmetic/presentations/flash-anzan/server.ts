/**
 * The server's half of a Flash try (K8): the payload it stores, built from
 * the part (its level and pacing, never the client's) and the screen's own
 * observations, kept only when they are well formed. Pure.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import { type FlashPayload, flashPartOf } from './presentation'

/** At most this many reveal times (the ladder's longest flash is 7 terms) */
const MAX_TERMS = 20

function revealTimesOf(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_TERMS) return undefined
  if (!value.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)) return undefined
  return value.map((v) => Math.round(v as number))
}

function replaysOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1000
    ? value
    : undefined
}

/** A Flash try's stored payload */
export function flashPayloadOf(part: object, sent: TryPayload): FlashPayload {
  const { level, pacing } = flashPartOf(part)
  const termsRevealedAtMs = revealTimesOf(sent.termsRevealedAtMs)
  const replays = replaysOf(sent.replays)
  return {
    kind: 'arithmetic',
    presentation: 'flash_anzan',
    level,
    pacing,
    ...(termsRevealedAtMs ? { termsRevealedAtMs } : {}),
    ...(replays !== undefined ? { replays } : {}),
  }
}
