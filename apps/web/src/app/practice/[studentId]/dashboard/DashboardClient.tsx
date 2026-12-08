'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { SessionObserverModal } from '@/components/classroom/SessionObserverModal'
import { GuestProgressBanner } from '@/components/GuestProgressBanner'
import { PageWithNav } from '@/components/PageWithNav'
import {
  type ActiveSessionState,
  type CurrentPhaseInfo,
  getSkillClassification,
  OfflineSessionModal,
  PracticeErrorBoundary,
  PracticeSubNav,
  ProgressDashboard,
  type SkillClassification,
  type SkillHealthSummary,
  SkillProgressChart,
  StartPracticeModal,
  type StudentWithProgress,
  VirtualizedSessionList,
} from '@/components/practice'
import { ContentBannerSlot, ProjectingBanner } from '@/components/practice/BannerSlots'
import { ManualSkillSelector } from '@/components/practice/ManualSkillSelector'
import { KidReportCard } from '@/components/practice/kid-report/KidReportCard'
import { NumberSentencesPanel } from '@/components/practice/NumberSentencesPanel'
import { getExtendedClassification, type SkillDistribution } from '@/contexts/BktContext'
import { useIncomingTransition } from '@/contexts/PageTransitionContext'
import {
  SessionModeBannerProvider,
  useSessionModeBanner,
} from '@/contexts/SessionModeBannerContext'
import { useTheme } from '@/contexts/ThemeContext'
import type { PlayerCurriculum } from '@/db/schema/player-curriculum'
import {
  isActive,
  type PlayerSkillMastery,
  type PracticeLevel,
} from '@/db/schema/player-skill-mastery'
import type { Player } from '@/db/schema/players'
import { countedTries } from '@/db/schema/session-plan-helpers'
import type { SessionPlan } from '@/db/schema/session-plans'
import { useEnrolledClassrooms, useMyClassroom } from '@/hooks/useClassroom'
import { useRefreshSkillRecency, useSetSkillLevels } from '@/hooks/usePlayerCurriculum'
import { usePlayerPresenceSocket } from '@/hooks/usePlayerPresenceSocket'
import {
  type SessionModeWithComfort,
  useDeferProgression,
  useSessionMode,
} from '@/hooks/useSessionMode'
import { useActiveSessionPlan } from '@/hooks/useSessionPlan'
import {
  type BktComputeOptions,
  type BktModeResult,
  computeBktFromHistory,
  getConfidenceLabel,
  getStalenessWarning,
  type SkillBktResult,
} from '@/lib/curriculum/bkt'
import {
  calculateBktMultiplier,
  isBktConfident,
  ROTATION_MULTIPLIERS,
} from '@/lib/curriculum/config'
import { tryAnswerTextOf, tryNoAnswerLabelOf } from '@/lib/curriculum/parts/browser-registry'
import { registeredPresentations } from '@/lib/curriculum/parts/presentations'
import type { SessionDates } from '@/lib/curriculum/progress-manager'
import type { PaceAssessment, ProblemResultWithContext } from '@/lib/curriculum/server'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import { computeSkillChanges } from '@/lib/curriculum/skill-changes'
import {
  assessSkillReadiness,
  type SkillReadinessDimensions,
} from '@/lib/curriculum/skill-readiness'
import {
  classifyAttemptTiming,
  getEffectiveResponseTimeMs,
} from '@/lib/curriculum/timing/effective-time'
import { evidenceSkillsOf } from '@/lib/curriculum/try-evidence'
import { api } from '@/lib/queryClient'
import { curriculumKeys, playerKeys, sessionHistoryKeys } from '@/lib/queryKeys'
import { css } from '../../../../../styled-system/css'
import { RelationshipsTab } from './RelationshipsTab'
import { ScoreboardTab } from './ScoreboardTab'

// ============================================================================
// Types
// ============================================================================

type TabId =
  | 'overview'
  | 'skills'
  | 'history'
  | 'scoreboard'
  | 'notes'
  | 'observers'
  | 'relationships'

const TAB_IDS: readonly TabId[] = [
  'overview',
  'skills',
  'history',
  'scoreboard',
  'notes',
  'observers',
  'relationships',
]

function isTabId(value: string | null): value is TabId {
  return value !== null && (TAB_IDS as readonly string[]).includes(value)
}

/**
 * Reason why BKT classification is unavailable.
 * Used to provide honest, specific explanations to users.
 */
type InsufficientDataReason =
  | { type: 'never-practiced' }
  | { type: 'too-few-attempts'; attempts: number; needed: number }
  | { type: 'low-confidence'; confidence: number; threshold: number }
  | null

interface DashboardClientProps {
  studentId: string
  player: Player
  curriculum: PlayerCurriculum | null
  skills: PlayerSkillMastery[]
  recentSessions: SessionDates[]
  activeSession: SessionPlan | null
  currentPracticingSkillIds: string[]
  problemHistory: ProblemResultWithContext[]
  /** Robust, outlier-aware pace estimate — single producer (#157). */
  paceAssessment: PaceAssessment
  initialTab?: TabId
  /** Database user ID for session observation authorization */
  userId: string
  /** Server-computed session mode (avoids client-side waterfall) */
  initialSessionMode?: SessionModeWithComfort
}

/** Processed skill with computed metrics (for Skills tab) */
export interface ProcessedSkill {
  id: string
  skillId: string
  displayName: string
  category: string
  categoryOrder: number
  attempts: number
  correct: number
  isPracticing: boolean
  practiceLevel: PracticeLevel
  lastPracticedAt: Date | null
  daysSinceLastPractice: number | null
  avgResponseTimeMs: number | null
  problems: ProblemResultWithContext[]
  pKnown: number | null
  confidence: number | null
  uncertaintyRange: { low: number; high: number } | null
  bktClassification: 'strong' | 'developing' | 'weak' | null
  /** Why BKT classification is unavailable (null if classification exists) */
  insufficientDataReason: InsufficientDataReason
  stalenessWarning: string | null
  complexityMultiplier: number
  usingBktMultiplier: boolean
  /** Readiness dimensions (mastery, volume, speed, consistency) */
  readiness: SkillReadinessDimensions | null
  /** Whether all four readiness dimensions are met */
  isSolid: boolean
  /** Per-mode pKnown values (e.g. { abacus: 0.85, visualization: 0.42 }) */
  pKnownByMode: Partial<Record<string, number>>
}

interface SkillCategory {
  id: string
  name: string
  emoji: string
  order: number
}

// ============================================================================
// Constants & Helpers
// ============================================================================

// Combined height of sticky elements above content area
// Main nav (80px) + Sub-nav (~56px with padding)
const STICKY_HEADER_OFFSET = 136

// Minimum attempts needed for reliable BKT assessment
// Based on confidence calculation: ~10-15 opportunities gives ~40-50% data confidence
const MIN_ATTEMPTS_FOR_ASSESSMENT = 10

// Confidence threshold for BKT classification
const DEFAULT_CONFIDENCE_THRESHOLD = 0.5

const SKILL_CATEGORIES: Record<string, SkillCategory> = {
  basic: { id: 'basic', name: 'Basic', emoji: '🔢', order: 1 },
  fiveComplements: {
    id: 'fiveComplements',
    name: 'Five Complements (+)',
    emoji: '✋',
    order: 2,
  },
  fiveComplementsSub: {
    id: 'fiveComplementsSub',
    name: 'Five Complements (-)',
    emoji: '✋',
    order: 3,
  },
  tenComplements: {
    id: 'tenComplements',
    name: 'Ten Complements (+)',
    emoji: '🔟',
    order: 4,
  },
  tenComplementsSub: {
    id: 'tenComplementsSub',
    name: 'Ten Complements (-)',
    emoji: '🔟',
    order: 5,
  },
  mixedComplements: {
    id: 'mixedComplements',
    name: 'Mixed Complements (+)',
    emoji: '🔄',
    order: 6,
  },
  mixedComplementsSub: {
    id: 'mixedComplementsSub',
    name: 'Mixed Complements (-)',
    emoji: '🔄',
    order: 7,
  },
}

function getCategoryFromSkillId(skillId: string): SkillCategory {
  const categoryKey = skillId.split('.')[0]
  return (
    SKILL_CATEGORIES[categoryKey] ?? {
      id: 'other',
      name: 'Other',
      emoji: '❓',
      order: 99,
    }
  )
}

function formatSkillDisplayName(skillId: string): string {
  const parts = skillId.split('.')
  if (parts.length < 2) return skillId
  const value = parts[1]
  if (parts[0] === 'basic') {
    return value
      .replace(/([A-Z])/g, ' $1')
      .trim()
      .replace(/^./, (c) => c.toUpperCase())
  }
  if (value.includes('=')) return value
  return value
}

function getPhaseInfo(phaseId: string): CurrentPhaseInfo {
  const parts = phaseId.split('.')
  const level = parts[0]?.replace('L', '') || '1'
  const operation = parts[1] || 'add'
  const number = parts[2] || '+1'
  const technique = parts[3] || 'direct'
  const operationName = operation === 'add' ? 'Addition' : 'Subtraction'
  const techniqueName =
    technique === 'direct'
      ? 'Direct Method'
      : technique === 'five'
        ? 'Five Complement'
        : technique === 'ten'
          ? 'Ten Complement'
          : technique

  return {
    phaseId,
    levelName: `Level ${level}`,
    phaseName: `${operationName}: ${number} (${techniqueName})`,
    description: `Practice ${operation === 'add' ? 'adding' : 'subtracting'} ${number.replace('+', '').replace('-', '')} using the ${techniqueName.toLowerCase()}.`,
    skillsToMaster: [`${operation}.${number}.${technique}`],
    masteredSkills: 0,
    totalSkills: 1,
  }
}

/** Skill data needed for computing health summary */
interface SkillForHealthSummary {
  bktClassification: string | null
  stalenessWarning: string | null
}

/**
 * Compute skill health summary from session mode and BKT results.
 * Uses the shared getExtendedClassification for 5-category classification.
 */
function computeSkillHealthSummary(
  sessionMode: SessionMode,
  practicingSkills: SkillForHealthSummary[]
): SkillHealthSummary {
  // Count skills by extended 5-category classification
  const distribution: SkillDistribution = {
    strong: 0,
    stale: 0,
    developing: 0,
    weak: 0,
    unassessed: 0,
    total: practicingSkills.length,
  }

  for (const skill of practicingSkills) {
    const extClass = getExtendedClassification(
      skill.bktClassification as 'strong' | 'developing' | 'weak' | null,
      skill.stalenessWarning
    )
    distribution[extClass]++
  }

  // Legacy counts (deprecated, for backwards compatibility)
  const counts = {
    strong: distribution.strong + distribution.stale, // Legacy: stale was part of strong
    developing: distribution.developing,
    weak: distribution.weak,
    total: practicingSkills.length,
  }

  switch (sessionMode.type) {
    case 'remediation': {
      const weakest = sessionMode.weakSkills[0]
      return {
        mode: 'remediation',
        distribution,
        counts,
        context: {
          headline: 'Strengthening Skills',
          detail: sessionMode.focusDescription,
        },
        weakestSkill: weakest
          ? { displayName: weakest.displayName, pKnown: weakest.pKnown }
          : undefined,
      }
    }

    case 'progression': {
      return {
        mode: 'progression',
        distribution,
        counts,
        context: {
          headline: `Learning: ${sessionMode.nextSkill.displayName}`,
          detail: sessionMode.tutorialRequired ? 'Tutorial available' : 'Ready to practice',
        },
        nextSkill: {
          displayName: sessionMode.nextSkill.displayName,
          tutorialRequired: sessionMode.tutorialRequired,
        },
      }
    }

    case 'maintenance': {
      return {
        mode: 'maintenance',
        distribution,
        counts,
        context: {
          headline: 'Great progress!',
          detail: sessionMode.focusDescription,
        },
      }
    }
  }
}

/**
 * The per-mode mastery chips, one per mastery mode of the registered
 * presentations, in registration order (practice-kinds plan K1b, R7/R8).
 */
const MASTERY_MODE_CHIPS = registeredPresentations().flatMap((p, i, all) =>
  p.masteryMode !== null && all.findIndex((q) => q.masteryMode === p.masteryMode) === i
    ? [{ mode: p.masteryMode, emoji: p.emoji, label: p.label }]
    : []
)

function processSkills(
  skills: PlayerSkillMastery[],
  problemHistory: ProblemResultWithContext[],
  bktResults: Map<string, SkillBktResult>,
  byMode?: Partial<Record<string, BktModeResult>>
): ProcessedSkill[] {
  const now = new Date()

  // Group problems by skill and compute stats on-the-fly
  const skillStats = new Map<
    string,
    {
      problems: ProblemResultWithContext[]
      attempts: number
      correct: number
      responseTimes: number[]
    }
  >()

  for (const problem of problemHistory) {
    for (const skillId of evidenceSkillsOf(problem)) {
      if (!skillStats.has(skillId)) {
        skillStats.set(skillId, {
          problems: [],
          attempts: 0,
          correct: 0,
          responseTimes: [],
        })
      }
      const stats = skillStats.get(skillId)!
      stats.problems.push(problem)
      stats.attempts++
      if (problem.isCorrect) {
        stats.correct++
      }
      // Use the shared effective-time helper and exclude Tier-1 (auto-quarantined,
      // provably broken) samples so a single poisoned timing (e.g. an 8h idle
      // measurement) can't distort the per-skill average speed (#157).
      const effectiveMs = getEffectiveResponseTimeMs(problem)
      if (effectiveMs != null && classifyAttemptTiming(problem).tier !== 'tier1') {
        stats.responseTimes.push(effectiveMs)
      }
    }
  }

  return skills.map((skill) => {
    const category = getCategoryFromSkillId(skill.skillId)

    // Get computed stats from problem history
    const stats = skillStats.get(skill.skillId)
    const attempts = stats?.attempts ?? 0
    const correct = stats?.correct ?? 0
    const avgResponseTimeMs =
      stats && stats.responseTimes.length > 0
        ? stats.responseTimes.reduce((a, b) => a + b, 0) / stats.responseTimes.length
        : null
    const problems = stats?.problems ?? []

    const bkt = bktResults.get(skill.skillId)

    // Use BKT's lastPracticedAt (from problem history) as single source of truth
    // This ensures consistency with the chart's staleness calculation
    const lastPracticedAt = bkt?.lastPracticedAt ?? null
    const daysSinceLastPractice = lastPracticedAt
      ? Math.floor((now.getTime() - lastPracticedAt.getTime()) / (1000 * 60 * 60 * 24))
      : null
    const stalenessWarning = getStalenessWarning(daysSinceLastPractice)
    const usingBktMultiplier = bkt !== undefined && isBktConfident(bkt.confidence)

    let complexityMultiplier: number
    if (usingBktMultiplier) {
      complexityMultiplier = calculateBktMultiplier(bkt.pKnown)
    } else {
      // Default discrete multiplier based on practice rotation status
      complexityMultiplier = isActive(skill.practiceLevel)
        ? ROTATION_MULTIPLIERS.inRotation
        : ROTATION_MULTIPLIERS.outOfRotation
    }

    // Determine why BKT classification is unavailable (if applicable)
    let insufficientDataReason: InsufficientDataReason = null
    if (bkt?.masteryClassification === undefined || bkt?.masteryClassification === null) {
      if (attempts === 0) {
        insufficientDataReason = { type: 'never-practiced' }
      } else if (attempts < MIN_ATTEMPTS_FOR_ASSESSMENT) {
        insufficientDataReason = {
          type: 'too-few-attempts',
          attempts,
          needed: MIN_ATTEMPTS_FOR_ASSESSMENT,
        }
      } else if (bkt && bkt.confidence < DEFAULT_CONFIDENCE_THRESHOLD) {
        insufficientDataReason = {
          type: 'low-confidence',
          confidence: bkt.confidence,
          threshold: DEFAULT_CONFIDENCE_THRESHOLD,
        }
      }
    }

    return {
      id: skill.id,
      skillId: skill.skillId,
      displayName: formatSkillDisplayName(skill.skillId),
      category: category.name,
      categoryOrder: category.order,
      attempts,
      correct,
      isPracticing: skill.isPracticing,
      practiceLevel: skill.practiceLevel ?? 'none',
      lastPracticedAt, // Use BKT value (single source of truth from problem history)
      daysSinceLastPractice,
      avgResponseTimeMs,
      problems,
      pKnown: bkt?.pKnown ?? null,
      confidence: bkt?.confidence ?? null,
      uncertaintyRange: bkt?.uncertaintyRange ?? null,
      bktClassification: bkt?.masteryClassification ?? null,
      insufficientDataReason,
      stalenessWarning,
      complexityMultiplier,
      usingBktMultiplier,
      ...(() => {
        if (attempts === 0) return { readiness: null, isSolid: false }
        const r = assessSkillReadiness(skill.skillId, problemHistory, bkt)
        return { readiness: r.dimensions, isSolid: r.isSolid }
      })(),
      pKnownByMode: (() => {
        if (!byMode) return {}
        const result: Partial<Record<string, number>> = {}
        for (const [mode, modeResult] of Object.entries(byMode)) {
          if (!modeResult) continue
          const modeSkill = modeResult.skills.find((s) => s.skillId === skill.skillId)
          if (modeSkill) result[mode] = modeSkill.pKnown
        }
        return result
      })(),
    }
  })
}

// ============================================================================
// Tab Navigation Component
// ============================================================================

function TabNavigation({
  activeTab,
  onTabChange,
  isDark,
}: {
  activeTab: TabId
  onTabChange: (tab: TabId) => void
  isDark: boolean
}) {
  const tabs: { id: TabId; label: string; icon: string }[] = [
    { id: 'overview', label: 'Overview', icon: '📋' },
    { id: 'skills', label: 'Skills', icon: '📊' },
    { id: 'history', label: 'History', icon: '📈' },
    { id: 'scoreboard', label: 'Scoreboard', icon: '🏆' },
    { id: 'notes', label: 'Notes', icon: '📝' },
    { id: 'observers', label: 'Observers', icon: '👁️' },
    { id: 'relationships', label: 'Connections', icon: '👪' },
  ]

  return (
    <div
      data-component="tab-navigation"
      className={css({
        display: 'flex',
        gap: '0.25rem',
        padding: '0.25rem',
        backgroundColor: isDark ? 'gray.800' : 'gray.100',
        borderRadius: '10px',
        marginBottom: { base: '1rem', md: '1.5rem' },
      })}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          data-tab={tab.id}
          data-active={activeTab === tab.id}
          onClick={() => onTabChange(tab.id)}
          className={css({
            flex: 1,
            display: 'flex',
            flexDirection: { base: 'column', sm: 'row' },
            alignItems: 'center',
            justifyContent: 'center',
            gap: { base: '0.125rem', sm: '0.5rem' },
            padding: { base: '0.5rem 0.25rem', sm: '0.75rem 1rem' },
            fontSize: { base: '0.6875rem', sm: '0.875rem' },
            fontWeight: 'medium',
            borderRadius: '8px',
            border: 'none',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            backgroundColor: activeTab === tab.id ? (isDark ? 'gray.700' : 'white') : 'transparent',
            color:
              activeTab === tab.id
                ? isDark
                  ? 'gray.100'
                  : 'gray.900'
                : isDark
                  ? 'gray.400'
                  : 'gray.600',
            boxShadow: activeTab === tab.id ? 'sm' : 'none',
            _hover: {
              backgroundColor:
                activeTab === tab.id
                  ? isDark
                    ? 'gray.700'
                    : 'white'
                  : isDark
                    ? 'gray.750'
                    : 'gray.200',
            },
          })}
        >
          <span className={css({ fontSize: { base: '1rem', sm: '1rem' } })}>{tab.icon}</span>
          <span>{tab.label}</span>
        </button>
      ))}
    </div>
  )
}

// ============================================================================
// Skills Tab Components
// ============================================================================

/**
 * Get short display text for insufficient data reason (for skill card)
 */
function getInsufficientDataShortText(reason: InsufficientDataReason): string {
  if (!reason) return ''
  switch (reason.type) {
    case 'never-practiced':
      return 'Not yet practiced'
    case 'too-few-attempts':
      return `${reason.attempts}/${reason.needed} attempts`
    case 'low-confidence':
      return 'Inconclusive'
  }
}

/**
 * Get badge label for insufficient data (for skill card)
 */
function getInsufficientDataBadge(reason: InsufficientDataReason): string {
  if (!reason) return ''
  switch (reason.type) {
    case 'never-practiced':
      return 'New'
    case 'too-few-attempts':
    case 'low-confidence':
      return '?'
  }
}

export type AttentionBadge = 'weak' | 'stale'

export function ReadinessDot({
  label,
  met,
  detail,
  isDark,
}: {
  label: string
  met: boolean
  detail: string
  isDark: boolean
}) {
  return (
    <span
      data-element="readiness-dot"
      data-dimension={label.toLowerCase()}
      data-met={met}
      title={`${label}: ${detail}`}
      className={css({
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.125rem',
        fontSize: '0.5625rem',
        color: met ? (isDark ? 'green.400' : 'green.600') : isDark ? 'gray.500' : 'gray.400',
      })}
    >
      <span
        className={css({
          width: '6px',
          height: '6px',
          borderRadius: '50%',
          backgroundColor: met
            ? isDark
              ? 'green.400'
              : 'green.500'
            : isDark
              ? 'gray.600'
              : 'gray.300',
          flexShrink: 0,
        })}
      />
      <span>{detail}</span>
    </span>
  )
}

export function SkillCard({
  skill,
  isDark,
  onClick,
  badges,
}: {
  skill: ProcessedSkill
  isDark: boolean
  onClick: () => void
  badges?: AttentionBadge[]
}) {
  const errorCount = skill.attempts - skill.correct

  const getStatusColor = () => {
    if (skill.bktClassification === 'strong')
      return { bg: 'green.100', border: 'green.400', text: 'green.700' }
    if (skill.bktClassification === 'weak')
      return { bg: 'red.100', border: 'red.400', text: 'red.700' }
    if (skill.bktClassification === 'developing')
      return { bg: 'yellow.100', border: 'yellow.400', text: 'yellow.700' }
    // null = insufficient data, show as neutral gray
    return { bg: 'gray.100', border: 'gray.400', text: 'gray.600' }
  }

  const colors = getStatusColor()
  const confidenceLabel = skill.confidence !== null ? getConfidenceLabel(skill.confidence) : null
  const hasInsufficientData =
    skill.bktClassification === null && skill.insufficientDataReason !== null

  return (
    <button
      type="button"
      data-element="skill-card"
      data-skill-id={skill.skillId}
      data-insufficient-data={hasInsufficientData ? 'true' : undefined}
      onClick={onClick}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        padding: '0.75rem',
        borderRadius: '8px',
        border: '2px solid',
        borderColor: isDark ? `${colors.border}/60` : colors.border,
        backgroundColor: isDark ? `${colors.bg}/20` : colors.bg,
        cursor: 'pointer',
        textAlign: 'left',
        transition: 'all 0.15s ease',
        _hover: {
          transform: 'translateY(-2px)',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
        },
      })}
    >
      <span
        className={css({
          fontSize: '0.875rem',
          fontWeight: 'bold',
          color: isDark ? 'gray.100' : 'gray.900',
          marginBottom: '0.25rem',
        })}
      >
        {skill.displayName}
      </span>

      {/* Attention badges (shown in consolidated "Needs Attention" section) */}
      {badges && badges.length > 0 && (
        <div
          className={css({
            display: 'flex',
            gap: '0.25rem',
            marginBottom: '0.25rem',
            flexWrap: 'wrap',
          })}
        >
          {badges.includes('weak') && (
            <span
              className={css({
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.125rem',
                padding: '0.0625rem 0.375rem',
                borderRadius: '999px',
                fontSize: '0.625rem',
                fontWeight: 'medium',
                backgroundColor: isDark ? 'red.900' : 'red.100',
                color: isDark ? 'red.300' : 'red.700',
                border: '1px solid',
                borderColor: isDark ? 'red.700' : 'red.300',
              })}
            >
              Weak <span>🔴</span>
            </span>
          )}
          {badges.includes('stale') && (
            <span
              className={css({
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.125rem',
                padding: '0.0625rem 0.375rem',
                borderRadius: '999px',
                fontSize: '0.625rem',
                fontWeight: 'medium',
                backgroundColor: isDark ? 'orange.900' : 'orange.100',
                color: isDark ? 'orange.300' : 'orange.700',
                border: '1px solid',
                borderColor: isDark ? 'orange.700' : 'orange.300',
              })}
            >
              Stale <span>🕐</span>
            </span>
          )}
        </div>
      )}

      {/* Show BKT estimate if available and valid */}
      {skill.pKnown !== null && Number.isFinite(skill.pKnown) && skill.bktClassification && (
        <div
          className={css({
            display: 'flex',
            alignItems: 'baseline',
            gap: '0.25rem',
            fontSize: '0.75rem',
            marginBottom: '0.25rem',
          })}
        >
          <span
            className={css({
              fontWeight: 'bold',
              color:
                skill.pKnown >= 0.8
                  ? isDark
                    ? 'green.400'
                    : 'green.600'
                  : skill.pKnown < 0.5
                    ? isDark
                      ? 'red.400'
                      : 'red.600'
                    : isDark
                      ? 'yellow.400'
                      : 'yellow.600',
            })}
          >
            ~{Math.round(skill.pKnown * 100)}%
          </span>
          {confidenceLabel && (
            <span
              className={css({
                color: isDark ? 'gray.500' : 'gray.500',
                fontSize: '0.625rem',
              })}
            >
              ({confidenceLabel})
            </span>
          )}
        </div>
      )}

      {/* Show insufficient data reason instead of BKT estimate */}
      {hasInsufficientData && (
        <div
          className={css({
            fontSize: '0.75rem',
            color: isDark ? 'gray.400' : 'gray.500',
            marginBottom: '0.25rem',
            fontStyle: 'italic',
          })}
        >
          {getInsufficientDataShortText(skill.insufficientDataReason)}
        </div>
      )}

      {/* Show data error if BKT calculation failed */}
      {skill.pKnown !== null && !Number.isFinite(skill.pKnown) && (
        <span
          className={css({
            fontWeight: 'bold',
            color: isDark ? 'orange.400' : 'orange.600',
            fontSize: '0.75rem',
            marginBottom: '0.25rem',
          })}
          title="BKT calculation error - check browser console for details"
        >
          ⚠️ Data Error
        </span>
      )}

      {/* Per-mode mastery indicators — show when 2+ modes have data */}
      {(() => {
        const modeEntries = Object.entries(skill.pKnownByMode)
        if (modeEntries.length < 2) return null
        // The dashboard's own short chips for arithmetic's modes; a mode it
        // has none for shows its presentation's emoji and label
        const modeLabels: Record<string, { emoji: string; short: string }> = {
          abacus: { emoji: '\u{1F9EE}', short: 'Ab' },
          visualization: { emoji: '\u{1F9E0}', short: 'Viz' },
          linear: { emoji: '\u{1F4AD}', short: 'Lin' },
        }
        return (
          <div
            data-element="per-mode-mastery"
            className={css({
              display: 'flex',
              gap: '0.375rem',
              fontSize: '0.625rem',
              marginBottom: '0.25rem',
            })}
          >
            {MASTERY_MODE_CHIPS.map(({ mode, emoji, label }) => {
              const pk = skill.pKnownByMode[mode]
              if (pk === undefined) return null
              const info = modeLabels[mode] ?? { emoji, short: label }
              const pct = Math.round(pk * 100)
              return (
                <span
                  key={mode}
                  data-element={`mode-mastery-${mode}`}
                  className={css({
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.125rem',
                    color: isDark ? 'gray.400' : 'gray.500',
                  })}
                  title={`${info.short}: ${pct}% mastery`}
                >
                  <span>{info.emoji}</span>
                  <span
                    className={css({
                      fontWeight: 'bold',
                      color:
                        pk >= 0.8
                          ? isDark
                            ? 'green.400'
                            : 'green.600'
                          : pk < 0.5
                            ? isDark
                              ? 'red.400'
                              : 'red.600'
                            : isDark
                              ? 'yellow.400'
                              : 'yellow.600',
                    })}
                  >
                    {pct}%
                  </span>
                </span>
              )
            })}
          </div>
        )
      })()}

      {/* Stats row */}
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          fontSize: '0.6875rem',
          color: isDark ? 'gray.500' : 'gray.500',
        })}
      >
        <span>{skill.correct} correct</span>
        {errorCount > 0 && (
          <>
            <span>•</span>
            <span>{errorCount} errors</span>
          </>
        )}
      </div>

      {/* Staleness proof - show days since practice */}
      {skill.stalenessWarning && skill.daysSinceLastPractice !== null && (
        <span
          className={css({
            marginTop: '0.25rem',
            fontSize: '0.625rem',
            color: isDark ? 'orange.400' : 'orange.600',
            fontStyle: 'italic',
          })}
        >
          {Math.round(skill.daysSinceLastPractice)}d since practice
        </span>
      )}

      {/* Readiness dimensions row — shows 4 small indicators for practicing skills */}
      {skill.readiness && isActive(skill.practiceLevel) && (
        <div
          data-element="readiness-dimensions"
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '0.375rem',
            marginTop: '0.25rem',
            flexWrap: 'wrap',
          })}
        >
          <ReadinessDot
            label="Mastery"
            met={skill.readiness.mastery.met}
            detail={`${Math.round(skill.readiness.mastery.pKnown * 100)}%`}
            isDark={isDark}
          />
          <ReadinessDot
            label="Volume"
            met={skill.readiness.volume.met}
            detail={`${skill.readiness.volume.opportunities} probs`}
            isDark={isDark}
          />
          <ReadinessDot
            label="Speed"
            met={skill.readiness.speed.met}
            detail={
              skill.readiness.speed.medianSecondsPerTerm !== null
                ? `${skill.readiness.speed.medianSecondsPerTerm.toFixed(1)}s`
                : '—'
            }
            isDark={isDark}
          />
          <ReadinessDot
            label="Consistency"
            met={skill.readiness.consistency.met}
            detail={`${Math.round(skill.readiness.consistency.recentAccuracy * 100)}%`}
            isDark={isDark}
          />
        </div>
      )}

      {/* Classification badge - either Solid, BKT classification, or insufficient data */}
      {skill.isSolid && isActive(skill.practiceLevel) ? (
        <span
          className={css({
            marginTop: '0.375rem',
            padding: '0.125rem 0.5rem',
            borderRadius: '4px',
            fontSize: '0.625rem',
            fontWeight: 'bold',
            textTransform: 'uppercase',
            backgroundColor: isDark ? 'green.900/40' : 'green.100',
            color: isDark ? 'green.300' : 'green.700',
            alignSelf: 'flex-start',
          })}
        >
          Solid
        </span>
      ) : skill.bktClassification ? (
        <span
          className={css({
            marginTop: '0.375rem',
            padding: '0.125rem 0.5rem',
            borderRadius: '4px',
            fontSize: '0.625rem',
            fontWeight: 'bold',
            textTransform: 'uppercase',
            backgroundColor: isDark ? `${colors.bg}/40` : colors.bg,
            color: isDark ? 'gray.200' : colors.text,
            alignSelf: 'flex-start',
          })}
        >
          {skill.bktClassification}
        </span>
      ) : hasInsufficientData ? (
        <span
          className={css({
            marginTop: '0.375rem',
            padding: '0.125rem 0.5rem',
            borderRadius: '4px',
            fontSize: '0.625rem',
            fontWeight: 'bold',
            backgroundColor: isDark ? 'gray.700' : 'gray.200',
            color: isDark ? 'gray.400' : 'gray.600',
            alignSelf: 'flex-start',
          })}
        >
          {getInsufficientDataBadge(skill.insufficientDataReason)}
        </span>
      ) : null}
    </button>
  )
}

function SkillDetailDrawer({
  skill,
  isDark,
  onClose,
  onMarkCurrent,
  isMarkingCurrent,
}: {
  skill: ProcessedSkill | null
  isDark: boolean
  onClose: () => void
  onMarkCurrent?: (skillId: string) => void
  isMarkingCurrent?: boolean
}) {
  if (!skill) return null

  const errorCount = skill.attempts - skill.correct
  const avgTimeSeconds = skill.avgResponseTimeMs
    ? (skill.avgResponseTimeMs / 1000).toFixed(1)
    : 'N/A'

  return (
    <>
      <div
        data-element="drawer-backdrop"
        onClick={onClose}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        className={css({
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          zIndex: 100,
        })}
      />
      <div
        data-element="skill-detail-drawer"
        className={css({
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: '100%',
          maxWidth: '400px',
          backgroundColor: isDark ? 'gray.900' : 'white',
          boxShadow: '-4px 0 24px rgba(0, 0, 0, 0.2)',
          zIndex: 101,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        })}
      >
        {/* Header */}
        <div
          className={css({
            padding: '1rem',
            borderBottom: '1px solid',
            borderColor: isDark ? 'gray.700' : 'gray.200',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          })}
        >
          <div>
            <h2
              className={css({
                fontSize: '1.125rem',
                fontWeight: 'bold',
                color: isDark ? 'gray.100' : 'gray.900',
              })}
            >
              {skill.displayName}
            </h2>
            <p
              className={css({
                fontSize: '0.75rem',
                color: isDark ? 'gray.400' : 'gray.600',
              })}
            >
              {skill.category}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={css({
              padding: '0.5rem',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'transparent',
              cursor: 'pointer',
              fontSize: '1.25rem',
              color: isDark ? 'gray.400' : 'gray.600',
              _hover: { backgroundColor: isDark ? 'gray.800' : 'gray.100' },
            })}
          >
            ✕
          </button>
        </div>

        {/* Staleness Alert with Mark Current action */}
        {skill.stalenessWarning && onMarkCurrent && (
          <div
            className={css({
              padding: '1rem',
              borderBottom: '1px solid',
              borderColor: isDark ? 'gray.700' : 'gray.200',
              backgroundColor: isDark ? 'orange.900/30' : 'orange.50',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            })}
          >
            <div
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
              })}
            >
              <span className={css({ fontSize: '1.25rem' })}>⏰</span>
              <div>
                <div
                  className={css({
                    fontSize: '0.875rem',
                    fontWeight: 'bold',
                    color: isDark ? 'orange.300' : 'orange.700',
                  })}
                >
                  {skill.stalenessWarning}
                </div>
                {skill.lastPracticedAt && skill.daysSinceLastPractice !== null && (
                  <div
                    className={css({
                      fontSize: '0.75rem',
                      color: isDark ? 'orange.400' : 'orange.600',
                    })}
                  >
                    Last practiced{' '}
                    {new Date(skill.lastPracticedAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    })}{' '}
                    ({Math.round(skill.daysSinceLastPractice)} days ago)
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onMarkCurrent(skill.skillId)}
              disabled={isMarkingCurrent}
              data-action="mark-current"
              className={css({
                alignSelf: 'flex-start',
                fontSize: '0.875rem',
                fontWeight: 'medium',
                px: '1rem',
                py: '0.5rem',
                border: '1px solid',
                borderColor: isDark ? 'blue.600' : 'blue.400',
                borderRadius: 'md',
                bg: isDark ? 'blue.800' : 'blue.100',
                color: isDark ? 'blue.200' : 'blue.700',
                cursor: 'pointer',
                _hover: {
                  bg: isDark ? 'blue.700' : 'blue.200',
                },
                _disabled: {
                  opacity: 0.5,
                  cursor: 'wait',
                },
              })}
            >
              {isMarkingCurrent ? 'Marking...' : 'Mark as Current'}
            </button>
            <p
              className={css({
                fontSize: '0.75rem',
                color: isDark ? 'gray.400' : 'gray.600',
                lineHeight: '1.4',
              })}
            >
              If the student has practiced this skill offline, mark it as current to reset the
              staleness timer.
            </p>
          </div>
        )}

        {/* Insufficient Data Alert - shown when we can't classify the skill */}
        {skill.insufficientDataReason && (
          <div
            data-section="insufficient-data-alert"
            className={css({
              padding: '1rem',
              borderBottom: '1px solid',
              borderColor: isDark ? 'gray.700' : 'gray.200',
              backgroundColor: isDark ? 'gray.800' : 'gray.50',
            })}
          >
            <div
              className={css({
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.75rem',
                marginBottom: '1rem',
              })}
            >
              <span className={css({ fontSize: '1.5rem' })}>ℹ️</span>
              <div>
                <div
                  className={css({
                    fontSize: '1rem',
                    fontWeight: 'bold',
                    color: isDark ? 'gray.200' : 'gray.800',
                    marginBottom: '0.25rem',
                  })}
                >
                  Not Enough Data to Assess Mastery
                </div>
                <div
                  className={css({
                    fontSize: '0.875rem',
                    color: isDark ? 'gray.400' : 'gray.600',
                    lineHeight: '1.5',
                  })}
                >
                  {skill.insufficientDataReason.type === 'never-practiced' && (
                    <>
                      This skill hasn&apos;t been practiced yet. We can&apos;t assess mastery
                      without practice data.
                    </>
                  )}
                  {skill.insufficientDataReason.type === 'too-few-attempts' && (
                    <>
                      Only {skill.insufficientDataReason.attempts} attempts recorded. Reliable
                      assessment requires approximately {skill.insufficientDataReason.needed}+
                      attempts.
                    </>
                  )}
                  {skill.insufficientDataReason.type === 'low-confidence' && (
                    <>
                      Results have been mixed ({skill.correct}/{skill.attempts} correct). We
                      can&apos;t confidently classify this skill yet.
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* What we know */}
            {skill.attempts > 0 && (
              <div
                className={css({
                  backgroundColor: isDark ? 'gray.900' : 'white',
                  borderRadius: '8px',
                  padding: '0.75rem',
                  marginBottom: '1rem',
                })}
              >
                <div
                  className={css({
                    fontSize: '0.75rem',
                    fontWeight: 'medium',
                    color: isDark ? 'gray.400' : 'gray.600',
                    marginBottom: '0.5rem',
                  })}
                >
                  What we know:
                </div>
                <div
                  className={css({
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '0.5rem',
                    fontSize: '0.875rem',
                  })}
                >
                  <div className={css({ textAlign: 'center' })}>
                    <div
                      className={css({
                        fontWeight: 'bold',
                        color: isDark ? 'gray.200' : 'gray.800',
                      })}
                    >
                      {skill.attempts}
                    </div>
                    <div
                      className={css({
                        fontSize: '0.6875rem',
                        color: isDark ? 'gray.500' : 'gray.500',
                      })}
                    >
                      Attempts
                    </div>
                  </div>
                  <div className={css({ textAlign: 'center' })}>
                    <div
                      className={css({
                        fontWeight: 'bold',
                        color: isDark ? 'gray.200' : 'gray.800',
                      })}
                    >
                      {skill.correct}
                    </div>
                    <div
                      className={css({
                        fontSize: '0.6875rem',
                        color: isDark ? 'gray.500' : 'gray.500',
                      })}
                    >
                      Correct
                    </div>
                  </div>
                  <div className={css({ textAlign: 'center' })}>
                    <div
                      className={css({
                        fontWeight: 'bold',
                        color: isDark ? 'gray.200' : 'gray.800',
                      })}
                    >
                      {skill.confidence !== null ? `${Math.round(skill.confidence * 100)}%` : '—'}
                    </div>
                    <div
                      className={css({
                        fontSize: '0.6875rem',
                        color: isDark ? 'gray.500' : 'gray.500',
                      })}
                    >
                      Confidence
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Remediation guidance */}
            <div
              className={css({
                backgroundColor: isDark ? 'blue.900/30' : 'blue.50',
                borderRadius: '8px',
                padding: '0.75rem',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.5rem',
              })}
            >
              <span className={css({ fontSize: '1rem' })}>📝</span>
              <div>
                <div
                  className={css({
                    fontSize: '0.875rem',
                    fontWeight: 'medium',
                    color: isDark ? 'blue.200' : 'blue.700',
                    marginBottom: '0.25rem',
                  })}
                >
                  Recommendation
                </div>
                <div
                  className={css({
                    fontSize: '0.8125rem',
                    color: isDark ? 'blue.300' : 'blue.600',
                    lineHeight: '1.4',
                  })}
                >
                  {skill.insufficientDataReason.type === 'never-practiced' && (
                    <>Start practicing this skill to build mastery.</>
                  )}
                  {skill.insufficientDataReason.type === 'too-few-attempts' && (
                    <>
                      Practice{' '}
                      {skill.insufficientDataReason.needed - skill.insufficientDataReason.attempts}{' '}
                      more problems to get a reliable assessment.
                    </>
                  )}
                  {skill.insufficientDataReason.type === 'low-confidence' && (
                    <>Keep practicing — consistent results will help us assess your mastery.</>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* BKT Mastery Estimate - only show if we have confident classification */}
        {skill.pKnown !== null && skill.bktClassification !== null && (
          <div
            className={css({
              padding: '1rem',
              borderBottom: '1px solid',
              borderColor: isDark ? 'gray.700' : 'gray.200',
              backgroundColor: !Number.isFinite(skill.pKnown)
                ? isDark
                  ? 'orange.900/20'
                  : 'orange.50'
                : skill.pKnown >= 0.8
                  ? isDark
                    ? 'green.900/20'
                    : 'green.50'
                  : skill.pKnown < 0.5
                    ? isDark
                      ? 'red.900/20'
                      : 'red.50'
                    : isDark
                      ? 'yellow.900/20'
                      : 'yellow.50',
            })}
          >
            <div
              className={css({
                fontSize: '0.75rem',
                color: isDark ? 'gray.400' : 'gray.600',
                marginBottom: '0.25rem',
              })}
            >
              Estimated Mastery
            </div>
            {!Number.isFinite(skill.pKnown) ? (
              <div
                className={css({
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                })}
              >
                <span
                  className={css({
                    fontSize: '1.5rem',
                    fontWeight: 'bold',
                    color: isDark ? 'orange.400' : 'orange.600',
                  })}
                >
                  ⚠️ Data Error
                </span>
                <span
                  className={css({
                    fontSize: '0.75rem',
                    color: isDark ? 'gray.400' : 'gray.600',
                  })}
                >
                  BKT calculation failed. Check browser console for details.
                </span>
              </div>
            ) : (
              <>
                <div
                  className={css({
                    display: 'flex',
                    alignItems: 'baseline',
                    gap: '0.5rem',
                  })}
                >
                  <span
                    className={css({
                      fontSize: '2rem',
                      fontWeight: 'bold',
                      color:
                        skill.pKnown >= 0.8
                          ? isDark
                            ? 'green.400'
                            : 'green.600'
                          : skill.pKnown < 0.5
                            ? isDark
                              ? 'red.400'
                              : 'red.600'
                            : isDark
                              ? 'yellow.400'
                              : 'yellow.600',
                    })}
                  >
                    ~{Math.round(skill.pKnown * 100)}%
                  </span>
                  {skill.confidence !== null && (
                    <span
                      className={css({
                        fontSize: '0.875rem',
                        color: isDark ? 'gray.400' : 'gray.600',
                      })}
                    >
                      ({getConfidenceLabel(skill.confidence)} confidence)
                    </span>
                  )}
                </div>
                {skill.uncertaintyRange && Number.isFinite(skill.uncertaintyRange.low) && (
                  <div
                    className={css({
                      fontSize: '0.75rem',
                      color: isDark ? 'gray.500' : 'gray.500',
                      marginTop: '0.25rem',
                    })}
                  >
                    Range: {Math.round(skill.uncertaintyRange.low * 100)}% -{' '}
                    {Math.round(skill.uncertaintyRange.high * 100)}%
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Problem Generation Impact */}
        <div
          className={css({
            padding: '1rem',
            borderBottom: '1px solid',
            borderColor: isDark ? 'gray.700' : 'gray.200',
            backgroundColor: isDark ? 'purple.900/20' : 'purple.50',
          })}
        >
          <div
            className={css({
              fontSize: '0.75rem',
              color: isDark ? 'gray.400' : 'gray.600',
              marginBottom: '0.5rem',
            })}
          >
            Problem Generation Impact
          </div>
          <div
            className={css({
              display: 'flex',
              alignItems: 'baseline',
              gap: '0.5rem',
              marginBottom: '0.375rem',
            })}
          >
            <span
              className={css({
                fontSize: '1.5rem',
                fontWeight: 'bold',
                color: isDark ? 'purple.300' : 'purple.600',
              })}
            >
              {skill.complexityMultiplier.toFixed(2)}×
            </span>
            <span
              className={css({
                fontSize: '0.875rem',
                color: isDark ? 'gray.400' : 'gray.600',
              })}
            >
              complexity multiplier
            </span>
          </div>
          <div
            className={css({
              fontSize: '0.75rem',
              color: isDark ? 'gray.500' : 'gray.500',
            })}
          >
            {skill.usingBktMultiplier
              ? 'Using Bayesian estimate (high confidence)'
              : 'Using default multiplier (insufficient data)'}
          </div>
        </div>

        {/* Stats */}
        <div
          className={css({
            padding: '1rem',
            borderBottom: '1px solid',
            borderColor: isDark ? 'gray.700' : 'gray.200',
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '1rem',
          })}
        >
          <div className={css({ textAlign: 'center' })}>
            <div
              className={css({
                fontSize: '1.5rem',
                fontWeight: 'bold',
                color: isDark ? 'green.400' : 'green.600',
              })}
            >
              {skill.correct}
            </div>
            <div
              className={css({
                fontSize: '0.75rem',
                color: isDark ? 'gray.400' : 'gray.600',
              })}
            >
              Correct
            </div>
          </div>
          <div className={css({ textAlign: 'center' })}>
            <div
              className={css({
                fontSize: '1.5rem',
                fontWeight: 'bold',
                color:
                  errorCount > 0
                    ? isDark
                      ? 'red.400'
                      : 'red.600'
                    : isDark
                      ? 'gray.400'
                      : 'gray.600',
              })}
            >
              {errorCount}
            </div>
            <div
              className={css({
                fontSize: '0.75rem',
                color: isDark ? 'gray.400' : 'gray.600',
              })}
            >
              In errors
            </div>
          </div>
          <div className={css({ textAlign: 'center' })}>
            <div
              className={css({
                fontSize: '1.5rem',
                fontWeight: 'bold',
                color: isDark ? 'gray.100' : 'gray.900',
              })}
            >
              {avgTimeSeconds}s
            </div>
            <div
              className={css({
                fontSize: '0.75rem',
                color: isDark ? 'gray.400' : 'gray.600',
              })}
            >
              Avg Time
            </div>
          </div>
        </div>

        {/* Problem history */}
        <div className={css({ flex: 1, overflow: 'auto', padding: '1rem' })}>
          <h3
            className={css({
              fontSize: '0.875rem',
              fontWeight: 'bold',
              color: isDark ? 'gray.300' : 'gray.700',
              marginBottom: '0.75rem',
            })}
          >
            Recent Problems ({skill.problems.length})
          </h3>
          {skill.problems.length === 0 ? (
            <p
              className={css({
                fontSize: '0.875rem',
                color: isDark ? 'gray.500' : 'gray.500',
                fontStyle: 'italic',
              })}
            >
              No problems recorded yet
            </p>
          ) : (
            <div
              className={css({
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
              })}
            >
              {skill.problems.slice(0, 20).map((problem) => {
                const terms = problem.problem.terms
                const problemDisplay = terms
                  .map((t, i) => (i === 0 ? t.toString() : t >= 0 ? `+ ${t}` : `- ${Math.abs(t)}`))
                  .join(' ')
                return (
                  <div
                    key={`${problem.sessionId}-${problem.partNumber}-${problem.slotIndex}`}
                    className={css({
                      padding: '0.5rem 0.75rem',
                      borderRadius: '6px',
                      backgroundColor: problem.isCorrect
                        ? isDark
                          ? 'green.900/30'
                          : 'green.50'
                        : isDark
                          ? 'red.900/30'
                          : 'red.50',
                      border: '1px solid',
                      borderColor: problem.isCorrect
                        ? isDark
                          ? 'green.700/50'
                          : 'green.200'
                        : isDark
                          ? 'red.700/50'
                          : 'red.200',
                    })}
                  >
                    <div
                      className={css({
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '0.25rem',
                      })}
                    >
                      <span
                        className={css({
                          fontFamily: 'monospace',
                          fontSize: '0.875rem',
                          color: isDark ? 'gray.200' : 'gray.800',
                        })}
                      >
                        {problemDisplay} = {problem.problem.answer}
                      </span>
                      <span className={css({ fontSize: '1rem' })}>
                        {problem.isCorrect ? '✓' : '✗'}
                      </span>
                    </div>
                    <div
                      className={css({
                        display: 'flex',
                        gap: '0.75rem',
                        fontSize: '0.6875rem',
                        color: isDark ? 'gray.500' : 'gray.500',
                      })}
                    >
                      <span>
                        {problem.isCorrect
                          ? 'Correct'
                          : (tryNoAnswerLabelOf(problem) ??
                            `Answered: ${tryAnswerTextOf(problem)}`)}
                      </span>
                      <span>{(problem.responseTimeMs / 1000).toFixed(1)}s</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

// ============================================================================
// Tab Content Components
// ============================================================================

function OverviewTab({
  student,
  currentPhase,
  skillHealth,
  onStartPractice,
  hasCompletedSessions,
}: {
  student: StudentWithProgress
  currentPhase?: CurrentPhaseInfo
  skillHealth?: SkillHealthSummary
  onStartPractice: () => void
  hasCompletedSessions: boolean
}) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  if (!hasCompletedSessions) {
    return (
      <div
        data-component="overview-get-started"
        className={css({
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '1.25rem',
          padding: '3rem 1.5rem',
          maxWidth: '420px',
          margin: '0 auto',
          textAlign: 'center',
        })}
      >
        <div
          className={css({
            width: '72px',
            height: '72px',
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '2rem',
          })}
          style={{ backgroundColor: student.color ?? '#BAFFC9' }}
        >
          {student.emoji}
        </div>
        <h2
          className={css({
            fontSize: '1.25rem',
            fontWeight: 'bold',
            color: isDark ? 'gray.100' : 'gray.800',
            margin: 0,
          })}
        >
          Ready to start practicing
        </h2>
        <p
          className={css({
            fontSize: '0.9375rem',
            lineHeight: '1.5',
            color: isDark ? 'gray.400' : 'gray.500',
            margin: 0,
          })}
        >
          {student.name}&rsquo;s first session will begin with a short tutorial, then adaptive
          practice.
        </p>
        <button
          type="button"
          data-action="start-first-session"
          onClick={onStartPractice}
          className={css({
            padding: '14px 32px',
            bg: isDark ? 'green.700' : 'green.500',
            color: 'white',
            border: 'none',
            borderRadius: '12px',
            fontSize: '1rem',
            fontWeight: '600',
            cursor: 'pointer',
            transition: 'background 0.15s ease',
            _hover: {
              bg: isDark ? 'green.600' : 'green.600',
            },
          })}
        >
          Start first practice session
        </button>
      </div>
    )
  }

  return (
    <>
      {/* The kid's report, first glance (practice-kinds A58): above everything else on Overview */}
      <KidReportCard
        studentId={student.id}
        studentName={student.name}
        emoji={student.emoji}
        color={student.color}
      />
      <ProgressDashboard
        student={student}
        currentPhase={currentPhase}
        skillHealth={skillHealth}
        onStartPractice={onStartPractice}
      />
    </>
  )
}

function SkillsTab({
  skills,
  problemHistory,
  recentSessions,
  isDark,
  onManageSkills,
  studentId,
}: {
  skills: PlayerSkillMastery[]
  problemHistory: ProblemResultWithContext[]
  recentSessions: SessionDates[]
  isDark: boolean
  onManageSkills: () => void
  studentId: string
}) {
  const [selectedSkill, setSelectedSkill] = useState<ProcessedSkill | null>(null)
  const [activeFilters, setActiveFilters] = useState<Set<SkillClassification>>(new Set())
  const refreshSkillRecency = useRefreshSkillRecency()
  const isRefreshing = refreshSkillRecency.isPending
    ? (refreshSkillRecency.variables?.skillId ?? null)
    : null
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.5)
  const [applyDecay, setApplyDecay] = useState(false)

  const bktOptions = useMemo<BktComputeOptions>(
    () => ({
      confidenceThreshold,
      applyDecay,
      decayHalfLifeDays: 30,
      useCrossStudentPriors: false,
    }),
    [confidenceThreshold, applyDecay]
  )

  const bktResult = useMemo(() => {
    return computeBktFromHistory(problemHistory, bktOptions)
  }, [problemHistory, bktOptions])

  const bktResultsMap = useMemo(() => {
    const map = new Map<string, SkillBktResult>()
    for (const skill of bktResult.skills) map.set(skill.skillId, skill)
    return map
  }, [bktResult])

  const processedSkills = useMemo(
    () => processSkills(skills, problemHistory, bktResultsMap, bktResult.byMode),
    [skills, problemHistory, bktResultsMap, bktResult.byMode]
  )
  const practicingSkills = useMemo(
    () => processedSkills.filter((s) => isActive(s.practiceLevel)),
    [processedSkills]
  )

  // Group skills by BKT classification - NO fallback to accuracy heuristics
  // Skills without confident BKT classification go in "needs assessment" group
  const interventionNeeded = useMemo(
    () => practicingSkills.filter((s) => s.bktClassification === 'weak'),
    [practicingSkills]
  )

  const readyToAdvance = useMemo(
    () => practicingSkills.filter((s) => s.bktClassification === 'strong'),
    [practicingSkills]
  )

  const learningSkills = useMemo(
    () => practicingSkills.filter((s) => s.bktClassification === 'developing'),
    [practicingSkills]
  )

  // NEW: Skills that need more practice data before we can assess them
  const needsAssessment = useMemo(
    () =>
      practicingSkills.filter(
        (s) => s.bktClassification === null && s.insufficientDataReason !== null
      ),
    [practicingSkills]
  )

  const rustySkills = useMemo(
    () => practicingSkills.filter((s) => s.stalenessWarning !== null),
    [practicingSkills]
  )

  // Consolidated list of skills needing attention (weak, stale, or both)
  // Deduplicated with priority sorting: weak+stale first, then weak only, then stale only
  const skillsNeedingAttention = useMemo(() => {
    const weakSkillIds = new Set(interventionNeeded.map((s) => s.skillId))
    const staleSkillIds = new Set(rustySkills.map((s) => s.skillId))

    // Collect unique skills with their badge flags
    const skillMap = new Map<string, { skill: ProcessedSkill; isWeak: boolean; isStale: boolean }>()

    for (const skill of interventionNeeded) {
      skillMap.set(skill.skillId, {
        skill,
        isWeak: true,
        isStale: staleSkillIds.has(skill.skillId),
      })
    }

    for (const skill of rustySkills) {
      if (!skillMap.has(skill.skillId)) {
        skillMap.set(skill.skillId, {
          skill,
          isWeak: false,
          isStale: true,
        })
      }
    }

    // Sort by priority: weak+stale > weak only > stale only
    return Array.from(skillMap.values()).sort((a, b) => {
      const priorityA = (a.isWeak ? 2 : 0) + (a.isStale ? 1 : 0)
      const priorityB = (b.isWeak ? 2 : 0) + (b.isStale ? 1 : 0)
      return priorityB - priorityA // Higher priority first
    })
  }, [interventionNeeded, rustySkills])

  // Skills shown in higher-priority sections, grouped by category and section
  const shownElsewhereByCategory = useMemo(() => {
    const byCategory = new Map<string, { attention: number; assessment: number }>()
    for (const { skill } of skillsNeedingAttention) {
      const category = getCategoryFromSkillId(skill.skillId)
      const current = byCategory.get(category.id) ?? {
        attention: 0,
        assessment: 0,
      }
      current.attention++
      byCategory.set(category.id, current)
    }
    for (const skill of needsAssessment) {
      const category = getCategoryFromSkillId(skill.skillId)
      const current = byCategory.get(category.id) ?? {
        attention: 0,
        assessment: 0,
      }
      current.assessment++
      byCategory.set(category.id, current)
    }
    return byCategory
  }, [skillsNeedingAttention, needsAssessment])

  // Set of skill IDs shown elsewhere (for filtering)
  const shownElsewhereIds = useMemo(() => {
    const ids = new Set<string>()
    for (const { skill } of skillsNeedingAttention) {
      ids.add(skill.skillId)
    }
    for (const skill of needsAssessment) {
      ids.add(skill.skillId)
    }
    return ids
  }, [skillsNeedingAttention, needsAssessment])

  // "All Skills by Category" only shows skills NOT in Needs Attention or Needs Assessment
  const skillsByCategory = useMemo(() => {
    const remainingSkills = practicingSkills.filter((s) => !shownElsewhereIds.has(s.skillId))
    const groups = new Map<string, ProcessedSkill[]>()
    for (const skill of remainingSkills) {
      const category = getCategoryFromSkillId(skill.skillId)
      const existing = groups.get(category.id) ?? []
      existing.push(skill)
      groups.set(category.id, existing)
    }
    return Array.from(groups.entries())
      .map(([categoryId, skills]) => ({
        category: SKILL_CATEGORIES[categoryId] ?? {
          id: categoryId,
          name: categoryId,
          emoji: '❓',
          order: 99,
        },
        skills: skills.sort((a, b) => a.displayName.localeCompare(b.displayName)),
      }))
      .sort((a, b) => a.category.order - b.category.order)
  }, [practicingSkills, shownElsewhereIds])

  const handleRefreshSkill = useCallback(
    async (skillId: string): Promise<void> => {
      await refreshSkillRecency.mutateAsync({ playerId: studentId, skillId })
    },
    [studentId, refreshSkillRecency]
  )

  // Compute current skill distribution for the chart
  const currentDistribution = useMemo<SkillDistribution>(() => {
    const dist: SkillDistribution = {
      strong: 0,
      stale: 0,
      developing: 0,
      weak: 0,
      unassessed: 0,
      total: practicingSkills.length,
    }

    for (const skill of practicingSkills) {
      const classification = getSkillClassification(skill.bktClassification, skill.stalenessWarning)
      dist[classification]++
    }

    return dist
  }, [practicingSkills])

  // All skill IDs for chart computation
  const allSkillIds = useMemo(() => practicingSkills.map((s) => s.skillId), [practicingSkills])

  // Filter toggle handler
  const handleFilterToggle = useCallback((classification: SkillClassification) => {
    setActiveFilters((prev) => {
      const next = new Set(prev)
      if (next.has(classification)) {
        next.delete(classification)
      } else {
        next.add(classification)
      }
      return next
    })
  }, [])

  // Check if a skill passes the active filters
  const passesFilter = useCallback(
    (skill: ProcessedSkill): boolean => {
      if (activeFilters.size === 0) return true
      const classification = getSkillClassification(skill.bktClassification, skill.stalenessWarning)
      return activeFilters.has(classification)
    },
    [activeFilters]
  )

  // Filtered versions of skill lists
  const filteredSkillsNeedingAttention = useMemo(
    () => skillsNeedingAttention.filter(({ skill }) => passesFilter(skill)),
    [skillsNeedingAttention, passesFilter]
  )

  const filteredNeedsAssessment = useMemo(
    () => needsAssessment.filter(passesFilter),
    [needsAssessment, passesFilter]
  )

  const filteredSkillsByCategory = useMemo(
    () =>
      skillsByCategory
        .map(({ category, skills }) => ({
          category,
          skills: skills.filter(passesFilter),
        }))
        .filter(({ skills }) => skills.length > 0),
    [skillsByCategory, passesFilter]
  )

  return (
    <div data-tab-content="skills">
      {/* Why number sentences are / aren't available (hidden when the flag is off) */}
      <NumberSentencesPanel studentId={studentId} isDark={isDark} />

      {/* Header with Manage button */}
      <div
        className={css({
          display: 'flex',
          flexDirection: { base: 'column', sm: 'row' },
          justifyContent: 'space-between',
          alignItems: { base: 'stretch', sm: 'center' },
          gap: { base: '0.75rem', sm: '1rem' },
          marginBottom: '1rem',
        })}
      >
        <p
          className={css({
            fontSize: { base: '0.8125rem', sm: '0.875rem' },
            color: isDark ? 'gray.400' : 'gray.600',
          })}
        >
          {practicingSkills.length} skills in practice • Click any skill for details
        </p>
        <button
          type="button"
          data-action="manage-skills"
          onClick={onManageSkills}
          className={css({
            padding: '0.5rem 1rem',
            borderRadius: '8px',
            backgroundColor: isDark ? 'purple.900' : 'purple.100',
            color: isDark ? 'purple.200' : 'purple.700',
            fontSize: '0.875rem',
            fontWeight: 'medium',
            border: '1px solid',
            borderColor: isDark ? 'purple.700' : 'purple.300',
            cursor: 'pointer',
            flexShrink: 0,
            _hover: { backgroundColor: isDark ? 'purple.800' : 'purple.200' },
          })}
        >
          Manage Skills
        </button>
      </div>

      {/* BKT Controls */}
      <div
        className={css({
          padding: { base: '0.625rem 0.75rem', sm: '0.75rem 1rem' },
          borderRadius: '8px',
          backgroundColor: isDark ? 'gray.800' : 'gray.100',
          marginBottom: '1rem',
          display: 'flex',
          alignItems: 'center',
          gap: { base: '0.75rem', sm: '1rem' },
          flexWrap: 'wrap',
        })}
      >
        <label
          className={css({
            fontSize: '0.75rem',
            color: isDark ? 'gray.400' : 'gray.600',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
          })}
        >
          Confidence:
          <input
            type="range"
            min="0.3"
            max="0.8"
            step="0.05"
            value={confidenceThreshold}
            onChange={(e) => setConfidenceThreshold(Number(e.target.value))}
            className={css({ width: '80px' })}
          />
          <span className={css({ fontWeight: 'bold', minWidth: '2rem' })}>
            {(confidenceThreshold * 100).toFixed(0)}%
          </span>
        </label>
        <label
          className={css({
            fontSize: '0.75rem',
            color: isDark ? 'gray.400' : 'gray.600',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            cursor: 'pointer',
          })}
        >
          <input
            type="checkbox"
            checked={applyDecay}
            onChange={(e) => setApplyDecay(e.target.checked)}
          />
          Apply decay
        </label>
      </div>

      {/* Skill Progress Chart with interactive legend */}
      <SkillProgressChart
        sessions={recentSessions}
        problemHistory={problemHistory}
        allSkillIds={allSkillIds}
        currentDistribution={currentDistribution}
        activeFilters={activeFilters}
        onFilterToggle={handleFilterToggle}
        isDark={isDark}
        bktOptions={bktOptions}
      />

      {/* Consolidated: Skills needing attention (weak, stale, or both) */}
      {filteredSkillsNeedingAttention.length > 0 && (
        <div
          data-section="needs-attention"
          className={css({
            padding: { base: '0.75rem', sm: '1rem' },
            borderRadius: '12px',
            backgroundColor: isDark ? 'gray.800' : 'gray.50',
            marginBottom: '1rem',
          })}
        >
          <h3
            className={css({
              fontSize: { base: '0.875rem', sm: '1rem' },
              fontWeight: 'bold',
              color: isDark ? 'gray.100' : 'gray.900',
              marginBottom: '0.75rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              flexWrap: 'wrap',
            })}
          >
            <span>⚠️</span> Needs Attention{' '}
            <span
              className={css({
                padding: '0.125rem 0.5rem',
                borderRadius: '999px',
                fontSize: '0.75rem',
                backgroundColor: isDark ? 'gray.700' : 'gray.200',
                color: isDark ? 'gray.300' : 'gray.600',
              })}
            >
              {filteredSkillsNeedingAttention.length}
            </span>
          </h3>
          <p
            className={css({
              fontSize: '0.8125rem',
              color: isDark ? 'gray.400' : 'gray.600',
              marginBottom: '0.75rem',
              lineHeight: '1.4',
            })}
          >
            Skills that are weak or haven't been practiced recently.
          </p>
          <div
            data-element="skill-grid"
            className={css({
              display: 'grid',
              gridTemplateColumns: {
                base: 'repeat(auto-fill, minmax(140px, 1fr))',
                sm: 'repeat(auto-fill, minmax(160px, 1fr))',
              },
              gap: { base: '0.5rem', sm: '0.75rem' },
            })}
          >
            {filteredSkillsNeedingAttention.map(({ skill, isWeak, isStale }) => {
              const badges: AttentionBadge[] = []
              if (isWeak) badges.push('weak')
              if (isStale) badges.push('stale')
              return (
                <SkillCard
                  key={skill.id}
                  skill={skill}
                  isDark={isDark}
                  onClick={() => setSelectedSkill(skill)}
                  badges={badges}
                />
              )
            })}
          </div>
        </div>
      )}

      {/* Needs Assessment - skills without enough data to classify */}
      {filteredNeedsAssessment.length > 0 && (
        <div
          data-section="needs-assessment"
          className={css({
            padding: { base: '0.75rem', sm: '1rem' },
            borderRadius: '12px',
            backgroundColor: isDark ? 'gray.800' : 'white',
            border: '1px solid',
            borderColor: isDark ? 'gray.700' : 'gray.200',
            marginBottom: '1rem',
          })}
        >
          <h3
            className={css({
              fontSize: { base: '0.875rem', sm: '1rem' },
              fontWeight: 'bold',
              color: isDark ? 'gray.100' : 'gray.900',
              marginBottom: '0.5rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              flexWrap: 'wrap',
            })}
          >
            <span>📊</span> Needs Assessment{' '}
            <span
              className={css({
                padding: '0.125rem 0.5rem',
                borderRadius: '999px',
                fontSize: '0.75rem',
                backgroundColor: isDark ? 'gray.700' : 'gray.200',
                color: isDark ? 'gray.400' : 'gray.600',
              })}
            >
              {filteredNeedsAssessment.length}
            </span>
          </h3>
          <p
            className={css({
              fontSize: '0.8125rem',
              color: isDark ? 'gray.400' : 'gray.600',
              marginBottom: '0.75rem',
              lineHeight: '1.4',
            })}
          >
            These skills need more practice before we can assess mastery.
          </p>
          <div
            data-element="skill-grid"
            className={css({
              display: 'grid',
              gridTemplateColumns: {
                base: 'repeat(auto-fill, minmax(120px, 1fr))',
                sm: 'repeat(auto-fill, minmax(140px, 1fr))',
              },
              gap: { base: '0.5rem', sm: '0.75rem' },
            })}
          >
            {filteredNeedsAssessment.map((skill) => (
              <SkillCard
                key={skill.id}
                skill={skill}
                isDark={isDark}
                onClick={() => setSelectedSkill(skill)}
              />
            ))}
          </div>
        </div>
      )}

      {/* On Track - skills not needing attention, organized by category */}
      {filteredSkillsByCategory.length > 0 && (
        <div data-section="on-track" className={css({ marginTop: { base: '1rem', sm: '1.5rem' } })}>
          <h2
            className={css({
              fontSize: { base: '1rem', sm: '1.125rem' },
              fontWeight: 'bold',
              color: isDark ? 'gray.100' : 'gray.900',
              marginBottom: { base: '0.75rem', sm: '1rem' },
            })}
          >
            On Track
          </h2>
          {filteredSkillsByCategory.map(({ category, skills }) => {
            const elsewhere = shownElsewhereByCategory.get(category.id)
            const hasElsewhere = elsewhere && (elsewhere.attention > 0 || elsewhere.assessment > 0)
            return (
              <div
                key={category.id}
                data-category={category.id}
                className={css({
                  padding: { base: '0.75rem', sm: '1rem' },
                  borderRadius: '12px',
                  backgroundColor: isDark ? 'gray.800' : 'gray.50',
                  marginBottom: '1rem',
                })}
              >
                <h3
                  className={css({
                    fontSize: { base: '0.875rem', sm: '1rem' },
                    fontWeight: 'bold',
                    color: isDark ? 'gray.100' : 'gray.900',
                    marginBottom: '0.75rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    flexWrap: 'wrap',
                  })}
                >
                  <span>{category.emoji}</span> {category.name}{' '}
                  <span
                    className={css({
                      padding: '0.125rem 0.5rem',
                      borderRadius: '999px',
                      fontSize: '0.75rem',
                      backgroundColor: isDark ? 'gray.700' : 'gray.200',
                      color: isDark ? 'gray.300' : 'gray.600',
                    })}
                  >
                    {skills.length}
                  </span>
                </h3>
                <div
                  data-element="skill-grid"
                  className={css({
                    display: 'grid',
                    gridTemplateColumns: {
                      base: 'repeat(auto-fill, minmax(120px, 1fr))',
                      sm: 'repeat(auto-fill, minmax(140px, 1fr))',
                    },
                    gap: { base: '0.5rem', sm: '0.75rem' },
                  })}
                >
                  {skills.map((skill) => (
                    <SkillCard
                      key={skill.id}
                      skill={skill}
                      isDark={isDark}
                      onClick={() => setSelectedSkill(skill)}
                    />
                  ))}
                  {hasElsewhere && (
                    <div
                      data-element="elsewhere-placeholder"
                      data-attention-count={elsewhere.attention}
                      data-assessment-count={elsewhere.assessment}
                      className={css({
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '0.75rem',
                        borderRadius: '8px',
                        border: '2px dashed',
                        borderColor: isDark ? 'gray.600' : 'gray.300',
                        color: isDark ? 'gray.500' : 'gray.500',
                        fontSize: '0.6875rem',
                        textAlign: 'center',
                        gap: '0.125rem',
                      })}
                    >
                      {elsewhere.attention > 0 && (
                        <span>+{elsewhere.attention} in Needs Attention</span>
                      )}
                      {elsewhere.assessment > 0 && (
                        <span>+{elsewhere.assessment} in Needs Assessment</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <SkillDetailDrawer
        skill={selectedSkill}
        isDark={isDark}
        onClose={() => setSelectedSkill(null)}
        onMarkCurrent={handleRefreshSkill}
        isMarkingCurrent={isRefreshing === selectedSkill?.skillId}
      />
    </div>
  )
}

function HistoryTab({
  isDark,
  studentId,
  activeSession,
  onOpenActiveSession,
  flaggedTimingCount = 0,
  unresolvedTimingCount = 0,
}: {
  isDark: boolean
  studentId: string
  activeSession?: SessionPlan | null
  onOpenActiveSession?: () => void
  /** Total flagged timings in the window (Tier-1 + Tier-2, resolved or not) — gates the review link. */
  flaggedTimingCount?: number
  /** Flagged timings still awaiting review — shown as a badge on the link. */
  unresolvedTimingCount?: number
}) {
  const [showOfflineModal, setShowOfflineModal] = useState(false)
  const queryClient = useQueryClient()

  const handleOfflineComplete = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: sessionHistoryKeys.list(studentId) })
  }, [queryClient, studentId])

  return (
    <div data-tab-content="history">
      <div
        className={css({
          padding: { base: '1.25rem', sm: '2rem' },
          borderRadius: '12px',
          backgroundColor: isDark ? 'gray.800' : 'gray.50',
        })}
      >
        <div
          className={css({
            textAlign: 'center',
            marginBottom: { base: '1rem', sm: '1.5rem' },
          })}
        >
          <div
            className={css({
              fontSize: { base: '2.5rem', sm: '3rem' },
              marginBottom: '1rem',
            })}
          >
            📈
          </div>
          <h2
            className={css({
              fontSize: { base: '1.125rem', sm: '1.25rem' },
              fontWeight: 'bold',
              color: isDark ? 'gray.100' : 'gray.900',
              marginBottom: '0.5rem',
            })}
          >
            Session History
          </h2>
          <p
            className={css({
              fontSize: { base: '0.8125rem', sm: '0.875rem' },
              color: isDark ? 'gray.400' : 'gray.600',
            })}
          >
            Track your practice sessions over time
          </p>

          {/* Standing entry to the timing-review tool (#158). Shown whenever this
              child has any flagged timing history (resolved or not) so a parent can
              revisit it, with a badge when some still need review. */}
          {flaggedTimingCount > 0 && (
            <Link
              href={`/practice/${studentId}/review-timings`}
              data-action="review-timings-history"
              className={css({
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.375rem',
                marginTop: '0.625rem',
                fontSize: { base: '0.75rem', sm: '0.8125rem' },
                fontWeight: '600',
                textDecoration: 'none',
                color: isDark ? 'cyan.300' : 'cyan.700',
                _hover: { textDecoration: 'underline' },
                _focusVisible: { outline: '2px solid currentColor', outlineOffset: '2px' },
              })}
            >
              <span aria-hidden="true">⏱</span>
              Review timing data
              {unresolvedTimingCount > 0 && (
                <span
                  data-element="review-timings-badge"
                  className={css({
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minWidth: '1.125rem',
                    height: '1.125rem',
                    paddingX: '0.25rem',
                    borderRadius: '999px',
                    fontSize: '0.6875rem',
                    fontWeight: '700',
                    backgroundColor: isDark ? 'amber.500' : 'amber.400',
                    color: 'gray.900',
                  })}
                >
                  {unresolvedTimingCount}
                </span>
              )}
            </Link>
          )}
        </div>

        {/* Log Offline Practice button */}
        <div
          className={css({
            display: 'flex',
            justifyContent: 'center',
            marginBottom: '1rem',
          })}
        >
          <button
            type="button"
            data-action="log-offline-practice"
            onClick={() => setShowOfflineModal(true)}
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              px: 4,
              py: 2,
              bg: isDark ? 'gray.700' : 'white',
              color: isDark ? 'gray.100' : 'gray.700',
              border: '1px solid',
              borderColor: isDark ? 'gray.600' : 'gray.300',
              borderRadius: 'md',
              fontSize: 'sm',
              fontWeight: 'medium',
              cursor: 'pointer',
              transition: 'all 0.15s',
              _hover: {
                bg: isDark ? 'gray.600' : 'gray.100',
                borderColor: isDark ? 'gray.500' : 'gray.400',
              },
            })}
          >
            <span>📷</span>
            Log Offline Practice
          </button>
        </div>

        <VirtualizedSessionList
          studentId={studentId}
          isDark={isDark}
          height={400}
          activeSession={activeSession}
          onOpenActiveSession={onOpenActiveSession}
        />
      </div>

      {/* Offline Session Modal */}
      <OfflineSessionModal
        playerId={studentId}
        isOpen={showOfflineModal}
        onClose={() => setShowOfflineModal(false)}
        onComplete={handleOfflineComplete}
      />
    </div>
  )
}

// ============================================================================
// Observers Tab Component
// ============================================================================

interface ObservationStatsResponse {
  totalShares: number
  totalViews: number
  activeShareCount: number
  subscriberCount: number
  isParent: boolean
  sessions: {
    sessionId: string
    startedAt: string
    completedAt: string | null
    totalViews: number
    shares: {
      token: string
      url: string
      status: 'active' | 'expired' | 'revoked'
      viewCount: number
      lastViewedAt: string | null
      createdAt: string
      expiresAt: string
    }[]
  }[]
}

function ObserversTab({ studentId, isDark }: { studentId: string; isDark: boolean }) {
  const queryClient = useQueryClient()
  const [copiedToken, setCopiedToken] = useState<string | null>(null)
  const [revokingToken, setRevokingToken] = useState<string | null>(null)

  const {
    data: stats,
    isLoading,
    error,
  } = useQuery<ObservationStatsResponse>({
    queryKey: playerKeys.observationStats(studentId),
    queryFn: async () => {
      const res = await api(`players/${studentId}/observation-stats`)
      if (!res.ok) throw new Error('Failed to fetch observation stats')
      return res.json()
    },
  })

  const handleCopyLink = useCallback(async (url: string, token: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedToken(token)
      setTimeout(() => setCopiedToken(null), 2000)
    } catch {
      // Fallback: select text
    }
  }, [])

  const handleRevoke = useCallback(
    async (sessionId: string, token: string) => {
      setRevokingToken(token)
      try {
        const res = await api(`sessions/${sessionId}/share?token=${token}`, { method: 'DELETE' })
        if (!res.ok) throw new Error('Failed to revoke')
        queryClient.invalidateQueries({ queryKey: playerKeys.observationStats(studentId) })
      } catch (err) {
        console.error('Failed to revoke share:', err)
      } finally {
        setRevokingToken(null)
      }
    },
    [queryClient, studentId]
  )

  const cardStyle = css({
    padding: { base: '1rem', sm: '1.5rem' },
    borderRadius: '12px',
    backgroundColor: isDark ? 'gray.800' : 'gray.50',
    marginBottom: '1rem',
  })

  const headingStyle = css({
    fontSize: { base: '1.125rem', sm: '1.25rem' },
    fontWeight: 'bold',
    color: isDark ? 'gray.100' : 'gray.900',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginBottom: '1rem',
  })

  if (isLoading) {
    return (
      <div data-tab-content="observers">
        <div className={cardStyle}>
          <p
            className={css({
              color: isDark ? 'gray.400' : 'gray.500',
              textAlign: 'center',
              padding: '2rem 0',
            })}
          >
            Loading observation stats...
          </p>
        </div>
      </div>
    )
  }

  if (error || !stats) {
    return (
      <div data-tab-content="observers">
        <div className={cardStyle}>
          <p className={css({ color: 'red.400', textAlign: 'center', padding: '2rem 0' })}>
            Failed to load observation stats.
          </p>
        </div>
      </div>
    )
  }

  const activeShares: {
    sessionId: string
    share: ObservationStatsResponse['sessions'][0]['shares'][0]
  }[] = []
  for (const session of stats.sessions) {
    for (const share of session.shares) {
      if (share.status === 'active') {
        activeShares.push({ sessionId: session.sessionId, share })
      }
    }
  }

  return (
    <div data-tab-content="observers">
      {/* Summary Card */}
      <div className={cardStyle}>
        <h2 className={headingStyle}>
          <span>👁️</span> Observation Summary
        </h2>
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: { base: '1fr', sm: 'repeat(3, 1fr)' },
            gap: '1rem',
          })}
        >
          {[
            { label: 'Share Links (all time)', value: stats.totalShares },
            { label: 'Total Views', value: stats.totalViews },
            { label: 'Active Subscribers', value: stats.subscriberCount },
          ].map((stat) => (
            <div
              key={stat.label}
              className={css({
                padding: '1rem',
                borderRadius: '8px',
                backgroundColor: isDark ? 'gray.700' : 'white',
                textAlign: 'center',
              })}
            >
              <div
                className={css({
                  fontSize: '1.75rem',
                  fontWeight: 'bold',
                  color: isDark ? 'gray.100' : 'gray.900',
                })}
              >
                {stat.value}
              </div>
              <div
                className={css({
                  fontSize: '0.8125rem',
                  color: isDark ? 'gray.400' : 'gray.500',
                  marginTop: '0.25rem',
                })}
              >
                {stat.label}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Active Share Links Card */}
      <div className={cardStyle}>
        <h2 className={headingStyle}>
          <span>🔗</span> Active Share Links
        </h2>
        {activeShares.length === 0 ? (
          <p
            className={css({
              color: isDark ? 'gray.400' : 'gray.500',
              fontStyle: 'italic',
              textAlign: 'center',
              padding: '1.5rem 0',
            })}
          >
            No active share links right now
          </p>
        ) : (
          <div className={css({ display: 'flex', flexDirection: 'column', gap: '0.75rem' })}>
            {activeShares.map(({ sessionId, share }) => {
              const expiresAt = new Date(share.expiresAt)
              const msRemaining = expiresAt.getTime() - Date.now()
              const minsRemaining = Math.max(0, Math.round(msRemaining / 60000))
              const timeLabel =
                minsRemaining >= 60
                  ? `${Math.round(minsRemaining / 60)}h ${minsRemaining % 60}m remaining`
                  : `${minsRemaining}m remaining`

              return (
                <div
                  key={share.token}
                  data-element="active-share-row"
                  className={css({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    padding: '0.75rem 1rem',
                    borderRadius: '8px',
                    backgroundColor: isDark ? 'gray.700' : 'white',
                    flexWrap: 'wrap',
                  })}
                >
                  <span
                    className={css({
                      fontFamily: 'monospace',
                      fontSize: '0.875rem',
                      color: isDark ? 'gray.300' : 'gray.700',
                    })}
                  >
                    ...{share.token.slice(-6)}
                  </span>
                  <span
                    className={css({
                      fontSize: '0.75rem',
                      color: isDark ? 'gray.400' : 'gray.500',
                    })}
                  >
                    {timeLabel}
                  </span>
                  <span
                    className={css({
                      fontSize: '0.75rem',
                      color: isDark ? 'gray.400' : 'gray.500',
                    })}
                  >
                    {share.viewCount} view{share.viewCount !== 1 ? 's' : ''}
                  </span>
                  <div className={css({ marginLeft: 'auto', display: 'flex', gap: '0.5rem' })}>
                    <button
                      type="button"
                      data-action="copy-share-link"
                      onClick={() => handleCopyLink(share.url, share.token)}
                      className={css({
                        padding: '0.375rem 0.75rem',
                        fontSize: '0.75rem',
                        borderRadius: '6px',
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: isDark ? 'gray.600' : 'gray.200',
                        color: isDark ? 'gray.100' : 'gray.700',
                        _hover: { backgroundColor: isDark ? 'gray.500' : 'gray.300' },
                      })}
                    >
                      {copiedToken === share.token ? 'Copied!' : 'Copy Link'}
                    </button>
                    {stats.isParent && (
                      <button
                        type="button"
                        data-action="revoke-share"
                        disabled={revokingToken === share.token}
                        onClick={() => handleRevoke(sessionId, share.token)}
                        className={css({
                          padding: '0.375rem 0.75rem',
                          fontSize: '0.75rem',
                          borderRadius: '6px',
                          border: 'none',
                          cursor: 'pointer',
                          backgroundColor: 'red.600',
                          color: 'white',
                          opacity: revokingToken === share.token ? 0.6 : 1,
                          _hover: { backgroundColor: 'red.700' },
                        })}
                      >
                        {revokingToken === share.token ? 'Revoking...' : 'Revoke'}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Recent Sessions Card */}
      <div className={cardStyle}>
        <h2 className={headingStyle}>
          <span>📋</span> Recent Sessions with Shares
        </h2>
        {stats.sessions.length === 0 ? (
          <p
            className={css({
              color: isDark ? 'gray.400' : 'gray.500',
              fontStyle: 'italic',
              textAlign: 'center',
              padding: '1.5rem 0',
            })}
          >
            No sessions with share links yet
          </p>
        ) : (
          <div className={css({ display: 'flex', flexDirection: 'column', gap: '0.5rem' })}>
            {stats.sessions.map((session) => (
              <details
                key={session.sessionId}
                data-element="session-share-details"
                className={css({
                  borderRadius: '8px',
                  backgroundColor: isDark ? 'gray.700' : 'white',
                  overflow: 'hidden',
                })}
              >
                <summary
                  className={css({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '1rem',
                    padding: '0.75rem 1rem',
                    cursor: 'pointer',
                    fontSize: '0.875rem',
                    color: isDark ? 'gray.200' : 'gray.800',
                    _hover: { backgroundColor: isDark ? 'gray.650' : 'gray.100' },
                  })}
                >
                  <span>{new Date(session.startedAt).toLocaleDateString()}</span>
                  <span
                    className={css({
                      fontSize: '0.75rem',
                      color: isDark ? 'gray.400' : 'gray.500',
                    })}
                  >
                    {session.shares.length} share{session.shares.length !== 1 ? 's' : ''}
                  </span>
                  <span
                    className={css({
                      fontSize: '0.75rem',
                      color: isDark ? 'gray.400' : 'gray.500',
                      marginLeft: 'auto',
                    })}
                  >
                    {session.totalViews} view{session.totalViews !== 1 ? 's' : ''}
                  </span>
                </summary>
                <div className={css({ padding: '0 1rem 0.75rem' })}>
                  {session.shares.map((share) => (
                    <div
                      key={share.token}
                      className={css({
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        padding: '0.5rem 0',
                        fontSize: '0.8125rem',
                        borderTop: `1px solid ${isDark ? '#374151' : '#e5e7eb'}`,
                        flexWrap: 'wrap',
                      })}
                    >
                      <span
                        className={css({
                          fontFamily: 'monospace',
                          color: isDark ? 'gray.300' : 'gray.600',
                        })}
                      >
                        ...{share.token.slice(-6)}
                      </span>
                      <span
                        className={css({
                          fontSize: '0.6875rem',
                          padding: '0.125rem 0.5rem',
                          borderRadius: '999px',
                          backgroundColor:
                            share.status === 'active'
                              ? isDark
                                ? 'green.900'
                                : 'green.100'
                              : share.status === 'revoked'
                                ? isDark
                                  ? 'red.900'
                                  : 'red.100'
                                : isDark
                                  ? 'gray.600'
                                  : 'gray.200',
                          color:
                            share.status === 'active'
                              ? isDark
                                ? 'green.300'
                                : 'green.700'
                              : share.status === 'revoked'
                                ? isDark
                                  ? 'red.300'
                                  : 'red.700'
                                : isDark
                                  ? 'gray.300'
                                  : 'gray.600',
                        })}
                      >
                        {share.status}
                      </span>
                      <span
                        className={css({
                          color: isDark ? 'gray.400' : 'gray.500',
                          fontSize: '0.75rem',
                        })}
                      >
                        {share.viewCount} view{share.viewCount !== 1 ? 's' : ''}
                      </span>
                      {share.lastViewedAt && (
                        <span
                          className={css({
                            color: isDark ? 'gray.500' : 'gray.400',
                            fontSize: '0.6875rem',
                          })}
                        >
                          last viewed {new Date(share.lastViewedAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function NotesTab({
  isDark,
  notes,
  studentName,
  playerId,
  onNotesSaved,
}: {
  isDark: boolean
  notes: string | null
  studentName: string
  playerId: string
  onNotesSaved: (notes: string) => void
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [editedNotes, setEditedNotes] = useState(notes ?? '')
  const [isSaving, setIsSaving] = useState(false)

  const handleStartEditing = useCallback(() => {
    setEditedNotes(notes ?? '')
    setIsEditing(true)
  }, [notes])

  const handleCancel = useCallback(() => {
    setEditedNotes(notes ?? '')
    setIsEditing(false)
  }, [notes])

  const handleSave = useCallback(async () => {
    setIsSaving(true)
    try {
      const response = await fetch(`/api/players/${playerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: editedNotes || null }),
      })
      if (!response.ok) throw new Error('Failed to save notes')
      onNotesSaved(editedNotes)
      setIsEditing(false)
    } catch (error) {
      console.error('Failed to save notes:', error)
    } finally {
      setIsSaving(false)
    }
  }, [playerId, editedNotes, onNotesSaved])

  return (
    <div data-tab-content="notes">
      <div
        className={css({
          padding: { base: '1rem', sm: '1.5rem' },
          borderRadius: '12px',
          backgroundColor: isDark ? 'gray.800' : 'gray.50',
        })}
      >
        <div
          className={css({
            display: 'flex',
            flexDirection: { base: 'column', sm: 'row' },
            justifyContent: 'space-between',
            alignItems: { base: 'stretch', sm: 'center' },
            gap: { base: '0.75rem', sm: '1rem' },
            marginBottom: '1rem',
          })}
        >
          <h2
            className={css({
              fontSize: { base: '1.125rem', sm: '1.25rem' },
              fontWeight: 'bold',
              color: isDark ? 'gray.100' : 'gray.900',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
            })}
          >
            <span>📝</span> Notes for {studentName}
          </h2>
          {!isEditing && (
            <button
              type="button"
              data-action="edit-notes"
              onClick={handleStartEditing}
              className={css({
                padding: '0.5rem 1rem',
                borderRadius: '8px',
                backgroundColor: isDark ? 'blue.900' : 'blue.100',
                color: isDark ? 'blue.200' : 'blue.700',
                fontSize: '0.875rem',
                fontWeight: 'medium',
                border: '1px solid',
                borderColor: isDark ? 'blue.700' : 'blue.300',
                cursor: 'pointer',
                _hover: { backgroundColor: isDark ? 'blue.800' : 'blue.200' },
              })}
            >
              {notes ? 'Edit Notes' : 'Add Notes'}
            </button>
          )}
        </div>

        {isEditing ? (
          <div
            className={css({
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            })}
          >
            <textarea
              data-element="notes-editor"
              value={editedNotes}
              onChange={(e) => setEditedNotes(e.target.value)}
              placeholder="Add notes about this student... observations, reminders, learning preferences, etc."
              className={css({
                width: '100%',
                minHeight: '200px',
                padding: '1rem',
                borderRadius: '8px',
                border: '2px solid',
                borderColor: isDark ? 'gray.600' : 'gray.300',
                backgroundColor: isDark ? 'gray.700' : 'white',
                color: isDark ? 'gray.100' : 'gray.900',
                fontSize: '0.9375rem',
                lineHeight: '1.6',
                resize: 'vertical',
                fontFamily: 'inherit',
                _focus: {
                  outline: 'none',
                  borderColor: 'blue.500',
                },
                _placeholder: {
                  color: isDark ? 'gray.500' : 'gray.400',
                },
              })}
            />
            <div
              className={css({
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.75rem',
              })}
            >
              <button
                type="button"
                data-action="cancel-notes"
                onClick={handleCancel}
                disabled={isSaving}
                className={css({
                  padding: '0.625rem 1.25rem',
                  borderRadius: '8px',
                  backgroundColor: isDark ? 'gray.700' : 'gray.200',
                  color: isDark ? 'gray.300' : 'gray.700',
                  fontSize: '0.875rem',
                  fontWeight: 'medium',
                  border: 'none',
                  cursor: 'pointer',
                  _hover: { backgroundColor: isDark ? 'gray.600' : 'gray.300' },
                  _disabled: { opacity: 0.5, cursor: 'not-allowed' },
                })}
              >
                Cancel
              </button>
              <button
                type="button"
                data-action="save-notes"
                onClick={handleSave}
                disabled={isSaving}
                className={css({
                  padding: '0.625rem 1.25rem',
                  borderRadius: '8px',
                  backgroundColor: isDark ? 'green.700' : 'green.500',
                  color: 'white',
                  fontSize: '0.875rem',
                  fontWeight: 'medium',
                  border: 'none',
                  cursor: 'pointer',
                  _hover: {
                    backgroundColor: isDark ? 'green.600' : 'green.600',
                  },
                  _disabled: { opacity: 0.5, cursor: 'not-allowed' },
                })}
              >
                {isSaving ? 'Saving...' : 'Save Notes'}
              </button>
            </div>
          </div>
        ) : notes ? (
          <div
            data-element="notes-display"
            className={css({
              padding: '1rem',
              borderRadius: '8px',
              backgroundColor: isDark ? 'gray.700' : 'white',
              border: '1px solid',
              borderColor: isDark ? 'gray.600' : 'gray.200',
              whiteSpace: 'pre-wrap',
              fontSize: '0.9375rem',
              lineHeight: '1.6',
              color: isDark ? 'gray.200' : 'gray.700',
            })}
          >
            {notes}
          </div>
        ) : (
          <div
            data-element="notes-empty"
            className={css({
              padding: '2rem',
              textAlign: 'center',
              color: isDark ? 'gray.500' : 'gray.400',
              fontStyle: 'italic',
            })}
          >
            No notes yet. Click "Add Notes" to add observations about this student.
          </div>
        )}
      </div>
    </div>
  )
}

// ============================================================================
// Banner Action Helper
// ============================================================================

interface BannerActionRegistrarProps {
  onAction: () => void
  onDefer: () => void
  onResume: () => void
  onStartFresh: () => void
}

/**
 * Helper component that registers the banner action callbacks.
 * Must be used inside SessionModeBannerProvider.
 */
function BannerActionRegistrar({
  onAction,
  onDefer,
  onResume,
  onStartFresh,
}: BannerActionRegistrarProps) {
  const { setOnAction, setOnDefer, setOnResume, setOnStartFresh } = useSessionModeBanner()

  useEffect(() => {
    setOnAction(onAction)
  }, [onAction, setOnAction])

  useEffect(() => {
    setOnDefer(onDefer)
  }, [onDefer, setOnDefer])

  useEffect(() => {
    setOnResume(onResume)
  }, [onResume, setOnResume])

  useEffect(() => {
    setOnStartFresh(onStartFresh)
  }, [onStartFresh, setOnStartFresh])

  return null
}

// ============================================================================
// Main Component
// ============================================================================

export function DashboardClient({
  studentId,
  player,
  curriculum,
  skills,
  recentSessions,
  activeSession: initialActiveSession,
  currentPracticingSkillIds,
  problemHistory,
  paceAssessment: paceAssessmentProp,
  initialTab = 'overview',
  userId,
  initialSessionMode,
}: DashboardClientProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  // Get teacher's classroom for entry prompts and session observer
  const { data: myClassroom } = useMyClassroom()
  const teacherClassroomId = myClassroom?.id ?? null

  // Get student's enrolled classrooms for scoreboard
  const { data: enrolledClassrooms } = useEnrolledClassrooms(studentId)
  // Use the first enrolled classroom for the scoreboard (student may be in multiple)
  const studentClassroomId = enrolledClassrooms?.[0]?.id ?? null

  // React Query: Use server props as initial data, get live updates from cache
  const { data: activeSession } = useActiveSessionPlan(studentId, initialActiveSession)

  // React Query: Skills data with SSR props as initial data
  // This ensures mutations that invalidate the cache will trigger re-renders
  const { data: skillsQueryData } = useQuery({
    queryKey: curriculumKeys.detail(studentId),
    queryFn: async () => {
      const response = await api(`curriculum/${studentId}`)
      if (!response.ok) throw new Error('Failed to fetch curriculum')
      return response.json()
    },
    // Seed with the SSR props so there's no layout shift on mount; the curriculum
    // GET embeds `paceAssessment` (#157), so a mutation that invalidates this key
    // refreshes both skills AND the pace estimate / TimingDataNotice live.
    initialData: { skills, paceAssessment: paceAssessmentProp },
    staleTime: 0, // Always refetch when invalidated
  })

  // Use skills from React Query cache (falls back to SSR prop structure)
  const liveSkills: PlayerSkillMastery[] = skillsQueryData?.skills ?? skills

  // Read the pace assessment from the SAME live query so #158 timing repairs
  // (which invalidate curriculumKeys.detail) visibly recover the estimate here.
  // SSR prop is the placeholder/fallback to avoid a flash of empty state.
  const paceAssessment: PaceAssessment = skillsQueryData?.paceAssessment ?? paceAssessmentProp

  // React Query mutations
  const setSkillLevelsMutation = useSetSkillLevels()

  // Session mode - single source of truth for session planning decisions
  // Server pre-computes this to avoid a client-side waterfall
  const { data: sessionModeData, isLoading: isLoadingSessionMode } = useSessionMode(
    studentId,
    true,
    initialSessionMode
  )
  const sessionMode = sessionModeData?.sessionMode
  const comfortLevel = sessionModeData?.comfortLevel
  const comfortByMode = sessionModeData?.comfortByMode

  // Subscribe to player presence updates via WebSocket
  // This ensures the UI updates when teacher removes student from classroom
  usePlayerPresenceSocket(studentId)

  // Handle incoming page transition (from QuickLook modal)
  const { hasTransition, isRevealing, signalReady } = useIncomingTransition()

  // Signal ready when critical data is loaded
  // This triggers the overlay fade-out on the transition
  useEffect(() => {
    if (hasTransition && !isLoadingSessionMode) {
      // Small delay to ensure DOM is painted
      const timer = setTimeout(() => {
        signalReady()
      }, 100)
      return () => clearTimeout(timer)
    }
  }, [hasTransition, isLoadingSessionMode, signalReady])

  // Content opacity for cross-fade with transition overlay
  // Starts at 0 when transitioning, fades to 1 when revealing
  const shouldFadeIn = !hasTransition || isRevealing
  const contentOpacity = shouldFadeIn ? 1 : 0
  const contentTransition = isRevealing ? 'opacity 300ms ease-out' : 'none'

  // Debug logging
  useEffect(() => {
    console.log(
      '[DashboardClient] hasTransition:',
      hasTransition,
      'isRevealing:',
      isRevealing,
      'contentOpacity:',
      contentOpacity
    )
  }, [hasTransition, isRevealing, contentOpacity])

  // Tab state - sync with URL
  const [activeTab, setActiveTab] = useState<TabId>(initialTab)

  // Session observer state: the session being observed, kept while the modal
  // is open so the ended view stays up after the active session clears (Phase 4c)
  const [observedSessionId, setObservedSessionId] = useState<string | null>(null)
  const isObserving = observedSessionId !== null
  const setIsObserving = useCallback(
    (open: boolean) => setObservedSessionId(open ? (activeSession?.id ?? null) : null),
    [activeSession?.id]
  )

  // Handle session observation from PracticeSubNav action menu
  const handleObserveSession = useCallback(
    (sessionId: string) => {
      // We're already on this student's page, just open the observer modal
      if (activeSession?.id === sessionId) {
        setObservedSessionId(sessionId)
      }
    },
    [activeSession?.id]
  )

  const handleTabChange = useCallback(
    (tab: TabId) => {
      setActiveTab(tab)
      const params = new URLSearchParams(searchParams.toString())
      if (tab === 'overview') {
        params.delete('tab')
      } else {
        params.set('tab', tab)
      }
      router.replace(
        `/practice/${studentId}/dashboard${params.toString() ? `?${params.toString()}` : ''}`,
        { scroll: false }
      )
    },
    [router, studentId, searchParams]
  )

  // Modal states
  const [showStartPracticeModal, setShowStartPracticeModal] = useState(false)
  const [startFresh, setStartFresh] = useState(false)
  const [showManualSkillModal, setShowManualSkillModal] = useState(false)

  // Follow ?tab= when it changes under a mounted page (deep links such as
  // "See what's needed" → ?tab=skills#number-sentences arrive client-side).
  const tabParam = searchParams.get('tab')
  useEffect(() => {
    setActiveTab(isTabId(tabParam) ? tabParam : 'overview')
  }, [tabParam])

  // Auto-open start practice modal if startPractice query param is set
  useEffect(() => {
    if (searchParams.get('startPractice') === 'true') {
      setShowStartPracticeModal(true)
      // Remove the param from URL to prevent re-triggering
      const params = new URLSearchParams(searchParams.toString())
      params.delete('startPractice')
      const newUrl = params.toString()
        ? `/practice/${studentId}/dashboard?${params.toString()}`
        : `/practice/${studentId}/dashboard`
      router.replace(newUrl, { scroll: false })
    }
  }, [searchParams, router, studentId])

  // Notes state (local, updated when saved)
  const [currentNotes, setCurrentNotes] = useState<string | null>(player.notes ?? null)

  // Build student object
  const selectedStudent: StudentWithProgress = {
    id: player.id,
    name: player.name,
    emoji: player.emoji,
    color: player.color,
    createdAt: player.createdAt,
  }

  // Build current phase info (deprecated - use skillHealth instead)
  const currentPhase = curriculum
    ? getPhaseInfo(curriculum.currentPhaseId)
    : getPhaseInfo('L1.add.+1.direct')
  if (liveSkills.length > 0) {
    const phaseSkills = liveSkills.filter((s) => currentPhase.skillsToMaster.includes(s.skillId))
    // Use BKT classification for "mastered" count
    currentPhase.masteredSkills = phaseSkills.filter((s) => {
      const bkt = bktResultsMap.get(s.skillId)
      return isActive(s.practiceLevel) && bkt?.masteryClassification === 'strong'
    }).length
    currentPhase.totalSkills = currentPhase.skillsToMaster.length
  }

  // Derive practicing skill IDs from live skills data (reactive to mutations)
  const livePracticingSkillIds = useMemo(
    () => liveSkills.filter((s) => isActive(s.practiceLevel)).map((s) => s.skillId),
    [liveSkills]
  )

  // Compute BKT results for skill changes calculation
  const bktResultsMap = useMemo(() => {
    const result = computeBktFromHistory(problemHistory, {
      confidenceThreshold: 0.5,
      applyDecay: false,
    })
    const map = new Map<string, SkillBktResult>()
    for (const skill of result.skills) {
      map.set(skill.skillId, skill)
    }
    return map
  }, [problemHistory])

  // Process skills with BKT classification for skill health
  const processedSkillsForHealth = useMemo(
    () => processSkills(liveSkills, problemHistory, bktResultsMap),
    [liveSkills, problemHistory, bktResultsMap]
  )

  // Compute skill health summary from session mode + BKT
  const skillHealth = useMemo(() => {
    if (!sessionMode) return undefined
    const practicingSkills = processedSkillsForHealth.filter((s) => isActive(s.practiceLevel))
    return computeSkillHealthSummary(sessionMode, practicingSkills)
  }, [sessionMode, processedSkillsForHealth])

  // Build active session state for the banner
  const activeSessionState: ActiveSessionState | null = useMemo(() => {
    if (!activeSession) return null

    const sessionSkillIds = activeSession.masteredSkillIds || []

    // Compute skill changes
    const skillChanges = computeSkillChanges(sessionSkillIds, livePracticingSkillIds, bktResultsMap)

    // Determine last activity - use the last result's timestamp if available
    const lastResult = activeSession.results[activeSession.results.length - 1]
    const lastActivityAt = lastResult
      ? new Date(lastResult.timestamp || activeSession.startedAt || activeSession.createdAt)
      : activeSession.startedAt
        ? new Date(activeSession.startedAt)
        : null

    return {
      id: activeSession.id,
      completedCount: countedTries(activeSession.results).length,
      totalCount: activeSession.summary.totalProblemCount,
      createdAt: new Date(activeSession.createdAt),
      startedAt: activeSession.startedAt ? new Date(activeSession.startedAt) : null,
      lastActivityAt,
      focusDescription: activeSession.summary?.focusDescription ?? 'Practice session',
      sessionSkillIds,
      skillChanges,
    }
  }, [activeSession, livePracticingSkillIds, bktResultsMap])

  // Robust, outlier-aware pace estimate from the single producer (#157) — replaces
  // the old poisoned raw-mean over recentSessions.totalTimeMs. Already excludes
  // Tier-1 samples, winsorizes Tier-2, and clamps to the sanity band.
  const avgSecondsPerProblem = paceAssessment.avgSecondsPerProblem

  // Handlers
  const handleStartPractice = useCallback(() => {
    setStartFresh(false)
    setShowStartPracticeModal(true)
  }, [])
  const handleStartFresh = useCallback(() => {
    setStartFresh(true)
    setShowStartPracticeModal(true)
  }, [])

  const deferMutation = useDeferProgression(studentId)
  const handleDeferProgression = useCallback(() => {
    // Defer the next skill if progression mode, or deferred progression on maintenance
    const mode = sessionMode
    if (!mode) return
    if (mode.type === 'progression') {
      deferMutation.mutate(mode.nextSkill.skillId)
    } else if (mode.type === 'maintenance' && mode.deferredProgression) {
      deferMutation.mutate(mode.deferredProgression.nextSkill.skillId)
    }
  }, [sessionMode, deferMutation])

  const handleResumeSession = useCallback(
    () => router.push(`/practice/${studentId}`),
    [studentId, router]
  )

  const handleSaveManualSkills = useCallback(
    async (skillLevels: Record<string, PracticeLevel>): Promise<void> => {
      // Optimistic update in the mutation handles immediate UI feedback
      await setSkillLevelsMutation.mutateAsync({
        playerId: studentId,
        skillLevels,
      })
      setShowManualSkillModal(false)
    },
    [studentId, setSkillLevelsMutation]
  )

  return (
    <SessionModeBannerProvider
      sessionMode={sessionMode ?? null}
      isLoading={isLoadingSessionMode}
      activeSession={activeSessionState}
    >
      <BannerActionRegistrar
        onAction={handleStartPractice}
        onDefer={handleDeferProgression}
        onResume={handleResumeSession}
        onStartFresh={handleStartFresh}
      />
      {/* Single ProjectingBanner renders at provider level */}
      <ProjectingBanner />
      <PageWithNav>
        <PracticeSubNav
          student={selectedStudent}
          pageContext="dashboard"
          onObserveSession={handleObserveSession}
        />

        <GuestProgressBanner persistent />

        <PracticeErrorBoundary studentName={player.name}>
          <main
            data-component="practice-dashboard-page"
            style={{
              opacity: contentOpacity,
              transition: contentTransition,
            }}
            className={css({
              minHeight: '100vh',
              backgroundColor: isDark ? 'gray.900' : 'gray.50',
              padding: { base: '0.75rem', sm: '1rem', md: '1.5rem' },
            })}
          >
            <div className={css({ maxWidth: '900px', margin: '0 auto' })}>
              {/* Session mode banner - renders in-flow, projects to nav on scroll */}
              <ContentBannerSlot
                stickyOffset={STICKY_HEADER_OFFSET}
                className={css({ marginBottom: '1rem' })}
              />

              <TabNavigation activeTab={activeTab} onTabChange={handleTabChange} isDark={isDark} />

              {activeTab === 'overview' && (
                <OverviewTab
                  student={selectedStudent}
                  currentPhase={currentPhase}
                  skillHealth={skillHealth}
                  onStartPractice={handleStartPractice}
                  hasCompletedSessions={recentSessions.length > 0}
                />
              )}

              {activeTab === 'skills' && (
                <SkillsTab
                  skills={liveSkills}
                  problemHistory={problemHistory}
                  recentSessions={recentSessions}
                  isDark={isDark}
                  onManageSkills={() => setShowManualSkillModal(true)}
                  studentId={studentId}
                />
              )}

              {activeTab === 'history' && (
                <HistoryTab
                  isDark={isDark}
                  studentId={studentId}
                  activeSession={activeSession}
                  onOpenActiveSession={() => setIsObserving(true)}
                  flaggedTimingCount={paceAssessment.tier1Count + paceAssessment.tier2Count}
                  unresolvedTimingCount={paceAssessment.unresolvedCount}
                />
              )}

              {activeTab === 'scoreboard' && (
                <ScoreboardTab
                  studentId={studentId}
                  classroomId={studentClassroomId}
                  isDark={isDark}
                />
              )}

              {activeTab === 'notes' && (
                <NotesTab
                  isDark={isDark}
                  notes={currentNotes}
                  studentName={player.name}
                  playerId={player.id}
                  onNotesSaved={setCurrentNotes}
                />
              )}

              {activeTab === 'observers' && <ObserversTab studentId={studentId} isDark={isDark} />}

              {activeTab === 'relationships' && (
                <RelationshipsTab studentId={studentId} studentName={player.name} isDark={isDark} />
              )}
            </div>

            {/* Modals */}
            <ManualSkillSelector
              studentName={player.name}
              playerId={player.id}
              open={showManualSkillModal}
              onClose={() => setShowManualSkillModal(false)}
              onSave={handleSaveManualSkills}
              currentMasteredSkills={liveSkills
                .filter((s) => isActive(s.practiceLevel))
                .map((s) => s.skillId)}
              skillMasteryData={liveSkills}
              bktResultsMap={bktResultsMap}
            />
          </main>

          {showStartPracticeModal && sessionMode && (
            <StartPracticeModal
              studentId={studentId}
              studentName={player.name}
              focusDescription={sessionMode.focusDescription}
              sessionMode={sessionMode}
              comfortLevel={comfortLevel}
              comfortByMode={comfortByMode}
              avgSecondsPerProblem={avgSecondsPerProblem}
              paceAssessment={paceAssessment}
              existingPlan={activeSession}
              startFresh={startFresh}
              problemHistory={problemHistory}
              onClose={() => setShowStartPracticeModal(false)}
              onStarted={() => setShowStartPracticeModal(false)}
            />
          )}

          {/* Session Observer Modal: everything it shows comes from the session report */}
          {observedSessionId && (
            <SessionObserverModal
              isOpen={isObserving}
              onClose={() => setIsObserving(false)}
              session={{ sessionId: observedSessionId, playerId: studentId }}
              student={{
                name: player.name,
                emoji: player.emoji,
                color: player.color,
              }}
              observerId={userId}
              canShare={true}
              classroomId={teacherClassroomId ?? undefined}
            />
          )}
        </PracticeErrorBoundary>
      </PageWithNav>
    </SessionModeBannerProvider>
  )
}
