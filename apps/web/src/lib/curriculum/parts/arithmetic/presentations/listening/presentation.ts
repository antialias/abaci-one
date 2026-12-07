/**
 * Listening (practice-kinds A34.2, A36, K10): a presentation of arithmetic.
 * The numbers are spoken one at a time and the kid types the total: Flash,
 * heard instead of seen. Its part is an arithmetic part (slots of problems)
 * that also stores its level and its pacing; its tries are recorded, not
 * counted (`masteryMode` null; the kind's `evidenceOf` is null for them), as
 * Flash's. Its only setting is a grown-up's nudge of the level. Pure,
 * client-safe.
 */

import type { SessionPart, TryPayload } from '@/db/schema/session-plans'
import type { Presentation } from '../../../kind'
import type { TryEntryPayload } from '../../entry'
import { type PacedSettings, pacedLevelOf, parsePacedSettings } from '../paced/settings'
import { LISTENING_STEPS, listeningLevel } from './levels'

export const LISTENING = 'listening'

/** How the part's numbers are paced: the silence after each word, and one number's share */
export interface ListeningPacing {
  gapMs: number
  perTermMs: number
}

/** A Listening part as stored: arithmetic's, with its level and pacing */
export type ListeningPart = SessionPart & {
  presentation: typeof LISTENING
  level: number
  pacing: ListeningPacing
}

/** How the numbers were said: the recorded clips, or the browser's own speech */
export type Spoke = 'clips' | 'browser'

/** A Listening try's payload, built by the server from its part (`snapshotOf`) */
export interface ListeningPayload extends TryPayload, TryEntryPayload {
  kind: 'arithmetic'
  presentation: typeof LISTENING
  level: number
  pacing: ListeningPacing
  /** How many times the item started again from its first number (a pause mid-speech) */
  replays?: number
  spoke?: Spoke
}

export type ListeningSettings = PacedSettings

/** Whether a stored part (or a part-like value) is a Listening part */
export function isListeningPart(part: { presentation?: unknown } | null | undefined): boolean {
  return part?.presentation === LISTENING
}

/** A Listening part's level and pacing; its level's pacing for a part stored without it */
export function listeningPartOf(part: object): { level: number; pacing: ListeningPacing } {
  const level = pacedLevelOf(part, LISTENING_STEPS)
  const stored = (part as { pacing?: { gapMs?: unknown; perTermMs?: unknown } }).pacing
  const fallback = listeningLevel(level)
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
  return {
    level,
    pacing: {
      gapMs: ok(stored?.gapMs) ? stored.gapMs : fallback.gapMs,
      perTermMs: ok(stored?.perTermMs) ? stored.perTermMs : fallback.perTermMs,
    },
  }
}

/** A stored value as the settings, or null when it is not one (the server keeps the defaults) */
export function parseListeningSettings(value: unknown): ListeningSettings | null {
  return parsePacedSettings(value, LISTENING_STEPS)
}

export const listening: Presentation<SessionPart, ListeningSettings> = {
  id: LISTENING,
  label: 'Listening',
  emoji: '👂',
  family: 'head',
  // C57
  sentence: 'Hear numbers one at a time and add them in your head.',
  startingMinutes: 2,
  settings: { defaults: {}, parse: parseListeningSettings },
  // Recorded, not counted (A36, as Flash's A33): no mode reads Listening's tries
  masteryMode: null,
  axes: { layer: LISTENING, modality: 'auditory', abacusAvailable: false, input: 'keypad' },
  needsPhysicalAbacus: () => false,
  // Paced by its own sound: the screen never auto-pauses mid-item
  autoPause: false,
}
