/**
 * Flash (flash anzan; practice-kinds §5.1, A28.7, A28.8, K8): a presentation
 * of arithmetic. Numbers flash one at a time and the kid types the total.
 * Its part is an arithmetic part (slots of problems) that also stores its
 * level and its pacing; its tries are recorded, not counted (`masteryMode`
 * null; the kind's `evidenceOf` is null for them): a kind's results stay
 * inside it, and no reader of arithmetic's evidence sees them. Its only
 * setting is a grown-up's nudge of the level. Pure, client-safe.
 */

import type { SessionPart, TryPayload } from '@/db/schema/session-plans'
import type { Presentation } from '../../../kind'
import { type PacedSettings, pacedLevelOf, parsePacedSettings } from '../paced/settings'
import { FLASH_STEPS } from './levels'

export const FLASH_ANZAN = 'flash_anzan'

/** How the part's terms are paced (§5.1 `pacing`) */
export interface FlashPacing {
  perTermMs: number
}

/** A Flash part as stored: arithmetic's, with its level and pacing */
export type FlashPart = SessionPart & {
  presentation: typeof FLASH_ANZAN
  level: number
  pacing: FlashPacing
}

/** A Flash try's payload, built by the server from its part (`snapshotOf`) */
export interface FlashPayload extends TryPayload {
  kind: 'arithmetic'
  presentation: typeof FLASH_ANZAN
  level: number
  pacing: FlashPacing
  /** When each term appeared, ms after the flash began (its last run) */
  termsRevealedAtMs?: number[]
  /** How many times the flash started again from its first term (a pause mid-flash) */
  replays?: number
  /** How many times the kid tapped Watch again (A43): an integer 1 to 99, absent for none */
  again?: number
}

/** The most taps on Watch again a stored try says; more are held to it (A43, as A38's) */
export const MAX_FLASH_AGAIN = 99

/**
 * A payload's count of taps on Watch again (A43): an integer of at least 1,
 * held to `MAX_FLASH_AGAIN` (never dropped for being large: a dropped count
 * is full credit); anything else (absent, 0, a fraction, a string) is none
 */
export function flashAgainOf(payload: unknown): number | undefined {
  const again = (payload as { again?: unknown } | null | undefined)?.again
  return Number.isInteger(again) && (again as number) >= 1
    ? Math.min(again as number, MAX_FLASH_AGAIN)
    : undefined
}

export type FlashSettings = PacedSettings

/** Whether a stored part (or a part-like value) is a Flash part */
export function isFlashPart(part: { presentation?: unknown } | null | undefined): boolean {
  return part?.presentation === FLASH_ANZAN
}

/** A Flash part's level and pacing; level 1 at 1.5 s for a part stored without them */
export function flashPartOf(part: object): {
  level: number
  pacing: FlashPacing
} {
  const perTermMs = (part as { pacing?: { perTermMs?: unknown } }).pacing?.perTermMs
  return {
    level: pacedLevelOf(part, FLASH_STEPS),
    pacing: {
      perTermMs: typeof perTermMs === 'number' && perTermMs > 0 ? perTermMs : 1500,
    },
  }
}

/** A stored value as the settings, or null when it is not one (the server keeps the defaults) */
export function parseFlashSettings(value: unknown): FlashSettings | null {
  return parsePacedSettings(value, FLASH_STEPS)
}

export const flashAnzan: Presentation<SessionPart, FlashSettings> = {
  id: FLASH_ANZAN,
  label: 'Flash',
  emoji: '⚡',
  family: 'head',
  sentence: 'Numbers flash one at a time. Add them in your head, then type the total.',
  startingMinutes: 2,
  settings: { defaults: {}, parse: parseFlashSettings },
  // Recorded, not counted (A33): no mode reads Flash's tries
  masteryMode: null,
  axes: { layer: FLASH_ANZAN, modality: 'visual', abacusAvailable: false, input: 'keypad' },
  needsPhysicalAbacus: () => false,
  // Timed: the screen never auto-pauses mid-flash
  autoPause: false,
}
