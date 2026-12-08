import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import { DEFAULT_SESSION_PREFERENCES } from '@/db/schema/player-session-preferences'
import type { SessionPlan } from '@/db/schema/session-plans'
import { ActiveSessionExistsClientError } from '@/hooks/useSessionPlan'
import type { CurriculumPhase } from '@/lib/curriculum/definitions'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import { StartPracticeModalProvider, useStartPracticeModal } from '../StartPracticeModalContext'
import { fallbackOffers } from '../start-screen/plan-view'

// Controllable mock functions
const mockGenerateMutateAsync = vi.fn()
const mockApproveMutateAsync = vi.fn()
const mockStartMutateAsync = vi.fn()
const mockAbandonMutateAsync = vi.fn()
const mockRouterPush = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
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
    mutateAsync: mockGenerateMutateAsync,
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
    mutateAsync: mockApproveMutateAsync,
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useStartSessionPlan: () => ({
    mutateAsync: mockStartMutateAsync,
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
  useAbandonSession: () => ({
    mutateAsync: mockAbandonMutateAsync,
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
    { manifest: { name: 'game1', displayName: 'Game One', icon: 'G1' } },
    { manifest: { name: 'game2', displayName: 'Game Two', icon: 'G2' } },
  ],
}))

vi.mock('@/lib/curriculum/skill-tutorial-config', () => ({
  getSkillTutorialConfig: () => null,
}))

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

const savedPreferences = {
  ...DEFAULT_SESSION_PREFERENCES,
  gameBreakEnabledGames: ['game1', 'game2'],
}

/** The plan on screen: the saved preferences' plan (no /offers here) */
const planOnScreen = fallbackOffers(savedPreferences).plan

/** A session built from `plan` at 10 minutes, with its plan trace (A28.9) and its focus request (A57) */
function sessionFrom(
  plan: PracticePlan | null,
  focusId?: string,
  status: SessionPlan['status'] = 'draft'
): SessionPlan {
  return {
    id: 'existing-plan-id',
    targetDurationMinutes: 10,
    status,
    summary: plan
      ? {
          composition: {
            version: 1,
            plan,
            ...(focusId && { focusRequest: { id: focusId, skillId: 'x', parts: [] } }),
          },
        }
      : {},
  } as unknown as SessionPlan
}

/** A stored "Make it the focus" request, as the preferences GET returns it */
const focusOf = (id: string) => ({
  id,
  skillId: 'fiveComplements.3=5-2',
  requestedBy: 'u',
  requestedAt: '2026-06-01T12:00:00.000Z',
})

const existingPlan = sessionFrom(planOnScreen)

function createWrapper(
  overrides: { existingPlan?: SessionPlan | null; startFresh?: boolean; focusId?: string } = {}
) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <StartPracticeModalProvider
        studentId="test-student"
        studentName="Test Student"
        focusDescription="Test focus"
        sessionMode={defaultSessionMode}
        existingPlan={overrides.existingPlan ?? null}
        startFresh={overrides.startFresh ?? false}
        savedPreferences={
          overrides.focusId
            ? { ...savedPreferences, nextSessionFocus: focusOf(overrides.focusId) }
            : savedPreferences
        }
      >
        {children}
      </StartPracticeModalProvider>
    )
  }
}

describe('StartPracticeModalContext - Start Fresh', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reuses the session built from the plan on screen at this length', async () => {
    const { result } = renderHook(() => useStartPracticeModal(), {
      wrapper: createWrapper({ existingPlan }),
    })

    await act(async () => {
      await result.current.handleStart()
    })

    // Should approve and start the existing plan, not generate a new one
    expect(mockApproveMutateAsync).toHaveBeenCalledWith({
      playerId: 'test-student',
      planId: 'existing-plan-id',
    })
    expect(mockStartMutateAsync).toHaveBeenCalledWith({
      playerId: 'test-student',
      planId: 'existing-plan-id',
    })
    expect(mockGenerateMutateAsync).not.toHaveBeenCalled()
    expect(mockAbandonMutateAsync).not.toHaveBeenCalled()
  })

  it('should NOT reuse existing plan when startFresh is true', async () => {
    const { result } = renderHook(() => useStartPracticeModal(), {
      wrapper: createWrapper({ existingPlan, startFresh: true }),
    })

    await act(async () => {
      await result.current.handleStart()
    })

    // Should NOT approve/start the existing plan
    expect(mockApproveMutateAsync).not.toHaveBeenCalled()
    expect(mockStartMutateAsync).not.toHaveBeenCalled()
    // Should abandon the existing session and generate a new plan
    expect(mockAbandonMutateAsync).toHaveBeenCalledWith({
      playerId: 'test-student',
      planId: 'existing-plan-id',
    })
    expect(mockGenerateMutateAsync).toHaveBeenCalled()
  })

  it('should abandon existing session before generating when startFresh', async () => {
    const callOrder: string[] = []
    mockAbandonMutateAsync.mockImplementation(async () => {
      callOrder.push('abandon')
    })
    mockGenerateMutateAsync.mockImplementation(async () => {
      callOrder.push('generate')
      return 'task-id'
    })

    const { result } = renderHook(() => useStartPracticeModal(), {
      wrapper: createWrapper({ existingPlan, startFresh: true }),
    })

    await act(async () => {
      await result.current.handleStart()
    })

    // Abandon must happen before generate
    expect(callOrder).toEqual(['abandon', 'generate'])
  })

  it('should generate new plan without abandoning when no existing plan', async () => {
    const { result } = renderHook(() => useStartPracticeModal(), {
      wrapper: createWrapper({ existingPlan: null, startFresh: true }),
    })

    await act(async () => {
      await result.current.handleStart()
    })

    expect(mockAbandonMutateAsync).not.toHaveBeenCalled()
    expect(mockGenerateMutateAsync).toHaveBeenCalled()
  })

  it('should generate new plan when not starting fresh but duration differs', async () => {
    const differentDurationPlan = {
      ...existingPlan,
      targetDurationMinutes: 20, // different from default 10
    } as SessionPlan

    const { result } = renderHook(() => useStartPracticeModal(), {
      wrapper: createWrapper({ existingPlan: differentDurationPlan }),
    })

    await act(async () => {
      await result.current.handleStart()
    })

    // Duration doesn't match, so it should generate a new plan (not reuse)
    expect(mockApproveMutateAsync).not.toHaveBeenCalled()
    expect(mockGenerateMutateAsync).toHaveBeenCalled()
  })

  for (const [name, session] of [
    ['no plan trace (from before K6a-1)', sessionFrom(null)],
    [
      'a different plan',
      sessionFrom({ parts: planOnScreen.parts.map((p) => ({ ...p, gameAfter: !p.gameAfter })) }),
    ],
  ] as const) {
    it(`builds anew, abandoning the old one, when it has ${name}`, async () => {
      const callOrder: string[] = []
      mockAbandonMutateAsync.mockImplementation(async () => {
        callOrder.push('abandon')
      })
      mockGenerateMutateAsync.mockImplementation(async () => {
        callOrder.push('generate')
        return 'task-id'
      })
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({ existingPlan: session }),
      })
      await act(async () => {
        await result.current.handleStart()
      })
      expect(mockApproveMutateAsync).not.toHaveBeenCalled()
      expect(callOrder).toEqual(['abandon', 'generate'])
    })
  }

  describe('the focus request the screen read (A57)', () => {
    it('reuses a draft made with the same request', async () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({ existingPlan: sessionFrom(planOnScreen, 'f1'), focusId: 'f1' }),
      })
      await act(async () => {
        await result.current.handleStart()
      })
      expect(mockStartMutateAsync).toHaveBeenCalled()
      expect(mockGenerateMutateAsync).not.toHaveBeenCalled()
    })

    for (const [name, draftFocus, screenFocus] of [
      ['a draft made before the request', undefined, 'f1'],
      ['a draft made with an older request', 'f0', 'f1'],
      ['a draft made with a request since taken off', 'f1', undefined],
    ] as const) {
      it(`builds anew, abandoning ${name}`, async () => {
        const callOrder: string[] = []
        mockAbandonMutateAsync.mockImplementation(async () => {
          callOrder.push('abandon')
        })
        mockGenerateMutateAsync.mockImplementation(async () => {
          callOrder.push('generate')
          return 'task-id'
        })
        const { result } = renderHook(() => useStartPracticeModal(), {
          wrapper: createWrapper({
            existingPlan: sessionFrom(planOnScreen, draftFocus),
            focusId: screenFocus,
          }),
        })
        await act(async () => {
          await result.current.handleStart()
        })
        expect(mockApproveMutateAsync).not.toHaveBeenCalled()
        expect(callOrder).toEqual(['abandon', 'generate'])
      })
    }
  })

  describe('a started session is resumed whatever its focus record says (A57)', () => {
    /** Generation finds a plan the screen did not know (the server's 409) */
    const activeExists = (plan: SessionPlan) =>
      Object.assign(new ActiveSessionExistsClientError(plan), { existingPlan: plan })

    // The start cleared request f1; the grown-up opens the start screen mid-session
    for (const [name, focusId] of [
      ['made with a request its start used up', 'f1'],
      ['made with no request', undefined],
    ] as const) {
      it(`resumes an in-progress session ${name}, never abandoning it`, async () => {
        const { result } = renderHook(() => useStartPracticeModal(), {
          wrapper: createWrapper({
            existingPlan: sessionFrom(planOnScreen, focusId, 'in_progress'),
          }),
        })
        await act(async () => {
          await result.current.handleStart()
        })
        expect(mockAbandonMutateAsync).not.toHaveBeenCalled()
        expect(mockGenerateMutateAsync).not.toHaveBeenCalled()
        expect(mockStartMutateAsync).toHaveBeenCalled()
      })
    }

    it('builds anew an approved plan nobody started that ignores the request', async () => {
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({
          existingPlan: sessionFrom(planOnScreen, 'f1', 'approved'),
        }),
      })
      await act(async () => {
        await result.current.handleStart()
      })
      expect(mockAbandonMutateAsync).toHaveBeenCalled()
      expect(mockStartMutateAsync).not.toHaveBeenCalled()
    })

    it('when generation finds an in-progress session made with a used-up request, resumes it', async () => {
      const started = sessionFrom(planOnScreen, 'f1', 'in_progress')
      mockGenerateMutateAsync.mockRejectedValueOnce(activeExists(started))
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper(),
      })
      await act(async () => {
        await result.current.handleStart()
      })
      expect(mockAbandonMutateAsync).not.toHaveBeenCalled()
      expect(mockGenerateMutateAsync).toHaveBeenCalledTimes(1)
      expect(mockStartMutateAsync).toHaveBeenCalledWith({
        playerId: expect.anything(),
        planId: started.id,
      })
    })

    it('when generation finds a draft that ignores the request, abandons it and builds anew', async () => {
      const draft = sessionFrom(planOnScreen, 'f0')
      mockGenerateMutateAsync.mockRejectedValueOnce(activeExists(draft))
      const { result } = renderHook(() => useStartPracticeModal(), {
        wrapper: createWrapper({ focusId: 'f1' }),
      })
      await act(async () => {
        await result.current.handleStart()
      })
      expect(mockAbandonMutateAsync).toHaveBeenCalledWith({
        playerId: expect.anything(),
        planId: draft.id,
      })
      expect(mockGenerateMutateAsync).toHaveBeenCalledTimes(2)
      expect(mockStartMutateAsync).not.toHaveBeenCalled()
    })
  })
})
