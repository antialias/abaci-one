/**
 * The start screen's plan edits and their save (practice-kinds A28.10 K6b
 * acceptance): each of the six edits saves once, 1 s after the tap, with the
 * plan and the `partWeights` projected from it; Start sends at once whatever
 * waits, and generates from the plan on screen.
 */

import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SESSION_PREFERENCES,
  type PlayerSessionPreferencesConfig,
} from '@/db/schema/player-session-preferences'
import type { PreferencesSave } from '@/hooks/usePlayerSessionPreferences'
import type { CurriculumPhase } from '@/lib/curriculum/definitions'
import type { OffersResponse } from '@/lib/curriculum/plan/offers'
import { weightsFromPlan } from '@/lib/curriculum/plan/practice-plan'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import { StartPracticeModalProvider, useStartPracticeModal } from '../../StartPracticeModalContext'
import { THREE_PART_OFFERS } from '../pictureFixtures'
import { useDebouncedSave } from '../useDebouncedSave'

const generate = vi.fn()

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: vi.fn(), invalidateQueries: vi.fn() }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useGenerateSessionPlan: () => ({
    mutateAsync: generate,
    isPending: false,
    error: null,
    reset: vi.fn(),
    progress: 0,
    progressMessage: null,
    plan: null,
    taskError: null,
  }),
  useApproveSessionPlan: () => ({ mutateAsync: vi.fn(), isPending: false, reset: vi.fn() }),
  useStartSessionPlan: () => ({ mutateAsync: vi.fn(), isPending: false, reset: vi.fn() }),
  useAbandonSession: () => ({ mutateAsync: vi.fn(), isPending: false, reset: vi.fn() }),
  ActiveSessionExistsClientError: class extends Error {
    existingPlan = null
  },
  NoSkillsEnabledClientError: class extends Error {},
  SessionLimitReachedError: class extends Error {},
  sessionPlanKeys: { active: (id: string) => ['session-plan', 'active', id] },
}))
vi.mock('@/lib/arcade/practice-approved-games', () => ({
  getPracticeApprovedGames: () => [
    { manifest: { name: 'game1', displayName: 'Game One', icon: '🎮' } },
    { manifest: { name: 'game2', displayName: 'Game Two', icon: '🎯' } },
  ],
}))
vi.mock('@/lib/curriculum/skill-tutorial-config', () => ({ getSkillTutorialConfig: () => null }))

const phase = {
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
} as CurriculumPhase

const sessionMode: SessionMode = {
  type: 'progression',
  nextSkill: { skillId: 's', displayName: 'S', pKnown: 0.8, hasMathSentence: true },
  tutorialRequired: false,
  phase,
  skipCount: 0,
  focusDescription: 'Test focus',
  canSkipTutorial: true,
}

const saved: PlayerSessionPreferencesConfig = {
  ...DEFAULT_SESSION_PREFERENCES,
  durationMinutes: 20,
  plan: THREE_PART_OFFERS.plan,
  gameBreakEnabledGames: ['game1', 'game2'],
}

/** The provider with the dialog's debounced save, as `StartPracticeModal` wires it. */
function setup(
  offers: OffersResponse = THREE_PART_OFFERS,
  prefs: PlayerSessionPreferencesConfig = saved
) {
  const save = vi.fn((_prefs: PreferencesSave, callbacks: { onSuccess: () => void }) =>
    callbacks.onSuccess()
  )
  let flush: () => void = () => {}
  // biome-ignore lint/correctness/noComponentHookFactories: a test wrapper closes over its overrides
  function Wrapper({ children }: { children: ReactNode }) {
    const debounced = useDebouncedSave<PreferencesSave>(save)
    flush = debounced.flush
    return (
      <StartPracticeModalProvider
        studentId="kid"
        studentName="Kid"
        focusDescription="Test focus"
        sessionMode={sessionMode}
        savedPreferences={prefs}
        onSavePreferences={debounced.schedule}
        offers={offers}
      >
        {children}
      </StartPracticeModalProvider>
    )
  }
  const hook = renderHook(() => useStartPracticeModal(), { wrapper: Wrapper })
  return { ...hook, save, flush: () => flush() }
}

function savedBody(save: ReturnType<typeof setup>['save']): PreferencesSave {
  expect(save).toHaveBeenCalledTimes(1)
  return save.mock.calls[0][0]
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-28T12:00:00Z'))
  generate.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('usePlanDraft: each edit saves once, 1 s after the tap', () => {
  const edits: [string, (ctx: ReturnType<typeof useStartPracticeModal>) => void][] = [
    ['± a minute', (c) => c.plan.moveMinute('arithmetic:linear', 1)],
    [
      'add a part',
      (c) => c.plan.addPart({ kind: 'flash', presentation: 'flash', startingMinutes: 2 }),
    ],
    ['remove a part', (c) => c.plan.removePart('arithmetic:visualization')],
    ['a game mark', (c) => c.plan.setGameAfter('arithmetic:abacus', false)],
    ["a part's settings", (c) => c.plan.setSettings('arithmetic:linear', { abacus: 'half' })],
  ]

  for (const [name, edit] of edits) {
    it(name, () => {
      const { result, save } = setup()
      act(() => edit(result.current))
      act(() => vi.advanceTimersByTime(999))
      expect(save).not.toHaveBeenCalled()
      act(() => vi.advanceTimersByTime(1))

      const body = savedBody(save)
      expect(body.plan).toEqual(result.current.plan.draft)
      expect(body.partWeights).toEqual(weightsFromPlan(result.current.plan.draft))
      act(() => vi.advanceTimersByTime(5000))
      expect(save).toHaveBeenCalledTimes(1)
    })
  }

  it('± moves one minute against the longest other part', () => {
    const { result } = setup()
    act(() => result.current.plan.moveMinute('arithmetic:linear', 1))
    expect(result.current.plan.draft.parts.map((p) => p.share)).toEqual([9, 5, 6])
  })

  it('removing a part puts its ready offer away for good', () => {
    const { result, save } = setup()
    act(() => result.current.plan.removePart('arithmetic:visualization'))
    act(() => vi.advanceTimersByTime(1000))
    expect(savedBody(save).offersPutAway).toEqual({
      'arithmetic:visualization:ready': { at: '2026-11-28T12:00:00.000Z', times: 2 },
    })
  })

  it('Not yet: the card goes and stays gone after the save; the save carries times 1, once', () => {
    const { result, save } = setup()
    expect(result.current.offer?.offer).toEqual({ type: 'ready', key: 'flash:flash' })
    act(() => result.current.plan.putAway({ type: 'ready', key: 'flash:flash' }))
    expect(result.current.offer).toBeNull()
    act(() => vi.advanceTimersByTime(1000))
    const body = savedBody(save)
    expect(body.offersPutAway).toEqual({
      'flash:flash:ready': { at: '2026-11-28T12:00:00.000Z', times: 1 },
    })
    expect(body.plan).toBeUndefined()
    // A second tap in the same visit counts nothing more
    act(() => result.current.plan.putAway({ type: 'ready', key: 'flash:flash' }))
    act(() => vi.advanceTimersByTime(5000))
    expect(save).toHaveBeenCalledTimes(1)
    expect(result.current.offer).toBeNull()
  })

  it('Not yet on an offer put away once before puts it away for good', () => {
    const { result, save } = setup(THREE_PART_OFFERS, {
      ...saved,
      offersPutAway: { 'flash:flash:ready': { at: '2026-11-01T00:00:00.000Z', times: 1 } },
    })
    act(() => result.current.plan.putAway({ type: 'ready', key: 'flash:flash' }))
    act(() => vi.advanceTimersByTime(1000))
    expect(savedBody(save).offersPutAway).toEqual({
      'flash:flash:ready': { at: '2026-11-28T12:00:00.000Z', times: 2 },
    })
  })

  it('a save of the length alone carries no plan and no put-away offers', () => {
    const { result, save } = setup()
    act(() => result.current.setDurationMinutes(15))
    act(() => vi.advanceTimersByTime(1000))
    const body = savedBody(save)
    expect(body.durationMinutes).toBe(15)
    expect(body).not.toHaveProperty('plan')
    expect(body).not.toHaveProperty('partWeights')
    expect(body).not.toHaveProperty('offersPutAway')
  })

  it('a save of the game breaks alone carries no plan and no put-away offers', () => {
    const { result, save } = setup()
    act(() => result.current.setGameBreakMinutes(3))
    act(() => vi.advanceTimersByTime(1000))
    const body = savedBody(save)
    expect(body.gameBreakMinutes).toBe(3)
    expect(body).not.toHaveProperty('plan')
    expect(body).not.toHaveProperty('offersPutAway')
  })

  it('after an edit, a later save of the length still carries the edited plan', () => {
    const { result, save } = setup()
    act(() => result.current.plan.setGameAfter('arithmetic:abacus', false))
    act(() => vi.advanceTimersByTime(1000))
    act(() => result.current.setDurationMinutes(15))
    act(() => vi.advanceTimersByTime(1000))
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1][0].plan).toEqual(result.current.plan.draft)
  })

  it('Add to plan answers the ready offer: the card goes', () => {
    const { result } = setup()
    act(() =>
      result.current.plan.addPart({ kind: 'flash', presentation: 'flash', startingMinutes: 2 })
    )
    expect(result.current.offer).toBeNull()
  })

  it('a level nudge is stored on the part, with when', () => {
    const { result, save } = setup()
    act(() =>
      result.current.plan.setSettings('arithmetic:linear', {
        abacus: 'automatic',
        level: { level: 4, at: '2026-11-28T12:00:00.000Z' },
      })
    )
    act(() => vi.advanceTimersByTime(1000))
    const linear = savedBody(save).plan?.parts.find((p) => p.presentation === 'linear')
    expect(linear?.settings).toEqual({
      abacus: 'automatic',
      level: { level: 4, at: '2026-11-28T12:00:00.000Z' },
    })
  })
})

describe('Start', () => {
  it('sends what waits at once', () => {
    const { result, save, flush } = setup()
    act(() => result.current.plan.setGameAfter('arithmetic:abacus', false))
    expect(save).not.toHaveBeenCalled()
    act(() => flush())
    expect(savedBody(save).plan?.parts[0].gameAfter).toBe(false)
  })

  it('generates from the plan on screen, not the old weights', async () => {
    const { result } = setup()
    act(() => result.current.plan.setSettings('arithmetic:linear', { abacus: 'half' }))
    await act(async () => {
      await result.current.handleStart()
    })
    expect(generate).toHaveBeenCalledTimes(1)
    const params = generate.mock.calls[0][0]
    expect(params.plan).toEqual(result.current.plan.draft)
    expect(params).not.toHaveProperty('enabledParts')
    expect(params).not.toHaveProperty('partTimeWeights')
  })
})
