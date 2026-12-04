/**
 * The kid's practice page reads position from the server (Phase 5b):
 * - the part-transition screen comes from the server's `flowState` alone, in
 *   the first frame of `part_transition` (no effect watches the part index or
 *   sets the overlay after a paint); the screen and the broadcast name the
 *   parts as their kinds show them;
 * - the HUD's counts come from the session report alone;
 * - a do-over write names its item;
 * - an answer resolves to the server's reply, or null for a dropped write
 *   only (the outbox, A23.4);
 * - the abacus notice sits right before its part: on the transition screen
 *   when no break follows, after the break otherwise, before the session
 *   mounts (plan §8 A19).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { type ReactNode, useLayoutEffect } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionHudData } from '@/components/practice'
import { resetOutboxStore } from '@/components/practice/session/outbox'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { RecordRedoParams } from '@/components/practice/session/types'
import type { Player } from '@/db/schema/players'
import type {
  BreakRecord,
  GameBreakSettings,
  SessionPart,
  SessionPlan,
  SlotResult,
} from '@/db/schema/session-plans'
import type { SessionReport } from '@/lib/curriculum/session-report'
import {
  liveMidPartOneSession,
  reportOf,
  tenProblemSessionReport,
} from '@/test/fixtures/session-report'
import { hudCountsOf, PracticeClient } from '../PracticeClient'

const h = vi.hoisted(() => ({
  plan: null as unknown,
  report: undefined as unknown,
  reportSources: [] as unknown[],
  viewerId: 'viewer-1' as string | undefined,
  hud: undefined as unknown,
  activeProps: undefined as unknown,
  // One entry per commit of ActiveSession: its plan's flowState and whether
  // the transition overlay was in the DOM at that commit
  commits: [] as Array<{ flowState: string; overlay: boolean }>,
  doOver: vi.fn(),
  recordTry: vi.fn((_v: unknown): Promise<unknown> => new Promise(() => {})),
  sendPartTransition: vi.fn(),
  sendPartTransitionComplete: vi.fn(),
  sendProblemMarker: vi.fn(),
  push: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: h.push }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/components/common/ToastContext', () => ({ useToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/components/PageWithNav', () => ({
  PageWithNav: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
function MockActiveSession(props: { plan: SessionPlan }) {
  h.activeProps = props
  useLayoutEffect(() => {
    h.commits.push({
      flowState: props.plan.flowState ?? 'practicing',
      overlay: document.querySelector('[data-testid="transition-screen"]') !== null,
    })
  })
  return <div data-testid="active-session" />
}
vi.mock('@/components/practice', () => ({
  SessionShell: (props: { plan: SessionPlan }) => <MockActiveSession {...props} />,
  PracticeErrorBoundary: ({ children }: { children: ReactNode }) => <>{children}</>,
  PracticeSubNav: ({ sessionHud }: { sessionHud?: unknown }) => {
    h.hud = sessionHud
    return null
  },
}))
vi.mock('@/components/practice/GameBreakResultsScreen', () => ({
  GameBreakResultsScreen: () => null,
}))
vi.mock('@/components/practice/GameBreakScreen', () => ({ GameBreakScreen: () => null }))
vi.mock('@/components/practice/PartTransitionScreen', async (importActual) => {
  const actual = await importActual<typeof import('@/components/practice/PartTransitionScreen')>()
  return {
    ...actual,
    PartTransitionScreen: ({
      previous,
      next,
      abacusNotice,
      variant,
      onComplete,
    }: {
      previous: { label: string } | null
      next: { label: string }
      abacusNotice: string | null
      variant?: string
      onComplete: () => void
    }) => (
      <div
        data-testid="transition-screen"
        data-previous={previous?.label ?? 'start'}
        data-next={next.label}
        data-notice={abacusNotice ?? 'none'}
        data-variant={variant ?? 'transition'}
      >
        <button type="button" onClick={onComplete}>
          Continue
        </button>
      </div>
    ),
  }
})
vi.mock('@/components/debug/BroadcastDebugPanel', () => ({ BroadcastDebugPanel: () => null }))
vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({
    setVisionFrameCallback: vi.fn(),
    // The answer pad keeps the floating abacus button clear of itself
    setBottomOffset: vi.fn(),
    setRightOffset: vi.fn(),
  }),
}))
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/hooks/useGameResults', () => ({ useSaveGameResult: () => ({ mutate: vi.fn() }) }))
vi.mock('@/hooks/useSessionBroadcast', () => ({
  useSessionBroadcast: () => ({
    isConnected: false,
    isBroadcasting: false,
    sendPartTransition: h.sendPartTransition,
    sendPartTransitionComplete: h.sendPartTransitionComplete,
    sendVisionFrame: vi.fn(),
    isRecording: false,
    recordingId: null,
    startVisionRecording: vi.fn(),
    stopVisionRecording: vi.fn(),
    sendProblemMarker: h.sendProblemMarker,
    readyObservers: [],
  }),
}))
vi.mock('@/hooks/useSessionMode', () => ({ useSessionMode: () => ({ data: undefined }) }))
vi.mock('@/hooks/useSessionReport', () => ({
  useSessionReport: (source: unknown) => {
    h.reportSources.push(source)
    return { data: h.report }
  },
}))
vi.mock('@/hooks/useSessionSongTrigger', () => ({ useSessionSongTrigger: () => {} }))
vi.mock('@/hooks/useUserId', () => ({ useUserId: () => ({ data: h.viewerId }) }))
vi.mock('@/hooks/useSessionPlan', async (importActual) => {
  const actual = await importActual<typeof import('@/hooks/useSessionPlan')>()
  const mutation = () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(() => new Promise(() => {})),
    isPending: false,
  })
  return {
    isQuietFlowEventFailure: () => true,
    // The outbox's wire: the envelopes are the real ones, the sends are stubs
    firstOrRetrySubmission: actual.firstOrRetrySubmission,
    doOverSubmission: (p: Parameters<typeof actual.doOverSubmission>[0]) => {
      h.doOver(p)
      return actual.doOverSubmission(p)
    },
    recordTryOnce: (args: unknown) => h.recordTry(args),
    recordGlitchOnce: () => Promise.resolve({ ok: true }),
    applyServerPlan: () => {},
    fetchPlanById: () => Promise.resolve(null),
    resyncPlanById: () => Promise.resolve(),
    sessionPlanKeys: { active: (id: string) => ['active', id] },
    useActiveSessionPlan: () => ({ data: h.plan }),
    useAcknowledgeGameBreakResults: mutation,
    useCompletePartTransition: mutation,
    useEndSessionEarly: mutation,
    useFinishGameBreak: mutation,
    useStartGameBreak: mutation,
  }
})

function part(partNumber: 1 | 2 | 3, type: SessionPart['type']): SessionPart {
  return {
    partNumber,
    type,
    format: type === 'linear' ? 'linear' : 'vertical',
    useAbacus: type === 'abacus',
    slots: [
      {
        slotId: `p${partNumber}s0`,
        index: 0,
        purpose: 'focus',
        constraints: {},
        problem: { terms: [1, 1], answer: 2, skillsRequired: [] },
      },
    ],
    estimatedMinutes: 1,
  }
}

function plan(over: Partial<SessionPlan>): SessionPlan {
  return {
    id: 'plan-1',
    playerId: 'kid-1',
    status: 'in_progress',
    flowState: 'practicing',
    flowVersion: 1,
    parts: [part(1, 'abacus'), part(2, 'linear')],
    currentPartIndex: 0,
    results: [],
    partStates: null,
    gameBreakSettings: null,
    sessionHealth: null,
    completedAt: null,
    ...over,
  } as unknown as SessionPlan
}

const player = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' } as Player

function renderPage(initial: SessionPlan) {
  h.plan = initial
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const ui = () => (
    <QueryClientProvider client={client}>
      <PracticeClient studentId="kid-1" player={player} initialSession={initial} />
    </QueryClientProvider>
  )
  const result = render(ui())
  return {
    ...result,
    showPlan(next: SessionPlan) {
      h.plan = next
      result.rerender(ui())
    },
  }
}

describe('PracticeClient — the transition screen comes from flowState', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.report = undefined
    h.reportSources = []
    h.viewerId = 'viewer-1'
    h.commits = []
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ history: [] }))))
    )
  })

  it('shows the screen for a plan loaded fresh in part_transition, named by the kinds', () => {
    renderPage(plan({ flowState: 'part_transition', currentPartIndex: 1 }))
    const shown = screen.getByTestId('transition-screen')
    expect(shown).toHaveAttribute('data-previous', 'Abacus')
    expect(shown).toHaveAttribute('data-next', 'Linear')
    expect(h.sendPartTransition).toHaveBeenCalledTimes(1)
    expect(h.sendPartTransition).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'arithmetic', label: 'Abacus', presentation: 'abacus' }),
      expect.objectContaining({ kind: 'arithmetic', label: 'Linear', presentation: 'linear' }),
      expect.any(Number),
      7000
    )
  })

  it('has the overlay in the first commit of part_transition (no paint of the next part first)', () => {
    const page = renderPage(plan({ currentPartIndex: 0 }))
    page.showPlan(plan({ flowState: 'part_transition', currentPartIndex: 1, flowVersion: 2 }))
    const inTransition = h.commits.filter((c) => c.flowState === 'part_transition')
    expect(inTransition.length).toBeGreaterThan(0)
    expect(inTransition.every((c) => c.overlay)).toBe(true)
  })

  it('shows nothing when the part index moves while the plan is practicing', () => {
    const page = renderPage(plan({ currentPartIndex: 0 }))
    page.showPlan(plan({ currentPartIndex: 1, flowVersion: 2 }))
    expect(screen.queryByTestId('transition-screen')).toBeNull()
    expect(h.sendPartTransition).not.toHaveBeenCalled()
  })

  it('follows the server in and out, telling observers when the plan leaves', () => {
    const page = renderPage(plan({ currentPartIndex: 0 }))
    page.showPlan(plan({ flowState: 'part_transition', currentPartIndex: 1, flowVersion: 2 }))
    expect(screen.getByTestId('transition-screen')).toBeInTheDocument()
    expect(h.sendPartTransition).toHaveBeenCalledTimes(1)

    // A refetch of the same transition neither re-sends nor re-mounts
    page.showPlan(plan({ flowState: 'part_transition', currentPartIndex: 1, flowVersion: 2 }))
    expect(h.sendPartTransition).toHaveBeenCalledTimes(1)
    expect(h.sendPartTransitionComplete).not.toHaveBeenCalled()

    page.showPlan(plan({ currentPartIndex: 1, flowVersion: 3 }))
    expect(screen.queryByTestId('transition-screen')).toBeNull()
    expect(h.sendPartTransitionComplete).toHaveBeenCalledTimes(1)
  })
})

describe('PracticeClient — the abacus notice sits right before its part', () => {
  const breaksOn: GameBreakSettings = {
    enabled: true,
    maxDurationMinutes: 1,
    selectionMode: 'auto-start',
    selectedGame: 'matching',
  }
  const skippedBreak: BreakRecord = {
    breakIndex: 0,
    afterPartIndex: 0,
    startedAt: new Date(0).toISOString(),
    endedAt: new Date(1000).toISOString(),
    reason: 'skipped',
    game: null,
  }
  const answeredInPart2: SlotResult = {
    slotId: 'p2s0',
    partNumber: 2,
    partIndex: 1,
    slotIndex: 0,
    problem: { terms: [1, 1], answer: 2, skillsRequired: [] },
    studentAnswer: 2,
    isCorrect: true,
    responseTimeMs: 900,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: new Date(2000),
    hadHelp: false,
    incorrectAttempts: 0,
  } as unknown as SlotResult

  beforeEach(() => {
    vi.clearAllMocks()
    h.report = undefined
    h.commits = []
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ history: [] }))))
    )
  })

  it('no break follows: the transition screen carries the notice', () => {
    renderPage(plan({ flowState: 'part_transition', currentPartIndex: 1 }))
    expect(screen.getByTestId('transition-screen')).toHaveAttribute('data-notice', 'put_away')
  })

  it('a break follows: the transition screen carries none', () => {
    renderPage(
      plan({ flowState: 'part_transition', currentPartIndex: 1, gameBreakSettings: breaksOn })
    )
    expect(screen.getByTestId('transition-screen')).toHaveAttribute('data-notice', 'none')
  })

  it('after the break: the notice, then the session mounts; observers see it come and go', () => {
    const page = renderPage(
      plan({ flowState: 'break_active', currentPartIndex: 1, gameBreakSettings: breaksOn })
    )
    expect(screen.queryByTestId('transition-screen')).toBeNull()
    page.showPlan(
      plan({
        currentPartIndex: 1,
        flowVersion: 3,
        gameBreakSettings: breaksOn,
        breaks: [skippedBreak],
      })
    )
    const notice = screen.getByTestId('transition-screen')
    expect(notice).toHaveAttribute('data-variant', 'abacus-notice')
    expect(notice).toHaveAttribute('data-notice', 'put_away')
    expect(notice).toHaveAttribute('data-next', 'Linear')
    // The session is not mounted under the notice: its first item (and clock) waits
    expect(screen.queryByTestId('active-session')).toBeNull()
    expect(h.commits).toEqual([])
    expect(h.sendPartTransition).toHaveBeenCalledTimes(1)
    expect(h.sendPartTransition).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'Abacus' }),
      expect.objectContaining({ label: 'Linear' }),
      expect.any(Number),
      7000
    )

    // A refetch of the same plan keeps the one notice
    page.showPlan(
      plan({
        currentPartIndex: 1,
        flowVersion: 3,
        gameBreakSettings: breaksOn,
        breaks: [skippedBreak],
      })
    )
    expect(h.sendPartTransition).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByTestId('transition-screen')).toBeNull()
    expect(screen.getByTestId('active-session')).toBeInTheDocument()
    expect(h.commits.length).toBeGreaterThan(0)
    expect(h.commits.every((c) => !c.overlay)).toBe(true)
    expect(h.sendPartTransitionComplete).toHaveBeenCalledTimes(1)
  })

  it('a reload once the part has a try: no notice', () => {
    renderPage(
      plan({
        currentPartIndex: 1,
        gameBreakSettings: breaksOn,
        breaks: [skippedBreak],
        results: [answeredInPart2],
      })
    )
    expect(screen.queryByTestId('transition-screen')).toBeNull()
    expect(screen.getByTestId('active-session')).toBeInTheDocument()
  })
})

describe('PracticeClient — HUD counts from the report', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.reportSources = []
    h.viewerId = 'viewer-1'
    h.hud = undefined
  })

  it("gives the sub-nav the report's counts", () => {
    const fixture = liveMidPartOneSession()
    h.report = reportOf(fixture)
    renderPage(fixture.plan)
    const hud = h.hud as SessionHudData
    // 3 of 10 done; parts 2 and 3 plan 3 + 3, so 1 until the break
    expect(hud.progress).toEqual({ done: 3, total: 10 })
    expect(hud.laterPartItems).toBe(6)
  })

  it("reads the badge from the report's part when the plan has already moved on", () => {
    // Parts of 10/10/10. The answer's reply put the plan in part 2; the
    // report (pushed before it) still says part 1, 9 done. The badge reads
    // the report alone: 30 − 9 − 20 = 1 until the break, never the mix
    // 30 − 9 − 10 = 11.
    const fixture = liveMidPartOneSession()
    const live = reportOf(fixture)
    if (!live.position) throw new Error('fixture: live report has a position')
    h.report = {
      ...live,
      parts: live.parts.map((row) => ({ ...row, plannedProblems: 10 })),
      position: {
        ...live.position,
        segment: { kind: 'part', partIndex: 0 },
        progress: { done: 9, total: 30 },
      },
    } as SessionReport
    renderPage({ ...fixture.plan, currentPartIndex: 1 })
    const hud = h.hud as SessionHudData
    expect(hud.progress).toEqual({ done: 9, total: 30 })
    expect(hud.laterPartItems).toBe(20)
    const untilBreak =
      (hud.progress?.total ?? 0) - (hud.progress?.done ?? 0) - (hud.laterPartItems ?? 0)
    expect(untilBreak).toBe(1)
  })

  it('shows no counts before the report loads', () => {
    h.report = undefined
    renderPage(liveMidPartOneSession().plan)
    const hud = h.hud as SessionHudData
    expect(hud.progress).toBeUndefined()
    expect(hud.laterPartItems).toBeUndefined()
  })

  it('fetches the report before the viewer id is known', () => {
    h.viewerId = undefined
    h.report = undefined
    renderPage(liveMidPartOneSession().plan)
    expect(h.reportSources[0]).toEqual({ playerId: 'kid-1', planId: 'fx-live-p1', viewerId: null })
  })
})

describe('hudCountsOf', () => {
  const live = reportOf(liveMidPartOneSession())

  it("reads the later parts from the report's own part, whatever the plan says", () => {
    // The report is still in part 1 while a newer plan reply may be in part 2:
    // the badge reads one source (10 − 3 − 6 = 1, never 10 − 3 − 3)
    expect(hudCountsOf(live)).toEqual({ progress: { done: 3, total: 10 }, laterPartItems: 6 })
  })

  it('shows the final count for an ended report, not a blank', () => {
    const ended = tenProblemSessionReport()
    expect(ended.position).toBeNull()
    expect(hudCountsOf(ended)).toEqual({ progress: { done: 10, total: 10 }, laterPartItems: 0 })
  })

  it('counts to the next game: a part marked gameAfter: false runs on into the next (A28.4)', () => {
    const parts = liveMidPartOneSession().plan.parts
    const rows = live.parts.map((row) => row.plannedProblems)
    // Part 1 has no game after it: the badge counts on through part 2
    const marked = parts.map((p, i) => ({ ...p, gameAfter: i !== 0 }))
    expect(hudCountsOf(live, marked).laterPartItems).toBe(rows.slice(2).reduce((a, b) => a + b, 0))
    // Unmarked parts: as before
    expect(hudCountsOf(live, parts)).toEqual(hudCountsOf(live))
  })

  it('has nothing without a report', () => {
    expect(hudCountsOf(undefined)).toEqual({})
    expect(hudCountsOf({ ...live, position: null } as SessionReport)).toEqual({})
  })
})

describe('PracticeClient — a do-over names its item', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.report = undefined
    resetOutboxStore()
    h.recordTry.mockImplementation(() => Promise.resolve({ plan: h.plan, try: null }))
  })

  it('sends the write the session builds, with itemId and slotId = itemId, and marks it', async () => {
    const { doOverWriteOf } = await import('@/lib/curriculum/parts/arithmetic/browser')
    const fixture = liveMidPartOneSession()
    renderPage(fixture.plan)
    const write = doOverWriteOf({
      playerId: 'kid-1',
      planId: fixture.plan.id,
      redo: { partIndex: 0, itemId: 'fx-p0s1' },
      slotIndex: 1,
      result: { isCorrect: true, slotIndex: 0, slotId: 'stale' } as Omit<
        SlotResult,
        'timestamp' | 'partNumber'
      > & { tryId: string },
      originalWasCorrect: false,
    })
    const { onRecordRedo } = h.activeProps as {
      onRecordRedo: (p: RecordRedoParams) => Promise<RecordReply | null>
    }
    await act(async () => {
      await onRecordRedo(write)
    })
    expect(h.doOver).toHaveBeenCalledTimes(1)
    expect(h.recordTry).toHaveBeenCalledTimes(1)
    expect((h.recordTry.mock.calls[0][0] as { submission: unknown }).submission).toMatchObject({
      mode: 'do_over',
      partIndex: 0,
      itemId: 'fx-p0s1',
    })
    const sent = h.doOver.mock.calls[0][0] as RecordRedoParams
    expect(sent.redoContext).toEqual({
      itemId: 'fx-p0s1',
      originalPartIndex: 0,
      originalSlotIndex: 1,
      originalWasCorrect: false,
    })
    expect(sent.result).toMatchObject({ slotId: 'fx-p0s1', slotIndex: 1, originalSlotIndex: 1 })
    // The answer marker: the item's number in the dots (part 1, slot 1 → #2)
    expect(h.sendProblemMarker).toHaveBeenCalledWith(
      2,
      0,
      'answer-submitted',
      true,
      expect.objectContaining({ isManualRedo: true, epochNumber: 0 })
    )
  })
})

describe('PracticeClient — an answer resolves to the server reply (K5a-3c R2)', () => {
  type OnAnswer = (r: unknown) => Promise<RecordReply | null>
  const answerOf = (n: number) => ({
    tryId: `try-${n}`,
    partIndex: 0,
    slotIndex: 3,
    slotId: 'fx-p0s3',
    epochNumber: 0,
    problem: { terms: [13, 6], answer: 19, skillsRequired: [] },
    studentAnswer: 19,
    isCorrect: true,
    responseTimeMs: 1000,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    hadHelp: false,
    incorrectAttempts: 0,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    h.report = undefined
    resetOutboxStore()
  })

  it('resolves to { plan, try } the write returned', async () => {
    const fixture = liveMidPartOneSession()
    const reply = {
      plan: { ...fixture.plan, rowVersion: 99 },
      try: { tryId: 'try-1', isCorrect: true, outcome: 'answered' },
    }
    h.recordTry.mockImplementationOnce(() => Promise.resolve(reply))
    renderPage(fixture.plan)
    const { onAnswer } = h.activeProps as { onAnswer: OnAnswer }
    let resolved: RecordReply | null | undefined
    await act(async () => {
      resolved = await onAnswer(answerOf(1))
    })
    expect(resolved).toBe(reply)
    expect((h.recordTry.mock.calls[0][0] as { submission: unknown }).submission).toMatchObject({
      mode: 'first_or_retry',
      partIndex: 0,
      tryId: 'try-1',
    })
  })

  it('resolves null for a dropped write only: the write behind it is still sent', async () => {
    const fixture = liveMidPartOneSession()
    const second = {
      plan: fixture.plan,
      try: { tryId: 'try-2', isCorrect: true, outcome: 'answered' },
    }
    let fail: (e: Error) => void = () => {}
    h.recordTry
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = reject
          })
      )
      .mockImplementationOnce(() => Promise.resolve(second))
    renderPage(fixture.plan)
    const { onAnswer } = h.activeProps as { onAnswer: OnAnswer }
    let a: RecordReply | null | undefined
    let b: RecordReply | null | undefined
    await act(async () => {
      const pa = onAnswer(answerOf(1))
      const pb = onAnswer(answerOf(2)) // behind the first; the head is in flight alone
      await vi.waitFor(() => expect(h.recordTry).toHaveBeenCalledTimes(1))
      // A refusal (not retryable): the outbox drops it alone
      fail(new Error('refused'))
      a = await pa
      b = await pb
    })
    expect(a).toBeNull()
    expect(b).toBe(second)
    expect(h.recordTry).toHaveBeenCalledTimes(2)
  })
})

describe('PracticeClient — the end-early question covers the session (K9 review, F2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.report = undefined
    resetOutboxStore()
  })

  it('passes the shell covered while the question is open, and not after Wait', async () => {
    // The write never returns: the try stays unsaved
    h.recordTry.mockImplementationOnce(() => new Promise(() => {}))
    renderPage(liveMidPartOneSession().plan)
    const props = () =>
      h.activeProps as {
        covered: boolean
        onAnswer: (r: unknown) => Promise<RecordReply | null>
        onEndEarly: (reason?: string) => void
      }
    expect(props().covered).toBe(false)
    // A try still unsaved (its write never returns), then End early: the question
    await act(async () => {
      void props().onAnswer({
        tryId: 'try-unsaved',
        partIndex: 0,
        slotIndex: 3,
        slotId: 'fx-p0s3',
        epochNumber: 0,
        problem: { terms: [13, 6], answer: 19, skillsRequired: [] },
        studentAnswer: 19,
        isCorrect: true,
        responseTimeMs: 1000,
        skillsExercised: [],
        usedOnScreenAbacus: false,
        hadHelp: false,
        incorrectAttempts: 0,
      })
    })
    // The page re-renders with the outbox's count
    await act(async () => {})
    expect(h.recordTry).toHaveBeenCalledTimes(1)
    act(() => props().onEndEarly('Session ended by user'))
    expect(document.querySelector('[data-component="end-early-confirm"]')).not.toBeNull()
    expect(props().covered).toBe(true)
    act(() => {
      fireEvent.click(document.querySelector('[data-action="end-early-wait"]')!)
    })
    expect(document.querySelector('[data-component="end-early-confirm"]')).toBeNull()
    expect(props().covered).toBe(false)
  })
})
