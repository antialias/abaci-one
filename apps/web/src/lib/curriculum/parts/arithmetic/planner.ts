/**
 * Arithmetic's planner (practice-kinds A28.7, K6a-2): what `generateSessionPlan`
 * knew of arithmetic, behind the planner registry.
 *
 * - `loadContext`: the kid's curriculum, skills, pace, recent history, the
 *   term-count scaling, the teacher's vetoes and the `linear_readiness.enabled`
 *   flag; BKT, the cost calculator, comfort by mode, the linear-readiness
 *   explanation and the ramp; the constraints of each presentation. Under
 *   `/offers` (no request) only what the standing needs, read unconditionally.
 * - `standing`: `standing.ts` over what was loaded.
 * - `outline` / `plan`: one plan part → one session part, or two for Linear's
 *   half-and-half (A28.7), each built by `plan.ts`.
 *
 * Server by convention (§8 A31 (2)); only the planner registry imports it.
 */

import { eq } from 'drizzle-orm'
import { getSkillCategory, type SkillCategoryKey } from '@/constants/skillCategories'
import { db } from '@/db'
import { appSettings, playerSkillMastery } from '@/db/schema'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import { DEFAULT_PLAN_CONFIG } from '@/db/schema/session-plan-helpers'
import { isActive, isVisualReady, type PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { SessionPart, SessionPartType } from '@/db/schema/session-plans'
import { getFlag } from '@/lib/feature-flags'
import {
  buildStudentSkillHistoryFromRecords,
  calculateMaxSkillCost,
  createSkillCostCalculator,
  type SkillCostCalculator,
} from '@/utils/skillComplexity'
import { abacusRodsOf } from '../../abacus-rods'
import { computeBktFromHistory, type SkillBktResult } from '../../bkt'
import { computeComfortLevel, computeComfortLevelByMode } from '../../comfort-level'
import { BKT_INTEGRATION_CONFIG, DEFAULT_PROBLEM_GENERATION_MODE } from '../../config'
import { type CurriculumPhase, getPhase, getPhaseDisplayInfo } from '../../definitions'
import { resolveLinearEntryPolicy } from '../../linear-entry-policy'
import {
  deriveLinearGateState,
  linearPartUsesAbacus,
  resolveLinearGateThresholds,
} from '../../linear-gate'
import { explainLinearReadiness } from '../../linear-readiness'
import { NoSkillsEnabledError } from '../../plan/errors'
import { settingsOf } from '../../plan/practice-plan'
import type { FocusLean, FocusSlotCounts } from '../../plan/trace'
import { loadPreferences, planOfPreferences } from '../../plan/preferences'
import {
  getAllSkillMastery,
  getLinearReadinessVetoes,
  getPaceAssessment,
  getPlayerCurriculum,
} from '../../progress-manager'
import { getRecentSessionResults } from '../../session-history'
import { getWeakSkillIds } from '../../session-mode'
import type {
  LoadRequest,
  PartOutline,
  PartPlanner,
  PlannedPart,
  PlanRequest,
  PlanSpec,
} from '../planner-registry'
import { presentationLabelOf } from '../presentations'
import {
  parseTermCountScaling,
  type TermCountExplanation,
  type TermCountScalingConfig,
} from './config/term-count-scaling'
import { arithmeticFacts, practisingSkillIdsOf, widestAnswerDigitsOf } from './facts'
import {
  buildConstraintsFromPracticingSkills,
  buildSessionPartAsync,
  findSkillsNeedingReview,
  identifyWeakSkills,
} from './plan'
import { flashHistoryOf, flashLevelSessionsOf } from './presentations/flash-anzan/history'
import {
  buildFlashPart,
  FLASH_FLAG,
  type FlashContext,
  flashContextOf,
  flashLevelInfo,
  flashOutline,
  flashSecondsPerItemOf,
  flashStanding,
} from './presentations/flash-anzan/planner'
import { FLASH_ANZAN } from './presentations/flash-anzan/presentation'
import { listeningLevelSessionsOf } from './presentations/listening/history'
import {
  buildListeningPart,
  LISTENING_FLAG,
  type ListeningContext,
  listeningContextOf,
  listeningLevelInfo,
  listeningOutline,
  listeningSecondsPerItemOf,
  listeningStanding,
} from './presentations/listening/planner'
import { LISTENING } from './presentations/listening/presentation'
import { loadPacedHistoryRows } from './presentations/paced/history-query'
import {
  DEFAULT_SIZE_CONFIG,
  isSizePresentation,
  parseSizeConfig,
  SIZE_FLAG,
  type SizeHistoryTry,
} from './size/entry'
import { SIZE_STEPS } from './size/levels'
import {
  partSizeOf,
  partSizeRequestOf,
  type SizeContext,
  sizeContextOf,
  sizePlanOf,
} from './size/planner'
import {
  type ArithmeticStandingInput,
  arithmeticStanding,
  arithmeticStandingInputOf,
  NO_SKILLS_STANDING,
} from './standing'

type Constraints = ReturnType<typeof buildConstraintsFromPracticingSkills>
type ComfortResult = ReturnType<typeof computeComfortLevel>

/** What a session's parts are built from (the session load only). */
interface ArithmeticSessionContext {
  avgTimeSeconds: number
  activeSkills: PlayerSkillMastery[]
  abacusConstraints: Constraints
  visualConstraints: Constraints
  linearConstraints: Constraints | null
  needsReview: PlayerSkillMastery[]
  currentPhase: CurriculumPhase | undefined
  costCalculator: SkillCostCalculator
  studentMaxSkillCost: number
  weakSkills: string[]
  rawComfortResult: ComfortResult
  comfortByMode: ReturnType<typeof computeComfortLevelByMode> | undefined
  termCountScalingConfig: TermCountScalingConfig
  /** The ramp: the working abacus until every linear category passed its gate */
  linearUsesAbacus: boolean
  loadDataMs: number
  bktMs: number
}

export interface ArithmeticContext {
  standing: ArithmeticStandingInput
  /**
   * The session's load found no skill turned on: every presentation sits out
   * `no-skills` and the blocker is `NoSkillsEnabledError` (§8 A31). Never set
   * under `/offers`, whose standings are today's gates.
   */
  noSkills: boolean
  /** null under `/offers`, which reads the standing alone, and with no skills */
  session: ArithmeticSessionContext | null
  /** Its fact for other kinds (`KidFacts`), from the history it loaded; absent with no skills */
  widestAnswerDigits?: number
  /** Its fact for other kinds (`KidFacts`, K9), from the skills it loaded; absent with no skills */
  practisingSkillIds?: string[]
  /**
   * Its fact for other kinds (`KidFacts`, number size N5), read once per load:
   * the kid's "my abacus" columns, else the account's setting, else 4
   */
  abacusRods?: number
  /** Whether `abacusRods` is saved for this kid (`KidFacts.abacusRodsSaved`) */
  abacusRodsSaved?: boolean
  /**
   * Its fact for other kinds (`KidFacts`, counting by CB6.1): the session
   * load's are the weak skills the session targets; the standing load's are
   * `identifyWeakSkills` over its BKT results; absent with none
   */
  weakSkillIds?: string[]
  /** Flash's (K8); null when its flag is off or no skill is turned on */
  flash: FlashContext | null
  /** Listening's (K10); null when its flag is off or no skill is turned on */
  listening: ListeningContext | null
  /** Number size's (N2); null when its flag is off or no skill is turned on */
  size: SizeContext | null
  /**
   * Its fact for other kinds (`KidFacts.learnedSkillIds`, multiply-divide
   * §4): the explanation's learned skills (mastery and volume, not Linear's
   * membership test), computed whatever the flags; absent with no skills
   */
  learnedSkillIds?: ReadonlySet<string>
}

/**
 * The paced presentations' contexts, each when its flag is on: Flash's (K8)
 * and Listening's (K10), and the explanation's skills before vetoes
 * (`learnedSkillIds`: the skills the kid has learned, whatever the flags). All stand on the linear-readiness explanation,
 * read whatever `linear_readiness.enabled` says (`explanation` when the
 * caller already computed one, else computed here over the same inputs
 * `/offers` reads), and on the one history query (each reads its own
 * sessions out of it; Listening reads Flash's too). Number size (N2) reads
 * the same explanation and rows when its flag is on (`size`).
 */
async function loadPaced(
  playerId: string,
  params: {
    flashOn: boolean
    listeningOn: boolean
    skillMastery: PlayerSkillMastery[]
    problemHistory: Awaited<ReturnType<typeof getRecentSessionResults>> | null
    bktResults: Map<string, SkillBktResult> | undefined
    vetoes: ReadonlySet<string>
    policyConfig: unknown
    explanation: ReturnType<typeof explainLinearReadiness> | null
    /** Number size's inputs when its flag is on; its history is null when the load read none */
    size?: {
      config: unknown
      rods: number
      /** Whether the rods are saved for this kid */
      rodsSaved: boolean
      history: readonly SizeHistoryTry[] | null
      /** The plan's Abacus part's settings, when the plan has one */
      abacusSettings: unknown
    }
  }
): Promise<{
  flash: FlashContext | null
  listening: ListeningContext | null
  size: SizeContext | null
  learnedSkillIds: ReadonlySet<string>
}> {
  // The paced history is read only for the three that read it
  const pacedOn = params.flashOn || params.listeningOn || Boolean(params.size)
  const [rows, problemHistory] = await Promise.all([
    pacedOn ? loadPacedHistoryRows(playerId) : Promise.resolve([]),
    params.explanation || params.problemHistory
      ? Promise.resolve(params.problemHistory ?? [])
      : getRecentSessionResults(playerId, BKT_INTEGRATION_CONFIG.sessionHistoryDepth),
  ])
  const explanation =
    params.explanation ??
    explainLinearReadiness({
      skillMastery: params.skillMastery,
      problemHistory,
      bktResults:
        params.bktResults ??
        (problemHistory.length > 0
          ? new Map(computeBktFromHistory(problemHistory).skills.map((s) => [s.skillId, s]))
          : undefined),
      vetoedCategories: params.vetoes,
      policy: resolveLinearEntryPolicy(params.policyConfig),
    })
  const flashHistory = flashLevelSessionsOf(rows)
  return {
    learnedSkillIds: explanation.learnedSkillIds,
    size: params.size
      ? sizeContextOf({
          config: parseSizeConfig(params.size.config),
          rods: params.size.rods,
          rodsSaved: params.size.rodsSaved,
          rows,
          explanation,
          skillMastery: params.skillMastery,
          // The linear-readiness flag's explanation is passed in only when it is on
          linearReadySkillIds: params.explanation?.readySkillIds ?? null,
          history: params.size.history,
          abacusSettings: params.size.abacusSettings,
        })
      : null,
    flash: params.flashOn
      ? flashContextOf(flashHistoryOf(rows), explanation, params.skillMastery)
      : null,
    listening: params.listeningOn
      ? listeningContextOf(
          listeningLevelSessionsOf(rows),
          flashHistory,
          explanation,
          params.skillMastery
        )
      : null,
  }
}

/** The settings of a plan's Abacus part (number size: the head's cap reads its nudge) */
function abacusSettingsOf(plan: PracticePlan): unknown {
  const part = plan.parts.find((p) => p.kind === 'arithmetic' && p.presentation === 'abacus')
  return part ? settingsOf(part) : undefined
}

/**
 * `/offers`' read (A28.5): the skills, the recent history, the vetoes and the
 * flag, unconditionally, so the standing does not depend on a generation
 * mode; never throws for want of skills.
 */
async function loadStandingContext(playerId: string): Promise<ArithmeticContext> {
  const [
    skillMastery,
    problemHistory,
    vetoes,
    linearFlag,
    flashFlag,
    listeningFlag,
    rodsRead,
    sizeFlag,
  ] = await Promise.all([
    getAllSkillMastery(playerId),
    getRecentSessionResults(playerId, BKT_INTEGRATION_CONFIG.sessionHistoryDepth),
    getLinearReadinessVetoes(playerId),
    getFlag('linear_readiness.enabled'),
    getFlag(FLASH_FLAG),
    getFlag(LISTENING_FLAG),
    abacusRodsOf(playerId),
    getFlag(SIZE_FLAG),
  ])
  const { count: abacusRods, saved: abacusRodsSaved } = rodsRead
  const linearReadinessEnabled = linearFlag?.enabled ?? false
  const bktResults =
    problemHistory.length > 0
      ? new Map(computeBktFromHistory(problemHistory).skills.map((s) => [s.skillId, s]))
      : undefined
  const explanation = linearReadinessEnabled
    ? explainLinearReadiness({
        skillMastery,
        problemHistory,
        bktResults,
        vetoedCategories: vetoes,
        policy: resolveLinearEntryPolicy(linearFlag?.config),
      })
    : null
  const { flash, listening, size, learnedSkillIds } = await loadPaced(playerId, {
    flashOn: flashFlag?.enabled ?? false,
    listeningOn: listeningFlag?.enabled ?? false,
    skillMastery,
    problemHistory,
    bktResults,
    vetoes,
    policyConfig: linearFlag?.config,
    explanation,
    ...(sizeFlag?.enabled
      ? {
          size: {
            config: sizeFlag.config,
            rods: abacusRods,
            rodsSaved: abacusRodsSaved,
            history: problemHistory,
            abacusSettings: abacusSettingsOf(
              planOfPreferences(await loadPreferences(playerId)).plan
            ),
          },
        }
      : {}),
  })
  return {
    standing: arithmeticStandingInputOf({
      hasVisualSkills: skillMastery.some((s) => isVisualReady(s.practiceLevel)),
      linearReadinessEnabled,
      explanation,
      vetoedCategories: vetoes,
    }),
    noSkills: false,
    session: null,
    widestAnswerDigits: widestAnswerDigitsOf(problemHistory),
    practisingSkillIds: practisingSkillIdsOf(skillMastery),
    abacusRods,
    abacusRodsSaved,
    weakSkillIds: identifyWeakSkills(bktResults),
    flash,
    listening,
    size,
    learnedSkillIds,
  }
}

/**
 * The session's load (`generateSessionPlan`'s, before K6a-2). With no skill
 * turned on it stops where that load threw `NoSkillsEnabledError`, and the
 * context records it (`noSkills`) for the standing and the blocker.
 */
async function loadSessionContext(
  playerId: string,
  request: LoadRequest
): Promise<ArithmeticContext> {
  const { config, problemGenerationMode, sessionMode, comfortAdjustment, onProgress } = request

  // 1. Load student state and app config (in parallel for performance)
  const loadDataStart = performance.now()
  const [
    curriculum,
    skillMastery,
    paceAssessment,
    problemHistory,
    dbSettings,
    linearVetoes,
    linearReadinessFlag,
    flashFlag,
    listeningFlag,
    rodsRead,
    sizeFlag,
  ] = await Promise.all([
    getPlayerCurriculum(playerId),
    getAllSkillMastery(playerId),
    getPaceAssessment(playerId),
    // Only load problem history for BKT in adaptive modes
    problemGenerationMode === 'adaptive' || problemGenerationMode === 'adaptive-bkt'
      ? getRecentSessionResults(playerId, BKT_INTEGRATION_CONFIG.sessionHistoryDepth)
      : Promise.resolve([]),
    // Load term count scaling config from DB
    db.select().from(appSettings).where(eq(appSettings.id, 'default')).limit(1),
    // L3: teacher vetoes + feature gate for derived linear-readiness
    getLinearReadinessVetoes(playerId),
    getFlag('linear_readiness.enabled'),
    getFlag(FLASH_FLAG),
    getFlag(LISTENING_FLAG),
    abacusRodsOf(playerId),
    getFlag(SIZE_FLAG),
  ])
  const { count: abacusRods, saved: abacusRodsSaved } = rodsRead

  const loadDataMs = performance.now() - loadDataStart

  // Parse DB term count scaling config (falls back to defaults if null/invalid)
  const termCountScalingConfig = parseTermCountScaling(dbSettings[0]?.termCountScaling ?? null)

  // The L3 flag carries the ramp-gate thresholds in its JSON `config` (tunable live via
  // /admin/feature-flags, no redeploy). One flag read yields both the on/off gate and
  // the thresholds; a null/missing config falls back to DEFAULT_LINEAR_GATE_THRESHOLDS.
  const linearReadinessEnabled = linearReadinessFlag?.enabled ?? false
  const linearGateThresholds = resolveLinearGateThresholds(linearReadinessFlag?.config)
  const linearEntryPolicy = resolveLinearEntryPolicy(linearReadinessFlag?.config)

  // Compute BKT if in adaptive modes and we have problem history
  const bktStart = performance.now()
  let bktResults: Map<string, SkillBktResult> | undefined
  let byModeBkt: ReturnType<typeof computeBktFromHistory>['byMode']
  const usesBktTargeting =
    problemGenerationMode === 'adaptive' || problemGenerationMode === 'adaptive-bkt'
  if (usesBktTargeting && problemHistory.length > 0) {
    const bktResult = computeBktFromHistory(problemHistory)
    bktResults = new Map(bktResult.skills.map((s) => [s.skillId, s]))
    byModeBkt = bktResult.byMode

    // Debug: Log BKT usage
    if (process.env.DEBUG_SESSION_PLANNER === 'true') {
      console.log(
        `[SessionPlanner] Mode: ${problemGenerationMode}, BKT skills: ${bktResult.skills.length}`
      )
      for (const skill of bktResult.skills.slice(0, 3)) {
        console.log(
          `  ${skill.skillId}: pKnown=${(skill.pKnown * 100).toFixed(0)}%, ` +
            `confidence=${skill.confidence.toFixed(2)}, opportunities=${skill.opportunities}`
        )
      }
    }
  } else if (process.env.DEBUG_SESSION_PLANNER === 'true') {
    console.log(
      `[SessionPlanner] Mode: ${problemGenerationMode}, no BKT (usesBktTargeting=${usesBktTargeting}, history=${problemHistory.length})`
    )
  }

  const bktMs = performance.now() - bktStart

  const practicingCount = skillMastery.filter((s) => isActive(s.practiceLevel)).length
  onProgress?.({
    type: 'plan_analyzing_skills',
    message: `Analyzing ${practicingCount} skill${practicingCount !== 1 ? 's' : ''}...`,
    skillCount: practicingCount,
  })

  // Build student-aware cost calculator for complexity budgeting
  const studentHistory = buildStudentSkillHistoryFromRecords(skillMastery)
  const costCalculator = createSkillCostCalculator(studentHistory, {
    bktResults,
    mode: problemGenerationMode,
  })

  // Debug: Show multipliers for all modes (not just when BKT data exists)
  if (process.env.DEBUG_SESSION_PLANNER === 'true') {
    console.log(`[SessionPlanner] Multiplier comparison (mode=${problemGenerationMode}):`)
    const practicingIds = skillMastery
      .filter((s) => isActive(s.practiceLevel))
      .map((s) => s.skillId)
    for (const skillId of practicingIds.slice(0, 5)) {
      const multiplier = costCalculator.getMultiplier(skillId)
      const isPracticing = costCalculator.getIsPracticing(skillId)
      const bkt = costCalculator.getBktResult(skillId)
      console.log(
        `  ${skillId}: mult=${multiplier.toFixed(2)} inRotation=${isPracticing} ` +
          `bkt_pKnown=${bkt?.pKnown.toFixed(2) ?? 'N/A'} bkt_conf=${bkt?.confidence.toFixed(2) ?? 'N/A'}`
      )
    }
  }

  // Calculate max skill cost for dynamic visualization budget
  // This ensures the student's most expensive skill can appear in visualization
  const practicingSkillIds = skillMastery
    .filter((s) => isActive(s.practiceLevel))
    .map((s) => s.skillId)
  const studentMaxSkillCost = calculateMaxSkillCost(costCalculator, practicingSkillIds)

  // Compute comfort level for dynamic term count scaling
  const rawComfortResult: ComfortResult = sessionMode
    ? computeComfortLevel(bktResults, practicingSkillIds, sessionMode)
    : {
        comfortLevel: 0.3,
        factors: {
          avgMastery: null,
          sessionMode: 'maintenance',
          modeMultiplier: 1.0,
          skillCountBonus: 0,
        } as TermCountExplanation['factors'],
      }

  // Compute per-mode comfort levels
  const comfortByMode = sessionMode
    ? computeComfortLevelByMode(byModeBkt, practicingSkillIds, sessionMode)
    : undefined

  // Apply comfort adjustment from problem length preference
  const rawComfortLevel = rawComfortResult.comfortLevel
  const adjustedComfortLevel = Math.max(0, Math.min(1, rawComfortLevel + comfortAdjustment))
  const comfortResult = {
    ...rawComfortResult,
    comfortLevel: adjustedComfortLevel,
  }

  if (process.env.DEBUG_SESSION_PLANNER === 'true') {
    console.log(
      `[SessionPlanner] Comfort level: ${(comfortResult.comfortLevel * 100).toFixed(0)}% ` +
        `(raw=${(rawComfortLevel * 100).toFixed(0)}%, adj=${comfortAdjustment}, ` +
        `avgMastery=${comfortResult.factors.avgMastery?.toFixed(2) ?? 'N/A'}, ` +
        `mode=${comfortResult.factors.sessionMode}, mult=${comfortResult.factors.modeMultiplier}, ` +
        `bonus=${comfortResult.factors.skillCountBonus.toFixed(3)})`
    )
  }

  // Get current phase
  const currentPhaseId = curriculum?.currentPhaseId || 'L1.add.+1.direct'
  const currentPhase = getPhase(currentPhaseId)

  // 2. Personalized timing — the robust, outlier-aware pace estimate (#157).
  // `getPaceAssessment` is the single producer: it excludes Tier-1 (provably
  // broken) samples, winsorizes Tier-2, and clamps to [MIN, MAX]_SECONDS_PER_PROBLEM,
  // so no further clamp is needed here. Falls back to the configured default when
  // there aren't enough clean samples yet.
  const avgTimeSeconds = paceAssessment.isDefault
    ? config.defaultSecondsPerProblem
    : paceAssessment.avgSecondsPerProblem

  // 3. Build skill constraints from the student's ACTUAL practicing skills
  //    Three constraint sets: abacus (all active skills), visualization (visual-ready
  //    skills), and linear (skills DERIVED as "aged out" onto number sentences — L3).
  const activeSkills = skillMastery.filter((s) => isActive(s.practiceLevel))
  const visualReadySkills = skillMastery.filter((s) => isVisualReady(s.practiceLevel))

  // Cannot generate a session without any skills enabled: every part sits
  // out, and the blocker says why
  if (activeSkills.length === 0) {
    return {
      standing: arithmeticStandingInputOf({
        hasVisualSkills: visualReadySkills.length > 0,
        linearReadinessEnabled,
        explanation: null,
        vetoedCategories: linearVetoes,
      }),
      noSkills: true,
      session: null,
      abacusRods,
      abacusRodsSaved,
      flash: null,
      listening: null,
      size: null,
    }
  }

  // L3: linear-readiness is DERIVED (not the manual visual gate) and gated by a flag.
  // Computed AFTER the empty-skills guard above. When the flag is off, this is empty
  // and linear falls back to the visual coupling in the part gate below.
  const linearExplanation = linearReadinessEnabled
    ? explainLinearReadiness({
        skillMastery,
        problemHistory,
        bktResults,
        vetoedCategories: linearVetoes,
        policy: linearEntryPolicy,
      })
    : null
  const linearReadyIds = linearExplanation?.readySkillIds ?? new Set<string>()
  const linearReadySkills = skillMastery.filter((s) => linearReadyIds.has(s.skillId))

  // Ramp gate (linear-with-abacus): linear-ready categories keep the working abacus
  // until their first-attempt linear accuracy passes the tunable gate. Single
  // homogeneous linear part → the abacus stays on until EVERY linear category has
  // passed, then the linear part becomes pure mental math.
  const linearReadyCategories = new Set<SkillCategoryKey>()
  for (const s of linearReadySkills) {
    const category = getSkillCategory(s.skillId)
    if (category) linearReadyCategories.add(category)
  }
  const linearGateByCategory = deriveLinearGateState({
    problemHistory,
    categories: linearReadyCategories,
    thresholds: linearGateThresholds,
  })
  const linearUsesAbacus = linearPartUsesAbacus(linearGateByCategory)

  const abacusConstraints = buildConstraintsFromPracticingSkills(activeSkills)
  const visualConstraints =
    visualReadySkills.length > 0
      ? buildConstraintsFromPracticingSkills(visualReadySkills)
      : abacusConstraints // Fallback: if no visual skills, use abacus constraints
  // No fallback for linear: an empty linear pool must gate the linear part OUT (see
  // `standing.ts`), never borrow the abacus set into the hardest format.
  const linearConstraints =
    linearReadySkills.length > 0 ? buildConstraintsFromPracticingSkills(linearReadySkills) : null

  // Find skills needing spaced repetition review
  const needsReview = findSkillsNeedingReview(skillMastery, config.reviewIntervalDays)

  // Identify weak skills for targeting
  // When sessionMode is provided, use its pre-computed weak skills (single source of truth)
  // This ensures the session targets exactly what was shown in the UI (no "rug-pulling")
  let weakSkills: string[]
  if (sessionMode) {
    // Use pre-computed weak skills from sessionMode
    weakSkills = getWeakSkillIds(sessionMode)
    if (process.env.DEBUG_SESSION_PLANNER === 'true') {
      console.log(
        `[SessionPlanner] Using weak skills from sessionMode (${sessionMode.type}): ${weakSkills.length}`
      )
    }
  } else {
    // Fallback: compute locally (for backwards compatibility)
    weakSkills = usesBktTargeting ? identifyWeakSkills(bktResults) : []
  }

  if (process.env.DEBUG_SESSION_PLANNER === 'true' && weakSkills.length > 0) {
    console.log(`[SessionPlanner] Targeting ${weakSkills.length} weak skills:`)
    for (const skillId of weakSkills) {
      const bkt = bktResults?.get(skillId)
      console.log(`  ${skillId}: pKnown=${(bkt?.pKnown ?? 0 * 100).toFixed(0)}%`)
    }
  }

  // The standing (`standing.ts`): visualization on visual-ready skills, linear
  // on DERIVED linear-readiness, or the visual coupling when the flag is off
  const standing = arithmeticStandingInputOf({
    hasVisualSkills: visualReadySkills.length > 0,
    linearReadinessEnabled,
    explanation: linearExplanation,
    vetoedCategories: linearVetoes,
  })

  // Flash (K8) and Listening (K10) read the same explanation, computed for
  // them when the flag above is off; the history it is computed over is the
  // one loaded here when the mode loaded one
  const { flash, listening, size, learnedSkillIds } = await loadPaced(playerId, {
    flashOn: flashFlag?.enabled ?? false,
    listeningOn: listeningFlag?.enabled ?? false,
    skillMastery,
    problemHistory: usesBktTargeting ? problemHistory : null,
    bktResults,
    vetoes: linearVetoes,
    policyConfig: linearReadinessFlag?.config,
    explanation: linearExplanation,
    // Number size (N3): the classic modes read no history, so no entry is ready
    ...(sizeFlag?.enabled
      ? {
          size: {
            config: sizeFlag.config,
            rods: abacusRods,
            rodsSaved: abacusRodsSaved,
            history: usesBktTargeting ? problemHistory : null,
            abacusSettings: request.plan ? abacusSettingsOf(request.plan) : undefined,
          },
        }
      : {}),
  })

  return {
    flash,
    listening,
    size,
    learnedSkillIds,
    standing,
    noSkills: false,
    widestAnswerDigits: widestAnswerDigitsOf(problemHistory),
    practisingSkillIds: practisingSkillIdsOf(skillMastery),
    abacusRods,
    abacusRodsSaved,
    // The weak skills this session targets, so a kind aims where it does
    weakSkillIds: weakSkills,
    session: {
      avgTimeSeconds,
      activeSkills,
      abacusConstraints,
      visualConstraints,
      linearConstraints,
      needsReview,
      currentPhase,
      costCalculator,
      studentMaxSkillCost,
      weakSkills,
      rawComfortResult,
      comfortByMode,
      termCountScalingConfig,
      linearUsesAbacus,
      loadDataMs,
      bktMs,
    },
  }
}

/** One session part to build: its presentation, its fraction of the length, its abacus and game. */
interface PartStructure {
  partType: SessionPartType
  normalizedWeight: number
  /** Linear's abacus by its setting; undefined = the builder's own (non-linear parts) */
  useAbacus: boolean | undefined
  gameAfter: boolean
  adjustedModeComfortLevel: number
  modeComfortFactors: TermCountExplanation['factors']
  rawModeComfortLevel: number
}

function sessionOf(ctx: ArithmeticContext): ArithmeticSessionContext {
  if (!ctx.session)
    throw new Error("arithmetic's planner: a session needs the session's load, with skills")
  return ctx.session
}

/**
 * The session parts of one plan part: one each, except linear's
 * half-and-half (A28.7), two of half the minutes (the first with the abacus
 * and no game after it, the second without).
 */
function structuresOf(spec: PlanSpec, ctx: ArithmeticContext, request: PlanRequest) {
  const session = sessionOf(ctx)
  const planPart = spec.part
  const partType = planPart.presentation as SessionPartType
  const modeComfort = session.comfortByMode?.[partType] ?? session.rawComfortResult
  const rawModeComfortLevel = modeComfort.comfortLevel
  const adjustedModeComfortLevel = Math.max(
    0,
    Math.min(1, rawModeComfortLevel + request.comfortAdjustment)
  )
  const shared = {
    partType,
    adjustedModeComfortLevel,
    modeComfortFactors: modeComfort.factors,
    rawModeComfortLevel,
  }
  if (partType !== 'linear') {
    return [
      {
        ...shared,
        normalizedWeight: spec.fraction,
        useAbacus: undefined,
        gameAfter: planPart.gameAfter,
      },
    ] satisfies PartStructure[]
  }
  const choice = settingsOf<{ abacus?: string }>(planPart)?.abacus ?? 'automatic'
  if (choice === 'half') {
    // Halving a fraction is exact, so each half is `minutes / 2` to the bit
    const half = spec.fraction / 2
    return [
      { ...shared, normalizedWeight: half, useAbacus: true, gameAfter: false },
      { ...shared, normalizedWeight: half, useAbacus: false, gameAfter: planPart.gameAfter },
    ] satisfies PartStructure[]
  }
  return [
    {
      ...shared,
      normalizedWeight: spec.fraction,
      // Automatic is the ramp: the working abacus until every linear category passed its gate
      useAbacus: choice === 'with' ? true : choice === 'without' ? false : session.linearUsesAbacus,
      gameAfter: planPart.gameAfter,
    },
  ] satisfies PartStructure[]
}

/**
 * The skills a session part may use: abacus → abacus constraints;
 * visualization → visual constraints; linear → derived linear constraints.
 * `linearConstraints` is non-null whenever a linear part survives the flag-on
 * gate; the `?? visualConstraints` fallback preserves today's behavior when
 * the linear-readiness flag is off.
 */
function constraintsOf(session: ArithmeticSessionContext, partType: SessionPartType): Constraints {
  return partType === 'abacus'
    ? session.abacusConstraints
    : partType === 'visualization'
      ? session.visualConstraints
      : (session.linearConstraints ?? session.visualConstraints)
}

/** The presentations whose slots have purposes to aim (A57); Flash and Listening have none */
const LEANING_PRESENTATIONS: ReadonlySet<string> = new Set(['abacus', 'visualization', 'linear'])

/**
 * Whether a plan part leans on a requested move (A57): an Abacus, Visualize
 * or Linear part whose allowed skills include it. The planner's
 * weak-skill path then aims the part's focus and reinforce slots at the move
 * alone (`addWeakSkillsToTargets`); review and challenge stay as they are.
 */
function leansOn(spec: PlanSpec, ctx: ArithmeticContext, skillId: string): FocusLean {
  const presentation = spec.part.presentation
  if (!LEANING_PRESENTATIONS.has(presentation)) return { leans: false, reason: 'kind-cannot-lean' }
  if (!ctx.session) return { leans: false, reason: 'not-open' }
  const [category, key] = skillId.split('.')
  const allowed = constraintsOf(ctx.session, presentation as SessionPartType).allowedSkills as
    | Record<string, Record<string, boolean> | undefined>
    | undefined
  return allowed?.[category]?.[key] === true
    ? { leans: true }
    : { leans: false, reason: 'not-open' }
}

/** What the parts built did with a requested move (A57): the slots aimed at it alone, those whose problem needs it */
function focusCounts(built: readonly PlannedPart<SessionPart>[], skillId: string): FocusSlotCounts {
  const counts: FocusSlotCounts = { targetedSlots: 0, slotsUsingMove: 0, slots: 0 }
  for (const part of built) {
    for (const slot of part.slots) {
      const targets = Object.entries(slot.constraints.targetSkills ?? {}).flatMap(
        ([category, keys]) =>
          Object.entries(keys ?? {})
            .filter(([, on]) => on === true)
            .map(([key]) => `${category}.${key}`)
      )
      if (targets.length === 1 && targets[0] === skillId) counts.targetedSlots++
      if (!slot.problem) continue
      counts.slots++
      if (slot.problem.skillsRequired.includes(skillId)) counts.slotsUsingMove++
    }
  }
  return counts
}

export const arithmeticPlanner: PartPlanner<ArithmeticContext, SessionPart> = {
  kind: 'arithmetic',
  presentationFlags: { [FLASH_ANZAN]: FLASH_FLAG, [LISTENING]: LISTENING_FLAG },

  loadContext: (playerId, _now, request) =>
    request ? loadSessionContext(playerId, request) : loadStandingContext(playerId),

  facts: (ctx) => arithmeticFacts(ctx),

  standing: (ctx, presentation) =>
    ctx.noSkills
      ? NO_SKILLS_STANDING
      : presentation === FLASH_ANZAN
        ? flashStanding(ctx.flash)
        : presentation === LISTENING
          ? listeningStanding(ctx.listening)
          : arithmeticStanding(ctx.standing, presentation),

  // Flash's ladder (K8), Listening's (K10), and the size ladder of the other
  // three when its flag is on (number size N3)
  level: (ctx, presentation, settings) =>
    presentation === FLASH_ANZAN
      ? flashLevelInfo(ctx.flash, settings)
      : presentation === LISTENING
        ? listeningLevelInfo(ctx.listening, settings)
        : ctx.size && isSizePresentation(presentation)
          ? sizePlanOf(ctx.size, presentation, settings).info
          : null,

  secondsPerItem: (ctx, presentation, settings) =>
    presentation === FLASH_ANZAN
      ? flashSecondsPerItemOf(ctx.flash, settings)
      : presentation === LISTENING
        ? listeningSecondsPerItemOf(ctx.listening, settings)
        : null,

  blocker: (ctx) => (ctx.noSkills ? new NoSkillsEnabledError() : null),

  remedy: 'Enable abacus practice, or advance skills to visual/linear readiness.',

  outline(spec, ctx, request): PartOutline[] {
    if (spec.part.presentation === FLASH_ANZAN) {
      return flashOutline(spec, ctx.flash, request.overrideProblemsPerPart)
    }
    if (spec.part.presentation === LISTENING) {
      return listeningOutline(spec, request.overrideProblemsPerPart)
    }
    const { avgTimeSeconds } = sessionOf(ctx)
    return structuresOf(spec, ctx, request).map(({ partType, normalizedWeight }) => {
      const partDurationMinutes = request.durationMinutes * normalizedWeight
      const partProblemCount =
        request.overrideProblemsPerPart ??
        Math.max(2, Math.floor((partDurationMinutes * 60) / avgTimeSeconds))
      return { type: partType, problemCount: partProblemCount }
    })
  },

  async plan(spec, ctx, request): Promise<PlannedPart<SessionPart>[]> {
    const session = sessionOf(ctx)
    const { config, onProgress } = request
    if (spec.part.presentation === FLASH_ANZAN) {
      if (!ctx.flash) throw new Error("arithmetic's planner: Flash needs its context (flag on)")
      const start = performance.now()
      const part = buildFlashPart(spec, ctx.flash, request.overrideProblemsPerPart)
      onProgress?.({
        type: 'plan_part_complete',
        partType: FLASH_ANZAN,
        problemCount: part.slots.length,
        durationMs: performance.now() - start,
      })
      return [part]
    }
    if (spec.part.presentation === LISTENING) {
      if (!ctx.listening) {
        throw new Error("arithmetic's planner: Listening needs its context (flag on)")
      }
      const start = performance.now()
      const part = buildListeningPart(
        spec,
        ctx.listening.readySkills,
        session.costCalculator,
        request.overrideProblemsPerPart
      )
      onProgress?.({
        type: 'plan_part_complete',
        partType: LISTENING,
        problemCount: part.slots.length,
        durationMs: performance.now() - start,
      })
      return [part]
    }
    const parts: PlannedPart<SessionPart>[] = []
    let partNumber = spec.firstPartNumber
    for (const {
      partType,
      normalizedWeight,
      useAbacus,
      gameAfter,
      adjustedModeComfortLevel,
      modeComfortFactors,
      rawModeComfortLevel,
    } of structuresOf(spec, ctx, request)) {
      const partStartTime = performance.now()

      const partConstraints = constraintsOf(session, partType)
      // A grown-up's "Make it the focus" (A57): a part whose skills include
      // the move aims its focus and reinforce slots at it alone; a part
      // without it keeps the session's weak skills
      const askedForMove =
        request.focusMove && leansOn(spec, ctx, request.focusMove).leans
          ? request.focusMove
          : undefined
      const weakSkills = askedForMove ? [askedForMove] : session.weakSkills

      // Number size (N2): the part's width and its stretch slots, when the flag is on
      const sizePlan =
        ctx.size && isSizePresentation(partType)
          ? sizePlanOf(ctx.size, partType, settingsOf(spec.part))
          : null
      const sizeRequest = sizePlan && ctx.size ? partSizeRequestOf(sizePlan) : undefined

      const rawPart = await buildSessionPartAsync(
        partNumber,
        partType,
        request.durationMinutes,
        session.avgTimeSeconds,
        config,
        partConstraints,
        session.needsReview,
        session.currentPhase,
        normalizedWeight,
        session.costCalculator,
        session.studentMaxSkillCost,
        weakSkills,
        request.overrideProblemsPerPart,
        request.shufflePurposes,
        adjustedModeComfortLevel,
        modeComfortFactors,
        request.comfortAdjustment,
        rawModeComfortLevel,
        session.termCountScalingConfig,
        onProgress
          ? (current, total) => {
              onProgress({
                type: 'plan_generating_problem',
                partType,
                partLabel: presentationLabelOf(partType).label,
                current,
                total,
              })
            }
          : undefined,
        sizeRequest,
        askedForMove
      )
      const size = sizePlan ? partSizeOf(sizePlan, sizeRequest, rawPart.slots) : undefined

      // Linear's abacus is its setting's (the ramp for Automatic); non-linear
      // parts keep the useAbacus the builder set. Every part names its
      // presentation and whether a game follows it (A28.2, A28.4).
      const part: PlannedPart<SessionPart> = {
        ...(useAbacus === undefined ? rawPart : { ...rawPart, useAbacus }),
        presentation: partType,
        gameAfter,
        ...(size ? { size } : {}),
      }
      parts.push(part)

      onProgress?.({
        type: 'plan_part_complete',
        partType,
        problemCount: part.slots.length,
        durationMs: performance.now() - partStartTime,
      })

      partNumber = partNumber + 1
    }
    return parts
  },

  leansOn,
  focusCounts,

  sessionFields(ctx) {
    const session = sessionOf(ctx)
    const phaseInfo = session.currentPhase ? getPhaseDisplayInfo(session.currentPhase.id) : null
    return {
      avgTimePerProblemSeconds: session.avgTimeSeconds,
      masteredSkillIds: session.activeSkills.map((s) => s.skillId),
      focusDescription: phaseInfo?.phaseName || 'General practice',
      loadDataMs: session.loadDataMs,
      bktMs: session.bktMs,
    }
  },
}

/** Number size's ladder: its top, for a caller's check of a chosen level */
export { SIZE_STEPS }

/**
 * A session's Abacus, Visualize and Linear parts built again at a number size
 * level (N9.3) by this planner's own load and `plan`, past the standing gate
 * and the flag (the debug route's `sizeLevel`, for e2e and photos). The size
 * context is planted ready: the kid's skills in practice as the solid set, no
 * length rule, no ladder history, the level as a grown-up's nudge on every one
 * of those parts (Linear's beside its abacus choice). Visualize and Linear's
 * cap reads the plan's own Abacus part, as in production: without one they
 * stay at the kid's Abacus level. So the size rules (`sizePlanOf`: the cap,
 * the stretch count and slots, the part's `size`) are the planner's, not a
 * copy. Answers the built parts by part number; other parts are not built.
 */
export async function buildSizedParts(
  playerId: string,
  parts: readonly SessionPart[],
  opts: {
    level: number
    /** The stretch share; the flag's default when absent */
    share?: number
    durationMinutes: number
    problemsPerPart: number
  }
): Promise<Map<number, SessionPart>> {
  const nudge = { level: { level: opts.level, at: new Date().toISOString() } }
  const planParts = parts
    .filter((p) => isSizePresentation(p.presentation ?? p.type))
    .map((p) => ({
      part: {
        kind: 'arithmetic',
        presentation: p.presentation ?? p.type,
        share: 1,
        gameAfter: p.gameAfter ?? true,
        // Linear's settings hold its abacus choice beside the nudge; without
        // one its parser drops the whole value
        settings:
          (p.presentation ?? p.type) === 'linear' ? { abacus: 'automatic', ...nudge } : nudge,
      },
      partNumber: p.partNumber,
      minutes: p.estimatedMinutes,
    }))
  const request: LoadRequest = {
    plan: { parts: planParts.map((p) => p.part) },
    durationMinutes: opts.durationMinutes,
    config: DEFAULT_PLAN_CONFIG,
    problemGenerationMode: DEFAULT_PROBLEM_GENERATION_MODE,
    // The stretch slots at their fixed places (every round(1 / share)-th)
    shufflePurposes: false,
    comfortAdjustment: 0,
    overrideProblemsPerPart: opts.problemsPerPart,
  }
  const loaded = await arithmeticPlanner.loadContext(playerId, new Date(), request)
  const skillMastery = await db
    .select()
    .from(playerSkillMastery)
    .where(eq(playerSkillMastery.playerId, playerId))
  const practising = skillMastery.filter((s) => s.practiceLevel !== 'none').map((s) => s.skillId)
  const ctx = {
    ...loaded,
    size: sizeContextOf({
      config: {
        ...DEFAULT_SIZE_CONFIG,
        stretchShare: opts.share ?? DEFAULT_SIZE_CONFIG.stretchShare,
        minTerms: 0,
      },
      rods: loaded.abacusRods ?? 4,
      rodsSaved: loaded.abacusRodsSaved,
      rows: [],
      explanation: { readyBeforeVetoSkillIds: new Set(practising), frontier: null },
      skillMastery,
      linearReadySkillIds: null,
      history: [],
      // Production's rule: the head's cap reads the plan's own Abacus part, so
      // a plan with none keeps Visualize and Linear behind the kid's Abacus
      abacusSettings: planParts.find((p) => p.part.presentation === 'abacus')?.part.settings,
    }),
  }
  const facts = arithmeticPlanner.facts?.(ctx) ?? {}
  const built = new Map<number, SessionPart>()
  for (const p of planParts) {
    const [part] = await arithmeticPlanner.plan(
      {
        part: p.part,
        firstPartNumber: p.partNumber,
        minutes: p.minutes,
        fraction: 1 / parts.length,
        level: null,
      },
      ctx,
      { ...request, facts }
    )
    built.set(p.partNumber, part)
  }
  return built
}
