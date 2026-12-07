/**
 * Flash (flash anzan; practice-kinds §5.1, A28.7, A28.8, K8): a presentation
 * of arithmetic. Numbers flash one at a time and the kid types the total.
 * Its part is an arithmetic part (slots of problems) that also stores its
 * pacing and, from A47 on, the dials engine's run (`flash`) and each slot's
 * dials (`slot.flash`); a part from before A47 stores its level instead.
 * Its tries are recorded, not counted (`masteryMode` null; the kind's
 * `evidenceOf` is null for them): a kind's results stay inside it, and no
 * reader of arithmetic's evidence sees them. Its settings are a grown-up's
 * dials, the find-the-level switch and the old level nudge (`./settings`).
 * The server chooses each next problem when a try is recorded
 * (`nextChosenAfterTry`). Pure, client-safe.
 */

import type { ProblemSlot, SessionPart, TryPayload } from '@/db/schema/session-plans'
import type { Presentation } from '../../../kind'
import type { TryEntryPayload } from '../../entry'
import { pacedLevelOf } from '../paced/settings'
import { type FlashDials, type FlashRun, parseFlashDials } from './dials'
import { FLASH_STEPS } from './levels'
import { type FlashSettings, parseFlashSettings } from './settings'

export { type FlashSettings, parseFlashSettings }

export const FLASH_ANZAN = 'flash_anzan'

/** How the part's terms are paced (§5.1 `pacing`) */
export interface FlashPacing {
  perTermMs: number
}

/**
 * A Flash part as stored: arithmetic's, with its pacing (from A47, the start
 * dials' seconds, for an older bundle) and the engine's run as it stands
 * (`flash`, rewritten with each counted first try); a part from before A47
 * has its level instead of a run
 */
export type FlashPart = SessionPart & {
  presentation: typeof FLASH_ANZAN
  level?: number
  pacing: FlashPacing
  flash?: FlashRun
}

/** A Flash try's payload, built by the server from its part (`snapshotOf`) */
export interface FlashPayload extends TryPayload, TryEntryPayload {
  kind: 'arithmetic'
  presentation: typeof FLASH_ANZAN
  /**
   * Whether the try was part of finding the kid's level (A52): the server's
   * own: the slot's stamp (`flashFinding`, its dials set while finding), or
   * for a slot from before A52 the part's run as stored when the try came in
   * (`mode` `finding`); never the screen's. On every Flash try stored from A52,
   * false too; a row without it is older
   */
  finding?: boolean
  /** The part's old level: only on a try of a part from before A47 */
  level?: number
  pacing: FlashPacing
  /** The answered slot's dials (A47): a try's row stands alone */
  flash?: FlashDials
  /** When each term appeared, ms after the flash began (its last run) */
  termsRevealedAtMs?: number[]
  /** How many times the flash started again from its first term (a pause mid-flash) */
  replays?: number
  /** How many times the kid tapped Watch again (A43): an integer 1 to 99, absent for none */
  again?: number
  /**
   * The dials the screen says it showed, read from its slot (review F2); only
   * a try whose dials are the answered slot's moves the run. An older bundle
   * sends none.
   */
  dialsShown?: FlashDials
  /**
   * The kid gave up (A48): kept only on a try with no answer (a skip), so a
   * give-up is always judged wrong. It is a miss for the dials, and its item
   * is not asked again in the part's retry rounds
   */
  gaveUp?: true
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

/**
 * Whether a recorded try is a Flash give-up (A48): a try with no answer
 * whose stored payload says the kid gave up. The arithmetic cursor keeps its
 * item out of the retry rounds (the answer showed)
 */
export function isFlashGiveUp(t: { outcome?: unknown; payload?: unknown }): boolean {
  const payload = t.payload as { presentation?: unknown; gaveUp?: unknown } | null | undefined
  return (
    t.outcome !== undefined &&
    t.outcome !== 'answered' &&
    payload?.presentation === FLASH_ANZAN &&
    payload.gaveUp === true
  )
}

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

/** A Flash part's run (A47), when it has one; null for a part from before A47 */
export function flashRunOf(part: object | null | undefined): FlashRun | null {
  const run = (part as { flash?: unknown } | null | undefined)?.flash
  if (typeof run !== 'object' || run === null) return null
  const { mode, dials, bounds } = run as { mode?: unknown; dials?: unknown; bounds?: unknown }
  if (mode !== 'finding' && mode !== 'everyday') return null
  if (!parseFlashDials(dials) || typeof bounds !== 'object' || bounds === null) return null
  return run as FlashRun
}

/** A slot's dials (A47), when it has them */
export function flashSlotDialsOf(
  slot: Pick<ProblemSlot, 'flash'> | null | undefined
): FlashDials | null {
  return parseFlashDials(slot?.flash)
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
  // A47: the server makes the next problem when a try is recorded
  nextChosenAfterTry: true,
}
