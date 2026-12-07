/**
 * Flash's part (A47): built whole at the run's start dials, every slot
 * carrying its own dials (`slot.flash`) and a problem made at them
 * (`./make.ts`, with its fallback chain). The run starts at the dials its
 * level slot was made at (`flashSlotOf`, review F3). In everyday mode the
 * first slot is the warm-up, one number fewer. The part carries the run (`flash`) and, for
 * an older bundle, `pacing.perTermMs` = the start dials' seconds. Its size is
 * the minutes over the start dials' seconds an item, at least 2, so the
 * bar's dots never change as the dials move. Server-only (the planner's
 * skill constraints).
 */

import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { ProblemSlot, SessionPart } from '@/db/schema/session-plans'
import { ProblemGenerationError } from '../../../../problem-generator'
import type { PlannedPart, PlanSpec } from '../../../planner-registry'
import { buildConstraintsFromPracticingSkills } from '../../plan'
import { constraintsOf, type FlashRun, secondsPerItemOf, warmUpDialsOf } from './dials'
import { type FlashMade, flashProblemAt, flashSlotOf } from './make'
import { FLASH_ANZAN, type FlashPart } from './presentation'

/** Items in the part: minutes over the start dials' seconds an item, at least 2 */
export function flashItemCount(
  spec: Pick<PlanSpec, 'minutes'>,
  run: FlashRun,
  override?: number
): number {
  return override ?? Math.max(2, Math.floor((spec.minutes * 60) / secondsPerItemOf(run.dials)))
}

/**
 * The part at the run's start: the level slot first (the first, or the
 * second after the warm-up), the run settled on the dials it was made at;
 * then every other slot at the run's dials (the first at the warm-up's in
 * everyday mode), each down its fallback chain when the kid's skills cannot
 * make it. A slot that cannot be made even at the easiest dials is the
 * generator's error, as at the old ladder's level 1. `at` stamps a find the
 * settle makes.
 */
export function buildFlashPart(
  spec: PlanSpec,
  start: FlashRun,
  readySkills: readonly PlayerSkillMastery[],
  at: string,
  override?: number
): PlannedPart<FlashPart> {
  const { allowedSkills } = buildConstraintsFromPracticingSkills([...readySkills])
  const failed = (asked: FlashRun['dials']) =>
    new ProblemGenerationError(
      `Flash: no problem at ${asked.numbers} numbers, sums ${asked.sums}, nor any easier`,
      constraintsOf(asked, { allowedSkills })
    )
  const level = flashSlotOf(start, { allowedSkills }, at)
  if (!level.made) throw failed(start.dials)
  const run = level.run
  const warmUp = warmUpDialsOf(run)
  const levelIndex = warmUp ? 1 : 0
  const count = flashItemCount(spec, run, override)
  const slots: ProblemSlot[] = Array.from({ length: count }, (_, index) => {
    const asked = index === 0 && warmUp ? warmUp : run.dials
    const made: FlashMade | null =
      index === levelIndex ? level.made : flashProblemAt(asked, { allowedSkills }, run.bounds)
    if (!made) throw failed(asked)
    return {
      slotId: crypto.randomUUID(),
      index,
      purpose: 'focus',
      constraints: made.constraints,
      problem: made.problem,
      flash: made.dials,
      flashFinding: run.mode === 'finding',
    }
  })
  return {
    kind: 'arithmetic',
    partNumber: spec.firstPartNumber,
    type: FLASH_ANZAN as SessionPart['type'],
    presentation: FLASH_ANZAN,
    format: 'vertical',
    useAbacus: false,
    slots,
    estimatedMinutes: Math.round(spec.minutes),
    gameAfter: spec.part.gameAfter,
    pacing: { perTermMs: run.dials.perTermMs },
    flash: run,
  } as PlannedPart<FlashPart>
}
