/**
 * Curriculum Configuration
 *
 * Centralized tuning parameters for the daily practice system.
 * Adjust these values to tune difficulty, pacing, and progression.
 *
 * This directory contains:
 *
 * - session-timing.ts - Session duration, timing, review intervals
 * - skill-costs.ts - Base skill complexity and rotation multipliers
 * - bkt-integration.ts - Bayesian Knowledge Tracing integration
 * - readiness-thresholds.ts - Skill readiness thresholds
 *
 * Arithmetic's planning tables (per presentation: slot distribution,
 * complexity budgets, term-count scaling) are its own, in
 * `parts/arithmetic/config/` (practice-kinds K6a-2).
 */

// Session Timing
export {
  DEFAULT_SECONDS_PER_PROBLEM,
  MAX_SECONDS_PER_PROBLEM,
  MIN_SECONDS_PER_PROBLEM,
  REVIEW_INTERVAL_DAYS,
  SESSION_TIMEOUT_HOURS,
  type ReviewIntervalDays,
} from './session-timing'

// Skill Costs
export {
  BASE_SKILL_COMPLEXITY,
  DEFAULT_BASE_COMPLEXITY,
  getBaseComplexity,
  ROTATION_MULTIPLIERS,
} from './skill-costs'

// BKT Integration
export {
  // Unified thresholds (preferred)
  BKT_THRESHOLDS,
  classifySkill,
  shouldTargetSkill,
  type BktThresholds,
  type SkillClassification,
  // Legacy exports (use unified thresholds internally)
  BKT_INTEGRATION_CONFIG,
  calculateBktMultiplier,
  DEFAULT_PROBLEM_GENERATION_MODE,
  isBktConfident,
  WEAK_SKILL_THRESHOLDS,
  type BktIntegrationConfig,
  type ProblemGenerationMode,
  type WeakSkillThresholds,
} from './bkt-integration'

// Readiness Thresholds
export { READINESS_THRESHOLDS, type ReadinessThresholds } from './readiness-thresholds'

// Comfort Level (mastery-derived comfort computation)
export {
  computeComfortLevel,
  applyTermCountOverride,
  type ComfortLevelResult,
} from '../comfort-level'
