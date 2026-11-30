/**
 * `/offers` answered again while the start screen is open (a save of the
 * plan or of the kid's rods refetches it): every kind's standing and level
 * follow the new answer, the draft the grown-up has edited stays theirs, and
 * the offer card (frozen at first read) hides while its kind is locked.
 */
import { act, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { KindOffer, OffersResponse } from '@/lib/curriculum/plan/offers'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import { StartPracticeModalProvider, useStartPracticeModal } from '../StartPracticeModalContext'

type StartPracticeModalContextValue = ReturnType<typeof useStartPracticeModal>

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
    cancelQueries: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => {
  const mutation = () => ({ mutateAsync: vi.fn(), isPending: false, error: null, reset: vi.fn() })
  return {
    useGenerateSessionPlan: () => ({
      ...mutation(),
      taskId: null,
      taskState: null,
      progress: 0,
      progressMessage: null,
      plan: null,
      isGenerating: false,
      isComplete: false,
      taskError: null,
    }),
    useApproveSessionPlan: mutation,
    useStartSessionPlan: mutation,
    useAbandonSession: mutation,
    ActiveSessionExistsClientError: class extends Error {
      existingPlan = null
    },
    NoSkillsEnabledClientError: class extends Error {},
    SessionLimitReachedError: class extends Error {},
    sessionPlanKeys: { active: (id: string) => ['session-plan', 'active', id] },
  }
})
vi.mock('@/lib/arcade/practice-approved-games', () => ({ getPracticeApprovedGames: () => [] }))
vi.mock('@/lib/curriculum/skill-tutorial-config', () => ({ getSkillTutorialConfig: () => null }))

const sessionMode = {
  type: 'maintenance',
  focusDescription: 'Test focus',
  skillCount: 0,
} as unknown as SessionMode

const kind = (key: string, standing: KindOffer['standing']): KindOffer => {
  const [k, presentation] = key.split(':')
  return {
    key,
    kind: k,
    presentation,
    name: k,
    emoji: '✖️',
    family: 'abacus',
    sentence: 'A sentence.',
    inPlan: false,
    standing,
    level: null,
    startingMinutes: 3,
    hasSettings: false,
    secondsPerItem: null,
  } as KindOffer
}

const ARITH = 'arithmetic:abacus'
const MULTIPLY = 'multiply:multiply'
const locked: KindOffer['standing'] = {
  state: 'not-yet',
  code: 'not-ready',
  reason: "Multiply needs an abacus with at least 3 rods; Fern's has 1.",
  rods: { count: 1, saved: true },
}

const first: OffersResponse = {
  plan: { parts: [{ kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: true }] },
  durationMinutes: 10,
  kinds: [kind(ARITH, { state: 'ready' }), kind(MULTIPLY, { state: 'ready' })],
  offer: { type: 'ready', key: MULTIPLY },
}

function mount(offers: OffersResponse) {
  const seen: { current: StartPracticeModalContextValue | null } = { current: null }
  function Probe() {
    seen.current = useStartPracticeModal()
    return null
  }
  const tree = (o: OffersResponse) => (
    <StartPracticeModalProvider
      studentId="kid-1"
      studentName="Fern"
      focusDescription="Test focus"
      sessionMode={sessionMode}
      savedPreferences={null}
      offers={o}
    >
      <Probe />
    </StartPracticeModalProvider>
  )
  const { rerender } = render(tree(offers))
  return { seen, refetch: (o: OffersResponse) => rerender(tree(o)) }
}

const standingOf = (v: StartPracticeModalContextValue | null, key: string) =>
  v?.offers.kinds.find((k) => k.key === key)?.standing

describe('StartPracticeModalProvider: /offers answered again', () => {
  it("takes the new kinds' standings, and keeps the draft the grown-up edited", () => {
    const { seen, refetch } = mount(first)
    expect(standingOf(seen.current, MULTIPLY)).toEqual({ state: 'ready' })
    // The grown-up adds Multiply: the draft now has two parts
    act(() => seen.current!.plan.addPart(first.kinds[1]))
    const edited = seen.current!.plan.draft
    expect(edited.parts.map((p) => `${p.kind}:${p.presentation}`)).toEqual([ARITH, MULTIPLY])

    // The refetch: a different plan on the server, Multiply now locked by the rods
    refetch({
      ...first,
      plan: { parts: [{ kind: 'arithmetic', presentation: 'linear', share: 1, gameAfter: true }] },
      kinds: [first.kinds[0], kind(MULTIPLY, locked)],
    })
    expect(standingOf(seen.current, MULTIPLY)).toEqual(locked)
    expect(seen.current!.plan.draft).toEqual(edited)
  })

  it('hides the offer card while its kind is locked, and shows it again when it opens', () => {
    const { seen, refetch } = mount(first)
    expect(seen.current!.offer?.offer).toEqual(first.offer)
    refetch({ ...first, kinds: [first.kinds[0], kind(MULTIPLY, locked)] })
    expect(seen.current!.offer).toBeNull()
    refetch({ ...first, kinds: [first.kinds[0], kind(MULTIPLY, { state: 'ready' })] })
    expect(seen.current!.offer?.offer).toEqual(first.offer)
  })
})
