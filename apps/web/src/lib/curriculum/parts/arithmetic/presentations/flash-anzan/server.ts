/**
 * The server's half of a Flash try (K8, A47):
 *
 * - The payload it stores, built from the part and the answered slot (from
 *   A47 the slot's dials and the seconds it flashed at; a part from before
 *   A47 its level and pacing; never the client's) and the screen's own
 *   observations (the reveal times, the replays, the taps on Watch again,
 *   A43), kept only when they are well formed.
 * - The step after a try (`flashAfterTry`, the kind's `afterTry` for a Flash
 *   part with a run): a counted first try on the cursor, from a screen that
 *   says it showed the answered slot's dials, moves the dials engine, and
 *   when the next first-pass slot's dials differ from the engine's, that
 *   slot's problem is made anew at them, in the try's write; the run settles
 *   on the dials it was made at (review F3).
 *
 * Pure: the problem generator holds no outside state, so the write may run
 * again (it then makes another problem; either is a problem at the dials).
 */

import type { ProblemSlot, SessionPart, TryOutcome, TryPayload } from '@/db/schema/session-plans'
import type { KindTry, KindTryRecord } from '../../../kind'
import type { ArithmeticState } from '../../state'
import { replaysOf } from '../paced/settings'
import { type FlashRun, flashVerdictOf, parseFlashDials, sameDials, stepDials } from './dials'
import { flashSlotOf } from './make'
import {
  type FlashPayload,
  flashAgainOf,
  flashPartOf,
  flashRunOf,
  flashSlotDialsOf,
} from './presentation'

/** At most this many reveal times (the longest flash is 7 terms) */
const MAX_TERMS = 20

function revealTimesOf(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_TERMS) return undefined
  if (!value.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)) return undefined
  return value.map((v) => Math.round(v as number))
}

/**
 * A Flash try's stored payload. A slot with dials (A47) gives its dials and
 * the seconds it flashed at; a part from before A47 its level and pacing.
 * The dials the screen says it showed (`dialsShown`, read by the screen
 * from its slot; an older bundle sends none) are kept when well formed. A
 * give-up (`gaveUp`, A48) is kept only on a try with no answer (`outcome`
 * not `answered`), which the server judges wrong whatever the screen says.
 * `finding` (A52) is the server's own: whether the dials the slot showed
 * were set while the run was finding the level (`slot.flashFinding`, set
 * wherever a slot's dials are), so a retry or do-over tells of the settings
 * it shows, whenever it comes. A slot from before A52 has no stamp: then the
 * part's run, as stored when the try comes in (before the try moves it); a
 * part without a run (from before A47) never finds it. Whatever the screen
 * sends for it is ignored.
 */
export function flashPayloadOf(
  part: object,
  sent: TryPayload,
  slot?: Pick<ProblemSlot, 'flash' | 'flashFinding'>,
  outcome: TryOutcome = 'answered'
): FlashPayload {
  const dials = flashSlotDialsOf(slot)
  const { level, pacing } = flashPartOf(part)
  const termsRevealedAtMs = revealTimesOf(sent.termsRevealedAtMs)
  const replays = replaysOf(sent.replays)
  // The taps on Watch again (A43), kept only when well formed; a malformed
  // count is dropped, not refused (the answer is still the kid's)
  const again = flashAgainOf(sent)
  const dialsShown = parseFlashDials((sent as { dialsShown?: unknown }).dialsShown)
  const gaveUp = outcome !== 'answered' && (sent as { gaveUp?: unknown }).gaveUp === true
  return {
    kind: 'arithmetic',
    presentation: 'flash_anzan',
    finding:
      typeof slot?.flashFinding === 'boolean'
        ? slot.flashFinding
        : flashRunOf(part)?.mode === 'finding',
    ...(dials ? { flash: dials, pacing: { perTermMs: dials.perTermMs } } : { level, pacing }),
    ...(termsRevealedAtMs ? { termsRevealedAtMs } : {}),
    ...(replays !== undefined ? { replays } : {}),
    ...(again !== undefined ? { again } : {}),
    ...(dialsShown ? { dialsShown } : {}),
    ...(gaveUp ? { gaveUp: true as const } : {}),
  }
}

function isoOf(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isNaN(ms) ? new Date(0).toISOString() : new Date(ms).toISOString()
}

/**
 * The Flash part after a recorded try (A47), or null when nothing changes.
 * Only a counted first try of round 0 moves the run (a retry, a do-over and
 * a practice-only try change nothing), and only from a screen that holds
 * for the reply: its try says the dials it showed, and they must be the
 * answered slot's (review F2). An older bundle says none: it shows each next
 * slot as built, so the part plays as built and the run stays as it was.
 * The verdict is the engine's (`flashVerdictOf`: right, quick, a give-up).
 * `state` is the cursor after the try: its `slotIndex` is the next
 * first-pass slot, parked past the end during retry rounds. That slot, when
 * its dials are not the run's now, gets a problem made at them, down the
 * fallback chain, and the run settles on the dials it was made at
 * (`flashSlotOf`); when even the easiest fails the slot keeps its problem
 * (the part stays playable), the run takes its dials, and the failure is
 * logged. The slot's `flashFinding` (A52) says whether its dials were set
 * while finding: written with a made problem, and again when the run asks
 * for the dials the slot has; a slot that could not be made keeps its own.
 */
export function flashAfterTry(
  part: SessionPart,
  state: ArithmeticState,
  t: KindTry & KindTryRecord
): SessionPart | null {
  const run = flashRunOf(part)
  if (!run) return null
  // Counted (`isCountedTry`, read here without `@/db`: the server half's gate)
  if (t.kind !== 'first' || t.round !== 0 || t.practiceOnly || t.result.voided === true) return null
  // The screen showed the answered slot's dials: it held for the reply
  const payload = t.payload as { flash?: unknown; dialsShown?: unknown }
  const answered = parseFlashDials(payload.flash)
  const shown = parseFlashDials(payload.dialsShown)
  if (!answered || !shown || !sameDials(answered, shown)) return null

  const verdict = flashVerdictOf({
    isCorrect: t.isCorrect,
    responseTimeMs: t.result.responseTimeMs,
    again: flashAgainOf(t.payload),
    wasIdleCapped: t.result.wasIdleCapped,
    gaveUp: (t.payload as { gaveUp?: unknown }).gaveUp === true,
  })
  const at = isoOf(t.result.timestamp)
  const stepped: FlashRun = stepDials(run, verdict, at)

  let next = stepped
  let slots = part.slots
  const index = state.slotIndex
  const slot = slots[index]
  if (slot) {
    const settled = flashSlotOf(
      stepped,
      { allowedSkills: slot.constraints?.allowedSkills },
      at,
      flashSlotDialsOf(slot)
    )
    next = settled.run
    const { made } = settled
    // A52: the slot says whether its dials were set while finding the level
    const flashFinding = next.mode === 'finding'
    if (made) {
      slots = slots.map((s, i) =>
        i === index
          ? {
              ...s,
              problem: made.problem,
              constraints: made.constraints,
              flash: made.dials,
              flashFinding,
            }
          : s
      )
    } else if (!settled.failed) {
      // Kept: the run, moved on, asks for the dials the slot has. A slot
      // from before A52 has no stamp and reads the run, which says the same
      if (slot.flashFinding !== undefined && slot.flashFinding !== flashFinding) {
        slots = slots.map((s, i) => (i === index ? { ...s, flashFinding } : s))
      }
    } else {
      // The slot keeps the dials it was given, and its stamp with them
      console.error('[flashAfterTry] no problem at the dials nor any easier; the slot stays', {
        slotId: slot.slotId,
        dials: stepped.dials,
      })
    }
  }

  if (slots === part.slots && JSON.stringify(next) === JSON.stringify(run)) return null
  return { ...part, slots, flash: next } as SessionPart
}
