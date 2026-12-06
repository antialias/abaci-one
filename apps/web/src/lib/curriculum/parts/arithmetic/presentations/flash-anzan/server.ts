/**
 * The server's half of a Flash try (K8, A47):
 *
 * - The payload it stores, built from the part and the answered slot (from
 *   A47 the slot's dials and the seconds it flashed at; a part from before
 *   A47 its level and pacing; never the client's) and the screen's own
 *   observations (the reveal times, the replays, the taps on Watch again,
 *   A43), kept only when they are well formed.
 * - The step after a try (`flashAfterTry`, the kind's `afterTry` for a Flash
 *   part with a run): a counted first try on the cursor moves the dials
 *   engine, and when the next first-pass slot's dials differ from the
 *   engine's, that slot's problem is made anew at them, in the try's write.
 *
 * Pure: the problem generator holds no outside state, so the write may run
 * again (it then makes another problem; either is a problem at the dials).
 */

import { isCountedTry } from '@/db/schema/session-plan-helpers'
import type { ProblemSlot, SessionPart, TryPayload } from '@/db/schema/session-plans'
import type { KindTry, KindTryRecord } from '../../../kind'
import type { ArithmeticState } from '../../state'
import { replaysOf } from '../paced/settings'
import { type FlashRun, flashVerdictOf, sameDials, stepDials } from './dials'
import { flashProblemAt } from './make'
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
 */
export function flashPayloadOf(
  part: object,
  sent: TryPayload,
  slot?: Pick<ProblemSlot, 'flash'>
): FlashPayload {
  const dials = flashSlotDialsOf(slot)
  const { level, pacing } = flashPartOf(part)
  const termsRevealedAtMs = revealTimesOf(sent.termsRevealedAtMs)
  const replays = replaysOf(sent.replays)
  // The taps on Watch again (A43), kept only when well formed; a malformed
  // count is dropped, not refused (the answer is still the kid's)
  const again = flashAgainOf(sent)
  return {
    kind: 'arithmetic',
    presentation: 'flash_anzan',
    ...(dials ? { flash: dials, pacing: { perTermMs: dials.perTermMs } } : { level, pacing }),
    ...(termsRevealedAtMs ? { termsRevealedAtMs } : {}),
    ...(replays !== undefined ? { replays } : {}),
    ...(again !== undefined ? { again } : {}),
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
 * a practice-only try change nothing); its verdict is the engine's
 * (`flashVerdictOf`: right, quick, a give-up). `state` is the cursor after
 * the try: its `slotIndex` is the next first-pass slot, parked past the end
 * during retry rounds. That slot, when its dials are not the run's now, gets
 * a problem made at them, down the fallback chain; when even that fails the
 * slot keeps its problem (the part stays playable) and the failure is logged.
 */
export function flashAfterTry(
  part: SessionPart,
  state: ArithmeticState,
  t: KindTry & KindTryRecord
): SessionPart | null {
  const run = flashRunOf(part)
  if (!run) return null
  if (t.kind !== 'first' || t.round !== 0 || t.practiceOnly || !isCountedTry(t.result)) return null

  const verdict = flashVerdictOf({
    isCorrect: t.isCorrect,
    responseTimeMs: t.result.responseTimeMs,
    again: flashAgainOf(t.payload),
    wasIdleCapped: t.result.wasIdleCapped,
    gaveUp: (t.payload as { gaveUp?: unknown }).gaveUp === true,
  })
  const next: FlashRun = stepDials(run, verdict, isoOf(t.result.timestamp))

  let slots = part.slots
  const index = state.slotIndex
  const slot = slots[index]
  if (slot) {
    const held = flashSlotDialsOf(slot)
    if (!held || !sameDials(held, next.dials)) {
      const made = flashProblemAt(
        next.dials,
        { allowedSkills: slot.constraints?.allowedSkills },
        next.bounds
      )
      if (made) {
        slots = slots.map((s, i) =>
          i === index
            ? { ...s, problem: made.problem, constraints: made.constraints, flash: made.dials }
            : s
        )
      } else {
        console.error('[flashAfterTry] no problem at the dials nor any easier; the slot stays', {
          slotId: slot.slotId,
          dials: next.dials,
        })
      }
    }
  }

  if (slots === part.slots && JSON.stringify(next) === JSON.stringify(run)) return null
  return { ...part, slots, flash: next } as SessionPart
}
