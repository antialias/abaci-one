import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SESSION_PREFERENCES } from '@/db/schema/player-session-preferences'
import type { CurriculumPhase } from '@/lib/curriculum/definitions'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import {
  PURPOSE_TYPES,
  StartPracticeModalProvider,
  useStartPracticeModal,
} from '../StartPracticeModalContext'

// Mock hooks and dependencies
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}))

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
  }),
}))

vi.mock('@/hooks/useSessionPlan', () => ({
  useGenerateSessionPlan: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
    taskId: null,
    taskState: null,
    progress: 0,
    progressMessage: null,
    plan: null,
    isGenerating: false,
    isComplete: false,
    taskError: null,
  }),
  useApproveSessionPlan: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useStartSessionPlan: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useAbandonSession: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  ActiveSessionExistsClientError: class extends Error {
    existingPlan = null
  },
  NoSkillsEnabledClientError: class extends Error {},
  SessionLimitReachedError: class extends Error {},
  sessionPlanKeys: {
    active: (id: string) => ['session-plan', 'active', id],
  },
}))

vi.mock('@/lib/arcade/practice-approved-games', () => ({
  getPracticeApprovedGames: () => [
    { manifest: { name: 'game1', displayName: 'Game One', icon: '🎮' } },
    { manifest: { name: 'game2', displayName: 'Game Two', icon: '🎯' } },
  ],
}))

vi.mock('@/lib/curriculum/skill-tutorial-config', () => ({
  getSkillTutorialConfig: (skillId: string) =>
    skillId === 'skill-with-tutorial' ? { title: 'Test Tutorial', skillId } : null,
}))

// Mock curriculum phase for tests
const mockPhase: CurriculumPhase = {
  id: 'L1.add.+1.direct',
  levelId: 1,
  operation: 'addition',
  targetNumber: 1,
  usesFiveComplement: false,
  usesTenComplement: false,
  name: 'Direct +1',
  description: 'Learn direct addition of +1',
  primarySkillId: 'add-direct-1',
  order: 1,
}

// Default session mode for tests
const defaultSessionMode: SessionMode = {
  type: 'progression',
  nextSkill: {
    skillId: 'test-skill',
    displayName: 'Test Skill',
    pKnown: 0.8,
    hasMathSentence: true,
  },
  tutorialRequired: false,
  phase: mockPhase,
  skipCount: 0,
  focusDescription: 'Test focus',
  canSkipTutorial: true,
}

const remediationSessionMode: SessionMode = {
  type: 'remediation',
  weakSkills: [
    { skillId: 'weak1', displayName: 'Weak Skill 1', pKnown: 0.3, hasMathSentence: true },
    { skillId: 'weak2', displayName: 'Weak Skill 2', pKnown: 0.4, hasMathSentence: true },
  ],
  focusDescription: 'Strengthening weak skills',
}

interface WrapperProps {
  children: ReactNode
  sessionMode?: SessionMode
  secondsPerTerm?: number
}

function createWrapper(overrides: Partial<WrapperProps> = {}) {
  // biome-ignore lint/correctness/noComponentHookFactories: a test wrapper closes over its overrides
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <StartPracticeModalProvider
        studentId="test-student"
        studentName="Test Student"
        focusDescription="Test focus"
        sessionMode={overrides.sessionMode ?? defaultSessionMode}
        secondsPerTerm={overrides.secondsPerTerm}
        savedPreferences={{
          ...DEFAULT_SESSION_PREFERENCES,
          gameBreakEnabledGames: ['game1', 'game2'],
        }}
      >
        {children}
      </StartPracticeModalProvider>
    )
  }
}

describe('StartPracticeModalContext', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Initial State', () => {
    it('should provide default duration of 10 minutes', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.durationMinutes).toBe(10)
    })

    it('derives the plan from the default weights: Abacus and Visualize, 2 : 1', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      const keys = result.current.planView.parts.map((p) => p.key)
      expect(keys).toEqual(['arithmetic:abacus', 'arithmetic:visualization'])
      const [abacus, visualize] = result.current.planView.parts
      expect(abacus.minutes / visualize.minutes).toBeCloseTo(2)
      expect(result.current.arithmeticRunning).toEqual({
        abacus: true,
        visualization: true,
        linear: false,
      })
    })

    it('should initialize with game breaks enabled by default', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.gameBreakEnabled).toBe(true)
    })

    it('should initialize with expanded state as false', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.isExpanded).toBe(false)
    })

    it('should provide student info from props', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.studentId).toBe('test-student')
      expect(result.current.studentName).toBe('Test Student')
    })
  })

  describe('Duration Management', () => {
    it('should update duration minutes', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      act(() => {
        result.current.setDurationMinutes(15)
      })

      expect(result.current.durationMinutes).toBe(15)
    })

    it('should recalculate estimated problems when duration changes', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      const initialProblems = result.current.estimatedProblems

      act(() => {
        result.current.setDurationMinutes(20)
      })

      expect(result.current.estimatedProblems).toBeGreaterThan(initialProblems)
    })
  })

  describe('Plan edits (practice-kinds A28.11)', () => {
    it('moves a minute to a part from the longest other part', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })
      const before = result.current.planView.parts.map((p) => Math.round(p.minutes))
      expect(before).toEqual([7, 3])

      act(() => {
        result.current.plan.moveMinute('arithmetic:visualization', 1)
      })

      expect(result.current.planView.parts.map((p) => Math.round(p.minutes))).toEqual([6, 4])
    })

    it('takes a part out, keeping the last one', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      act(() => {
        result.current.plan.removePart('arithmetic:visualization')
      })

      expect(result.current.plan.draft.parts.map((p) => p.presentation)).toEqual(['abacus'])
      expect(result.current.planView.parts[0].minutes).toBe(10)
    })

    it('turns the game after a part on and off', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })
      const before = result.current.plan.draft.parts[0].gameAfter

      act(() => {
        result.current.plan.setGameAfter('arithmetic:abacus', !before)
      })

      expect(result.current.plan.draft.parts[0].gameAfter).toBe(!before)
    })
  })

  describe('Game Break Settings', () => {
    it('should toggle game break enabled', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.gameBreakEnabled).toBe(true)

      act(() => {
        result.current.setGameBreakEnabled(false)
      })

      expect(result.current.gameBreakEnabled).toBe(false)
    })

    it('should update game break minutes', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      act(() => {
        result.current.setGameBreakMinutes(5)
      })

      expect(result.current.gameBreakMinutes).toBe(5)
    })

    it('should update game break selection mode', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      act(() => {
        result.current.setGameBreakSelectionMode('kid-chooses')
      })

      expect(result.current.gameBreakSelectionMode).toBe('kid-chooses')
    })

    it('should update selected game', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      act(() => {
        result.current.setGameBreakSelectedGame('game1')
      })

      expect(result.current.gameBreakSelectedGame).toBe('game1')
    })

    it('should show game break settings only when 2+ parts enabled', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.showGameBreakSettings).toBe(true) // 2 parts enabled

      // Take Visualize out of the plan
      act(() => {
        result.current.plan.removePart('arithmetic:visualization')
      })

      expect(result.current.showGameBreakSettings).toBe(false) // only 1 part
    })
  })

  describe('Problem Length Preference', () => {
    it('should default to recommended', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.problemLengthPreference).toBe('recommended')
    })

    it('should update problem length preference', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      act(() => {
        result.current.setProblemLengthPreference('shorter')
      })

      expect(result.current.problemLengthPreference).toBe('shorter')
    })

    it('should affect avgTermsPerProblem when preference changes to longer', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      const initialAvg = result.current.avgTermsPerProblem

      act(() => {
        result.current.setProblemLengthPreference('longer')
      })

      expect(result.current.avgTermsPerProblem).toBeGreaterThan(initialAvg)
    })

    it('should decrease avgTermsPerProblem when preference changes to shorter', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      const initialAvg = result.current.avgTermsPerProblem

      act(() => {
        result.current.setProblemLengthPreference('shorter')
      })

      expect(result.current.avgTermsPerProblem).toBeLessThanOrEqual(initialAvg)
    })

    it('should expose comfortLevel from provider props', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      // Default comfort level is 0.3
      expect(result.current.comfortLevel).toBe(0.3)
    })
  })

  describe('Derived Values', () => {
    it('estimates the problems of the parts that run', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.estimatedProblems).toBeGreaterThan(0)
      expect(result.current.estimateProblemsAt(10)).toBe(result.current.estimatedProblems)
      expect(result.current.estimateProblemsAt(20)).toBeGreaterThan(
        result.current.estimatedProblems
      )
    })

    it('should provide practice approved games list', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.practiceApprovedGames).toHaveLength(2)
      expect(result.current.practiceApprovedGames[0].manifest.name).toBe('game1')
    })
  })

  describe('Tutorial Gate', () => {
    it('should not show tutorial gate for progression without tutorial', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({ sessionMode: defaultSessionMode }),
      })

      expect(result.current.showTutorialGate).toBe(false)
    })

    it('should show tutorial gate when tutorialRequired is true', () => {
      const sessionModeWithTutorial: SessionMode = {
        type: 'progression',
        nextSkill: {
          skillId: 'skill-with-tutorial',
          displayName: 'Skill With Tutorial',
          pKnown: 0.8,
          hasMathSentence: true,
        },
        tutorialRequired: true,
        phase: mockPhase,
        skipCount: 0,
        focusDescription: 'Learning new skill',
        canSkipTutorial: true,
      }

      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({ sessionMode: sessionModeWithTutorial }),
      })

      expect(result.current.showTutorialGate).toBe(true)
      expect(result.current.tutorialConfig).not.toBeNull()
    })

    it('should provide nextSkill for progression mode', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({ sessionMode: defaultSessionMode }),
      })

      expect(result.current.nextSkill).toEqual({
        skillId: 'test-skill',
        displayName: 'Test Skill',
        pKnown: 0.8,
        hasMathSentence: true,
      })
    })
  })

  describe('Remediation Mode', () => {
    it('should show remediation CTA for remediation mode with weak skills', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({ sessionMode: remediationSessionMode }),
      })

      expect(result.current.showRemediationCta).toBe(true)
    })

    it('should not show tutorial gate for remediation mode', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({ sessionMode: remediationSessionMode }),
      })

      expect(result.current.showTutorialGate).toBe(false)
    })

    it('should not have nextSkill for remediation mode', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({ sessionMode: remediationSessionMode }),
      })

      expect(result.current.nextSkill).toBeNull()
    })
  })

  describe('UI State', () => {
    it('should toggle expanded state', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.isExpanded).toBe(false)

      act(() => {
        result.current.setIsExpanded(true)
      })

      expect(result.current.isExpanded).toBe(true)
    })
  })

  describe('Error Handling', () => {
    it('should throw error when used outside provider', () => {
      // Suppress console.error for this test
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      expect(() => {
        renderHook(() => useStartPracticeModal())
      }).toThrow('useStartPracticeModal must be used within StartPracticeModalProvider')

      consoleSpy.mockRestore()
    })
  })

  describe('Purpose Weights', () => {
    it('should initialize with default purpose weights (focus=3, reinforce=1, review=1, challenge=1)', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.purposeWeights).toEqual({
        focus: 3,
        reinforce: 1,
        review: 1,
        challenge: 1,
      })
    })

    it('should cycle purpose weight: 1 → 2', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.purposeWeights.reinforce).toBe(1)

      act(() => {
        result.current.cyclePurposeWeight('reinforce')
      })

      expect(result.current.purposeWeights.reinforce).toBe(2)
    })

    it('should cycle purpose weight: 2 → 1', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      act(() => {
        result.current.cyclePurposeWeight('reinforce') // 1→2
      })
      act(() => {
        result.current.cyclePurposeWeight('reinforce') // 2→1
      })

      expect(result.current.purposeWeights.reinforce).toBe(1)
    })

    it('should cycle purpose weight: 0 → 1 (enable)', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      // Disable reinforce first
      act(() => {
        result.current.disablePurpose('reinforce')
      })
      expect(result.current.purposeWeights.reinforce).toBe(0)

      // Cycle: 0 → 1
      act(() => {
        result.current.cyclePurposeWeight('reinforce')
      })
      expect(result.current.purposeWeights.reinforce).toBe(1)
    })

    it('should no-op cycle when sole active purpose', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      // Disable all except focus
      act(() => {
        result.current.disablePurpose('reinforce')
      })
      act(() => {
        result.current.disablePurpose('review')
      })
      act(() => {
        result.current.disablePurpose('challenge')
      })

      expect(result.current.purposeWeights.focus).toBe(3)

      // Cycle should be a no-op (sole active)
      act(() => {
        result.current.cyclePurposeWeight('focus')
      })

      expect(result.current.purposeWeights.focus).toBe(3)
    })

    it('should disable a purpose via disablePurpose', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      act(() => {
        result.current.disablePurpose('challenge')
      })

      expect(result.current.purposeWeights.challenge).toBe(0)
    })

    it('should not allow disabling the last active purpose', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      // Disable all except focus
      act(() => {
        result.current.disablePurpose('reinforce')
      })
      act(() => {
        result.current.disablePurpose('review')
      })
      act(() => {
        result.current.disablePurpose('challenge')
      })

      // Try to disable focus — should be blocked
      act(() => {
        result.current.disablePurpose('focus')
      })

      expect(result.current.purposeWeights.focus).toBe(3)
    })

    it('should derive normalized purposeTimeWeights', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      // Default: {focus: 3, reinforce: 1, review: 1, challenge: 1} → total = 6
      const { purposeTimeWeights } = result.current
      expect(purposeTimeWeights.focus).toBeCloseTo(3 / 6)
      expect(purposeTimeWeights.reinforce).toBeCloseTo(1 / 6)
      expect(purposeTimeWeights.review).toBeCloseTo(1 / 6)
      expect(purposeTimeWeights.challenge).toBeCloseTo(1 / 6)
    })

    it('should update purposeTimeWeights when weights change', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      act(() => {
        result.current.disablePurpose('challenge')
      })

      // Now {focus: 3, reinforce: 1, review: 1, challenge: 0} → total = 5
      const { purposeTimeWeights } = result.current
      expect(purposeTimeWeights.focus).toBeCloseTo(3 / 5)
      expect(purposeTimeWeights.reinforce).toBeCloseTo(1 / 5)
      expect(purposeTimeWeights.review).toBeCloseTo(1 / 5)
      expect(purposeTimeWeights.challenge).toBeCloseTo(0)
    })
  })

  describe('PURPOSE_TYPES Constant', () => {
    it('should export PURPOSE_TYPES with correct structure', () => {
      expect(PURPOSE_TYPES).toHaveLength(4)
      expect(PURPOSE_TYPES[0]).toEqual({
        type: 'focus',
        emoji: '🎯',
        label: 'Focus',
        defaultWeight: 3,
      })
      expect(PURPOSE_TYPES[1]).toEqual({
        type: 'reinforce',
        emoji: '💪',
        label: 'Reinforce',
        defaultWeight: 1,
      })
      expect(PURPOSE_TYPES[2]).toEqual({
        type: 'review',
        emoji: '🔄',
        label: 'Review',
        defaultWeight: 1,
      })
      expect(PURPOSE_TYPES[3]).toEqual({
        type: 'challenge',
        emoji: '⭐',
        label: 'Challenge',
        defaultWeight: 1,
      })
    })
  })

  describe('Multi-Game Mode (default)', () => {
    it('should set hasSingleGame to false when multiple games available', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.hasSingleGame).toBe(false)
    })

    it('should set singleGame to null when multiple games available', () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })

      expect(result.current.singleGame).toBeNull()
    })
  })
})
