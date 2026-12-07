/**
 * Arithmetic's session parts (practice-kinds K6a-2, A28.10): the slots of one
 * part, their purposes, constraints, term counts and complexity bounds, and
 * the problems generated for them. Moved verbatim from `session-planner.ts`,
 * which is now the kind-blind host; `planner.ts` calls it.
 */

import { isActive, type PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type {
  PlanGenerationConfig,
  ProblemSlot,
  SessionPart,
  SessionPartType,
} from '@/db/schema/session-plans'
import type { SkillCostCalculator } from '@/utils/skillComplexity'
import type { SkillBktResult } from '../../bkt'
import { applyTermCountOverride } from '../../comfort-level'
import { WEAK_SKILL_THRESHOLDS } from '../../config'
import type { CurriculumPhase, getPhaseSkillConstraints } from '../../definitions'
import {
  computeTermCountRange,
  type TermCountExplanation,
  type TermCountScalingConfig,
} from './config/term-count-scaling'
import {
  type PartSizeRequest,
  placeStretchSlots,
  slotWithProblem,
  stretchCountOf,
  stretchSlotOf,
} from './size/build'
import { sampleCandidatesFor } from './size/levels'

/**
 * Build a single session part with the appropriate slots, yielding the event
 * loop periodically to allow Socket.IO broadcasts to flush during problem
 * generation.
 *
 * @param weakSkills - Skills identified by BKT as weak (low P(known)).
 *   These are used for both focus and reinforce slots to prioritize practice.
 * @param size - The part's number size (number size N2): its ordinary width
 *   and, when it stretches, its stretch slots, appended to the purposes of
 *   the other `n − nStretch` problems. Absent = today's part, 2-digit terms.
 * @param askedForMove - A grown-up's asked-for move when this part leans on
 *   it (A57; `weakSkills` is then that move alone): its focus and reinforce
 *   slots carry it, so the per-term cap does not count its cost. Absent =
 *   today's slots.
 */
export async function buildSessionPartAsync(
  partNumber: number,
  type: SessionPartType,
  totalDurationMinutes: number,
  avgTimeSeconds: number,
  config: PlanGenerationConfig,
  phaseConstraints: ReturnType<typeof getPhaseSkillConstraints>,
  needsReview: PlayerSkillMastery[],
  currentPhase: CurriculumPhase | undefined,
  normalizedWeight?: number,
  costCalculator?: SkillCostCalculator,
  studentMaxSkillCost?: number,
  weakSkills?: string[],
  overrideProblemsPerPart?: number,
  shufflePurposes = true,
  comfortLevel = 0.3,
  comfortFactors?: TermCountExplanation['factors'],
  comfortAdjustment?: number,
  rawComfortLevel?: number,
  termCountScalingConfig?: TermCountScalingConfig,
  onProblemGenerated?: (current: number, total: number) => void,
  size?: PartSizeRequest,
  askedForMove?: string
): Promise<SessionPart> {
  // Get time allocation for this part (use normalized weight if provided)
  const partWeight = normalizedWeight ?? config.partTimeWeights[type]
  const partDurationMinutes = totalDurationMinutes * partWeight
  const totalProblemCount =
    overrideProblemsPerPart ?? Math.max(2, Math.floor((partDurationMinutes * 60) / avgTimeSeconds))
  const stretch = size?.stretch
  const stretchCount = stretch ? stretchCountOf(totalProblemCount, stretch.share) : 0
  // Today's purpose arithmetic runs over the problems that do not stretch
  const partProblemCount = totalProblemCount - stretchCount
  const digits = size?.digits ?? 2

  const challengeMinBudget = config.purposeComplexityBounds.challenge[type].min ?? 0
  const canDoChallenge =
    studentMaxSkillCost !== undefined && studentMaxSkillCost >= challengeMinBudget

  const weights = {
    focus: config.focusWeight,
    reinforce: config.reinforceWeight,
    review: config.reviewWeight,
    challenge: canDoChallenge ? (config.challengeWeight ?? 0.2) : 0,
  }
  const totalWeight = weights.focus + weights.reinforce + weights.review + weights.challenge

  const focusCount = Math.round((partProblemCount * weights.focus) / totalWeight)
  const reinforceCount = Math.round((partProblemCount * weights.reinforce) / totalWeight)
  const reviewCount = Math.round((partProblemCount * weights.review) / totalWeight)
  const challengeCount = canDoChallenge
    ? Math.max(0, partProblemCount - focusCount - reinforceCount - reviewCount)
    : 0
  const adjustedFocusCount =
    focusCount + (canDoChallenge ? 0 : partProblemCount - focusCount - reinforceCount - reviewCount)

  const slots: ProblemSlot[] = []

  const focusConstraints =
    weakSkills && weakSkills.length > 0
      ? addWeakSkillsToTargets(phaseConstraints, weakSkills)
      : phaseConstraints

  // A leaning slot (A57) carries the asked-for move for the generator's cap
  const leaning = (slot: ProblemSlot): ProblemSlot =>
    askedForMove ? { ...slot, constraints: { ...slot.constraints, askedForMove } } : slot

  for (let i = 0; i < adjustedFocusCount; i++) {
    slots.push(
      leaning(
        createSlot(
          slots.length,
          'focus',
          focusConstraints,
          type,
          config,
          costCalculator,
          studentMaxSkillCost,
          comfortLevel,
          comfortFactors,
          comfortAdjustment,
          rawComfortLevel,
          termCountScalingConfig,
          digits
        )
      )
    )
  }
  for (let i = 0; i < reinforceCount; i++) {
    slots.push(
      leaning(
        createSlot(
          slots.length,
          'reinforce',
          focusConstraints,
          type,
          config,
          costCalculator,
          studentMaxSkillCost,
          comfortLevel,
          comfortFactors,
          comfortAdjustment,
          rawComfortLevel,
          termCountScalingConfig,
          digits
        )
      )
    )
  }
  for (let i = 0; i < reviewCount; i++) {
    const skill = needsReview[i % Math.max(1, needsReview.length)]
    slots.push(
      createSlot(
        slots.length,
        'review',
        skill ? buildConstraintsForSkill(skill, phaseConstraints) : phaseConstraints,
        type,
        config,
        costCalculator,
        studentMaxSkillCost,
        comfortLevel,
        comfortFactors,
        comfortAdjustment,
        rawComfortLevel,
        termCountScalingConfig,
        digits
      )
    )
  }
  for (let i = 0; i < challengeCount; i++) {
    slots.push(
      createSlot(
        slots.length,
        'challenge',
        phaseConstraints,
        type,
        config,
        costCalculator,
        studentMaxSkillCost,
        comfortLevel,
        comfortFactors,
        comfortAdjustment,
        rawComfortLevel,
        termCountScalingConfig,
        digits
      )
    )
  }

  // The stretch slots (number size N2): challenge slots one digit wider, on
  // the solid skills, in the slot's own comfort range
  const stretchSlots: ProblemSlot[] = []
  if (stretch) {
    const { range, explanation } = getTermCountForPartType(
      type,
      config,
      comfortLevel,
      comfortFactors,
      comfortAdjustment,
      rawComfortLevel,
      termCountScalingConfig
    )
    for (let i = 0; i < stretchCount; i++) {
      stretchSlots.push(
        stretchSlotOf({
          index: slots.length + i,
          stretch,
          forbiddenSkills: phaseConstraints.forbiddenSkills,
          termCount: range,
          termCountExplanation: explanation,
          maxComplexityBudgetPerTerm: config.purposeComplexityBounds.focus[type]?.max,
        })
      )
    }
  }

  // Shuffled, a stretch slot is spread as a challenge slot is; unshuffled, it
  // takes every round(1 / share)-th place
  const shuffledSlots = shufflePurposes
    ? intelligentShuffle(stretchSlots.length > 0 ? [...slots, ...stretchSlots] : slots)
    : stretch && stretchSlots.length > 0
      ? placeStretchSlots(slots, stretchSlots, stretch.share)
      : slots

  // A stretch slot that cannot be built becomes an ordinary focus slot
  const focusSlotAt = (index: number) =>
    leaning(
      createSlot(
        index,
        'focus',
        focusConstraints,
        type,
        config,
        costCalculator,
        studentMaxSkillCost,
        comfortLevel,
        comfortFactors,
        comfortAdjustment,
        rawComfortLevel,
        termCountScalingConfig,
        digits
      )
    )

  // Generate problems with async yielding for Socket.IO broadcast flushing
  const slotsWithProblems: ProblemSlot[] = []
  for (let i = 0; i < shuffledSlots.length; i++) {
    const slot = shuffledSlots[i]
    slotsWithProblems.push(slotWithProblem(slot, costCalculator, () => focusSlotAt(slot.index)))
    onProblemGenerated?.(i + 1, shuffledSlots.length)

    // Yield event loop every 3 problems to allow Socket.IO broadcasts to flush
    if (onProblemGenerated && (i + 1) % 3 === 0 && i < shuffledSlots.length - 1) {
      await new Promise<void>((r) => setTimeout(r, 0))
    }
  }

  return {
    kind: 'arithmetic',
    partNumber,
    type,
    format: type === 'linear' ? 'linear' : 'vertical',
    useAbacus: type === 'abacus',
    slots: slotsWithProblems,
    estimatedMinutes: Math.round(partDurationMinutes),
  }
}

/**
 * Identify weak skills from BKT estimates.
 *
 * A skill is considered "weak" when BKT confidently estimates a low P(known).
 * These skills should be prioritized in practice to help the student improve.
 *
 * @param bktResults - BKT results keyed by skillId
 * @returns Array of skillIds that are weak and should be prioritized
 */
export function identifyWeakSkills(bktResults: Map<string, SkillBktResult> | undefined): string[] {
  if (!bktResults) return []

  const weakSkills: string[] = []
  const { confidenceThreshold, pKnownThreshold } = WEAK_SKILL_THRESHOLDS

  for (const [skillId, result] of bktResults) {
    // Weak = confident that P(known) is low
    if (result.confidence >= confidenceThreshold && result.pKnown < pKnownThreshold) {
      weakSkills.push(skillId)
    }
  }

  return weakSkills
}

/**
 * Get term count constraints based on part type, comfort level, and config overrides.
 *
 * Uses dynamic comfort-based scaling, with config overrides acting as ceiling.
 *
 * @param partType - The session part type
 * @param config - Plan generation config (contains parent/teacher overrides)
 * @param comfortLevel - Student comfort level (0-1)
 * @param comfortFactors - Individual factors that produced the comfort level
 * @returns The final range and an explanation for UI display
 */
function getTermCountForPartType(
  partType: SessionPartType,
  config: PlanGenerationConfig,
  comfortLevel: number,
  comfortFactors?: TermCountExplanation['factors'],
  comfortAdjustment?: number,
  rawComfortLevel?: number,
  termCountScalingConfig?: TermCountScalingConfig
): { range: { min: number; max: number }; explanation: TermCountExplanation } {
  const dynamicRange = computeTermCountRange(partType, comfortLevel, termCountScalingConfig)

  // Get config override for this part type (parent/teacher setting)
  const override =
    partType === 'abacus'
      ? config.abacusTermCount
      : partType === 'visualization'
        ? config.visualizationTermCount
        : config.linearTermCount

  const finalRange = applyTermCountOverride(dynamicRange, override)

  const factors = comfortFactors ?? {
    avgMastery: null,
    sessionMode: 'maintenance',
    modeMultiplier: 1.0,
    skillCountBonus: 0,
  }

  return {
    range: finalRange,
    explanation: {
      comfortLevel,
      factors,
      dynamicRange,
      override: override ?? null,
      finalRange,
      ...(comfortAdjustment !== undefined && comfortAdjustment !== 0
        ? { comfortAdjustment, rawComfortLevel }
        : {}),
    },
  }
}

/**
 * Get complexity bounds (min/max) for a specific purpose and part type.
 *
 * For visualization mode, the max budget is dynamically calculated to ensure
 * the student's current learning skills can appear. This prevents the static
 * max from blocking skills the student is supposed to be practicing.
 *
 * @param purpose - The slot purpose (focus, reinforce, review, challenge)
 * @param partType - The part type (abacus, visualization, linear)
 * @param config - Plan generation config with default bounds
 * @param studentMaxSkillCost - The max effective cost for any skill the student has
 *                              (includes mastery multiplier). Used to set dynamic
 *                              visualization budget.
 */
function getComplexityBoundsForSlot(
  purpose: ProblemSlot['purpose'],
  partType: SessionPartType,
  config: PlanGenerationConfig,
  studentMaxSkillCost?: number
): { min?: number; max?: number } {
  const purposeBounds = config.purposeComplexityBounds?.[purpose]
  if (!purposeBounds) {
    return {}
  }

  const partBounds = purposeBounds[partType]
  if (!partBounds) {
    return {}
  }

  let maxBudget = partBounds.max ?? undefined

  // For visualization mode with non-challenge purposes, use dynamic max budget
  // This ensures skills the student is learning can appear in visualization
  if (
    partType === 'visualization' &&
    purpose !== 'challenge' &&
    studentMaxSkillCost !== undefined
  ) {
    // Use the higher of: static config max, or student's max skill cost
    // This allows learning skills to surface while still respecting config if higher
    if (maxBudget === undefined || studentMaxSkillCost > maxBudget) {
      maxBudget = studentMaxSkillCost
    }
  }

  return {
    min: partBounds.min ?? undefined,
    max: maxBudget,
  }
}

function createSlot(
  index: number,
  purpose: ProblemSlot['purpose'],
  baseConstraints: ReturnType<typeof getPhaseSkillConstraints>,
  partType: SessionPartType,
  config: PlanGenerationConfig,
  costCalculator?: SkillCostCalculator,
  studentMaxSkillCost?: number,
  comfortLevel = 0.3,
  comfortFactors?: TermCountExplanation['factors'],
  comfortAdjustment?: number,
  rawComfortLevel?: number,
  termCountScalingConfig?: TermCountScalingConfig,
  digits = 2
): ProblemSlot {
  // Get complexity bounds for this purpose + part type combination
  // Pass studentMaxSkillCost for dynamic visualization budget
  const complexityBounds = getComplexityBoundsForSlot(
    purpose,
    partType,
    config,
    studentMaxSkillCost
  )

  // Get dynamic term count range based on comfort level
  const { range: termCount, explanation: termCountExplanation } = getTermCountForPartType(
    partType,
    config,
    comfortLevel,
    comfortFactors,
    comfortAdjustment,
    rawComfortLevel,
    termCountScalingConfig
  )

  // Wider than today's 2 digits only at a size level above 1 (number size N1),
  // and then sampled, not enumerated (N4)
  const sampleCandidates = sampleCandidatesFor(digits)
  const constraints = {
    allowedSkills: baseConstraints.allowedSkills,
    targetSkills: baseConstraints.targetSkills,
    forbiddenSkills: baseConstraints.forbiddenSkills,
    termCount,
    digitRange: { min: 1, max: digits },
    ...(sampleCandidates !== undefined && { sampleCandidates }),
    // Add complexity budget constraints based on purpose
    ...(complexityBounds.min !== undefined && {
      minComplexityBudgetPerTerm: complexityBounds.min,
    }),
    ...(complexityBounds.max !== undefined && {
      maxComplexityBudgetPerTerm: complexityBounds.max,
    }),
  }

  // Problem is generated later in buildSessionPart after shuffling
  return {
    slotId: crypto.randomUUID(),
    index,
    purpose,
    constraints,
    problem: undefined,
    complexityBounds,
    termCountExplanation,
  }
}

export function findSkillsNeedingReview(
  mastery: PlayerSkillMastery[],
  intervals: { mastered: number; practicing: number }
): PlayerSkillMastery[] {
  const now = Date.now()
  return mastery.filter((s) => {
    // Only consider skills that are being practiced
    if (!isActive(s.practiceLevel)) return false
    if (!s.lastPracticedAt) return false

    const daysSinceLastPractice =
      (now - new Date(s.lastPracticedAt).getTime()) / (1000 * 60 * 60 * 24)

    // Use the mastered interval for practicing skills (they're all "practicing" now)
    return daysSinceLastPractice > intervals.mastered
  })
}

/**
 * Build skill constraints from the student's actual mastered skills
 *
 * This creates constraints where:
 * - allowedSkills: all practicing skills (problems may ONLY use these skills)
 * - targetSkills: EMPTY (no targeting preference by default)
 * - forbiddenSkills: empty (don't exclude anything explicitly)
 *
 * IMPORTANT: targetSkills is empty by default, NOT all practicing skills.
 * This allows the differentiation between classic and adaptive modes:
 * - Classic: Uses these constraints directly → even skill distribution
 * - Adaptive: addWeakSkillsToTargets() adds only weak skills → focused practice
 */
export function buildConstraintsFromPracticingSkills(
  practicingSkills: PlayerSkillMastery[]
): ReturnType<typeof getPhaseSkillConstraints> {
  const skills: Record<string, Record<string, boolean>> = {}

  for (const skill of practicingSkills) {
    // Parse skill ID format: "category.skillKey" like "fiveComplements.4=5-1" or "basic.+3"
    const [category, skillKey] = skill.skillId.split('.')

    if (category && skillKey) {
      if (!skills[category]) {
        skills[category] = {}
      }
      skills[category][skillKey] = true
    }
  }

  // allowedSkills: problems can ONLY use these skills (whitelist)
  // targetSkills: EMPTY by default - no targeting preference
  //
  // IMPORTANT: targetSkills MUST be empty here, not all skills!
  // When targetSkills = all skills, the problem generator accepts ANY problem
  // that uses allowed skills (since all allowed skills are also targets).
  // When targetSkills = empty, the problem generator generates an even
  // distribution across allowed skills.
  // When targetSkills = specific weak skills, the problem generator
  // ONLY accepts problems using those weak skills (100% hit rate).
  //
  // The differentiation between adaptive and classic modes happens because:
  // - Classic: Uses phaseConstraints (empty targetSkills) → even distribution
  // - Adaptive: addWeakSkillsToTargets() adds only weak skills → focused practice
  return {
    allowedSkills: skills,
    targetSkills: {}, // Empty by default - targeting added by addWeakSkillsToTargets()
    forbiddenSkills: {},
  } as ReturnType<typeof getPhaseSkillConstraints>
}

/**
 * Build constraints for targeting a specific skill.
 *
 * IMPORTANT: Uses the full baseConstraints.allowedSkills as the allowed skill set,
 * but sets only the target skill as targetSkills. This is critical because:
 *
 * - allowedSkills acts as a WHITELIST (problems can ONLY use these skills)
 * - Some skills have prerequisites (e.g., heavenBeadSubtraction needs heavenBead
 *   to first reach a state with ones digit >= 5)
 * - If we only allow the target skill, we can't use prerequisite skills to reach
 *   the state needed to use the target skill
 *
 * @param skill - The specific skill to target
 * @param baseConstraints - The student's full practicing skill constraints (used as whitelist)
 */
function buildConstraintsForSkill(
  skill: PlayerSkillMastery,
  baseConstraints: ReturnType<typeof getPhaseSkillConstraints>
): ReturnType<typeof getPhaseSkillConstraints> {
  // Parse skill ID to determine target
  // Format: "category.skillKey" like "fiveComplements.4=5-1"
  const [category, skillKey] = skill.skillId.split('.')

  const constraints = {
    // Use ALL practicing skills as the allowed set (whitelist)
    allowedSkills: baseConstraints.allowedSkills,
    // Target just the specific skill we want to reinforce/review
    targetSkills: {} as Record<string, Record<string, boolean>>,
    forbiddenSkills: baseConstraints.forbiddenSkills,
  }

  if (category && skillKey) {
    constraints.targetSkills[category] = { [skillKey]: true }
  }

  return constraints as ReturnType<typeof getPhaseSkillConstraints>
}

/**
 * Add weak skills to targetSkills in constraints.
 *
 * This modifies the constraints to ONLY target weak skills (identified by BKT),
 * replacing any existing targetSkills. The problem generator will specifically
 * prefer problems that exercise these weak skills, rather than spreading
 * attention across all allowed skills.
 *
 * IMPORTANT: We start with an EMPTY targetSkills, not a copy of existing ones.
 * This ensures weak skills get priority attention. If we copied all existing
 * targetSkills, weak skills would just be mixed in with everything else and
 * the problem generator wouldn't differentiate.
 *
 * @param baseConstraints - Base constraints with all practicing skills
 * @param weakSkillIds - Skill IDs identified as weak by BKT
 */
function addWeakSkillsToTargets(
  baseConstraints: ReturnType<typeof getPhaseSkillConstraints>,
  weakSkillIds: string[]
): ReturnType<typeof getPhaseSkillConstraints> {
  // Start with EMPTY targetSkills - we ONLY want to target weak skills
  // This makes the problem generator specifically prefer weak skill problems
  const targetSkills: Record<string, Record<string, boolean>> = {}

  // Add ONLY weak skills as targets
  for (const skillId of weakSkillIds) {
    const [category, skillKey] = skillId.split('.')
    if (category && skillKey) {
      if (!targetSkills[category]) {
        targetSkills[category] = {}
      }
      targetSkills[category][skillKey] = true
    }
  }

  return {
    allowedSkills: baseConstraints.allowedSkills,
    targetSkills,
    forbiddenSkills: baseConstraints.forbiddenSkills,
  } as ReturnType<typeof getPhaseSkillConstraints>
}

/**
 * Shuffle slots while keeping some focus problems clustered
 * This prevents too much context switching while still providing variety
 */
function intelligentShuffle(slots: ProblemSlot[]): ProblemSlot[] {
  // Group slots by purpose
  const focus = slots.filter((s) => s.purpose === 'focus')
  const reinforce = slots.filter((s) => s.purpose === 'reinforce')
  const review = slots.filter((s) => s.purpose === 'review')
  const challenge = slots.filter((s) => s.purpose === 'challenge')

  // Shuffle within each group
  const shuffledFocus = shuffleArray(focus)
  const shuffledReinforce = shuffleArray(reinforce)
  const shuffledReview = shuffleArray(review)
  const shuffledChallenge = shuffleArray(challenge)

  // Interleave: start with focus, mix in others throughout
  const result: ProblemSlot[] = []

  // Strategy: 3 focus, then 1 other, repeat
  let focusIdx = 0
  let reinforceIdx = 0
  let reviewIdx = 0
  let challengeIdx = 0

  while (
    focusIdx < shuffledFocus.length ||
    reinforceIdx < shuffledReinforce.length ||
    reviewIdx < shuffledReview.length ||
    challengeIdx < shuffledChallenge.length
  ) {
    // Add up to 3 focus problems
    for (let i = 0; i < 3 && focusIdx < shuffledFocus.length; i++) {
      result.push(shuffledFocus[focusIdx++])
    }

    // Add one from each other category
    if (reinforceIdx < shuffledReinforce.length) {
      result.push(shuffledReinforce[reinforceIdx++])
    }
    if (reviewIdx < shuffledReview.length) {
      result.push(shuffledReview[reviewIdx++])
    }
    if (challengeIdx < shuffledChallenge.length) {
      result.push(shuffledChallenge[challengeIdx++])
    }
  }

  // Re-index
  return result.map((slot, i) => ({ ...slot, index: i }))
}

function shuffleArray<T>(array: T[]): T[] {
  const result = [...array]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
