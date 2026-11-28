/**
 * The shell settles a try's feedback to the server's stored verdict (A23.5,
 * A23.7): `settleFeedback` and `settleSubmit`.
 *
 * - Awaited path (a step the server decides): the reply settles before the
 *   feedback completes, so the ✓/✕ and the pacing are the stored verdict's.
 * - Optimistic path (a first-round try mid-part): the feedback shows the
 *   screen's verdict at once; a disagreeing reply before the slide settles it
 *   and re-arms the slide 1500 ms from the reply; after the slide, only the
 *   note says so.
 * - A disagreement shows N1/N2 under the problem and queues a
 *   `verdict_corrected` row; an agreement changes nothing.
 * - The hold (G4) and drain-on-mount: a page opening over pending tries shows
 *   the item after them at once, or the hold line when the last is a held step.
 * - Vision training columns are captured at submit and sent only on a
 *   settled correct.
 *
 * Fake timers, as in `SessionShell.advance.test.tsx`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RetryItem, SessionPlan, SlotResult } from '@/db/schema/session-plans'
import { applyFlowEvent } from '@/lib/curriculum/session-flow'
import { liveMidPartOneSession, tenProblemSession } from '@/test/fixtures/session-report'
import type { GlitchRecord } from '../glitches'
import { SessionShell } from '../SessionShell'
import type { RecordReply } from '../sessionKind'

const h = vi.hoisted(() => ({
  vision: false,
  capture: (() => null) as (n: number) => unknown[] | null,
}))

vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({
    isDockedByUser: h.vision,
    requestDock: vi.fn(),
    undock: vi.fn(),
    dock: vi.fn(),
    setDockedValue: vi.fn(),
    visionConfig: { enabled: h.vision, remoteCameraSessionId: null },
    captureTrainingColumns: h.capture,
    setVisionRemoteSession: vi.fn(),
  }),
}))
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@soroban/abacus-react', async (importActual) => ({
  ...(await importActual<typeof import('@soroban/abacus-react')>()),
  useAbacusDisplay: () => ({ config: {} }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))
vi.mock('../../input/AbacusDock', () => ({ AbacusDock: () => null }))
vi.mock('../../../decomposition', () => ({
  DecompositionProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('@/lib/curriculum/parts/arithmetic/browser/DecompositionSection', () => ({
  DecompositionSection: () => null,
}))
vi.mock('@/lib/curriculum/parts/arithmetic/browser/AssistanceDebugPanel', () => ({
  AssistanceDebugPanel: () => null,
}))
vi.mock('@/lib/curriculum/parts/arithmetic/browser/ProblemDebugPanel', () => ({
  ProblemDebugPanel: () => null,
}))
vi.mock('../../input/NumericKeypad', () => ({ NumericKeypad: () => null }))
vi.mock('@/lib/curriculum/parts/arithmetic/browser/PracticeHelpOverlay', () => ({
  PracticeHelpOverlay: () => null,
}))
vi.mock('../../input/useDeviceDetection', async (importActual) => ({
  ...(await importActual<typeof import('../../input/useDeviceDetection')>()),
  useHasPhysicalKeyboard: () => false,
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

/** The note's line, without its Why link */
function noteLine(s: { note: () => Element | null }): string | null | undefined {
  return s.note()?.querySelector('[data-element="glitch-note-text"]')?.textContent
}

const template = tenProblemSession().plan.results[0]

/** A recorded try row for part 1's slot `slotIndex`, as the recorder stamps it. */
function rowOf(plan: SessionPlan, slotIndex: number, correct: boolean, round: number, n: number) {
  const slot = plan.parts[0].slots[slotIndex]
  const problem = slot.problem!
  const answer = correct ? problem.answer : problem.answer + 1
  return {
    ...template,
    slotId: slot.slotId,
    itemId: slot.slotId,
    slotIndex,
    problem,
    studentAnswer: answer,
    answer,
    isCorrect: correct,
    isRetry: round > 0,
    epochNumber: round,
    round,
    kind: round > 0 ? 'retry' : 'first',
    tryId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  } as SlotResult
}

/** The plan the server returns after a first or retry try in part 1. */
function serverAfter(
  plan: SessionPlan,
  slotIndex: number,
  correct: boolean,
  round: number
): SessionPlan {
  const row = rowOf(plan, slotIndex, correct, round, plan.results.length + 1)
  const { patch } = applyFlowEvent(plan, {
    type: 'TRY_RECORDED',
    row,
    try: {
      itemId: row.slotId,
      kind: round > 0 ? 'retry' : 'first',
      round,
      practiceOnly: false,
      isCorrect: correct,
      partIndex: 0,
    },
  })
  return { ...plan, ...patch, rowVersion: (plan.rowVersion ?? 0) + 1 } as SessionPlan
}

/** Part 1 on its first pass, slots answered as given, the cursor after them. */
function firstPass(answers: boolean[]): SessionPlan {
  let plan: SessionPlan = {
    ...liveMidPartOneSession().plan,
    results: [],
    partStates: { 0: { slotIndex: 0 } },
  }
  answers.forEach((correct, slotIndex) => {
    plan = serverAfter(plan, slotIndex, correct, 0)
  })
  return plan
}

/** Retry round 1 of part 1 running = [slot 1, slot 2] (slots 1 and 2 answered wrong). */
function inRetryRound(): SessionPlan {
  const plan = firstPass([true, false, false, true])
  const retry = (plan.partStates as Record<string, { retry?: { currentEpoch: number } }>)[0].retry
  expect(retry?.currentEpoch).toBe(1)
  const queue = (
    plan.partStates as Record<string, { retry: { currentEpochItems: RetryItem[] } }>
  )[0].retry.currentEpochItems
  expect(queue.map((q) => q.originalSlotIndex)).toEqual([1, 2])
  return plan
}

function heldWrite() {
  let settle: (reply: RecordReply | null) => void = () => {}
  const promise = new Promise<RecordReply | null>((r) => {
    settle = r
  })
  return { promise, settle }
}

function renderShell(
  plan: SessionPlan,
  write: Promise<RecordReply | null>,
  extra: Partial<Parameters<typeof SessionShell>[0]> = {}
) {
  const onAnswer = vi.fn((_r: unknown) => write)
  const onGlitch = vi.fn((_ref: string, _g: GlitchRecord) => Promise.resolve(true))
  const page = render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionShell
        plan={plan}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        onGlitch={onGlitch}
        debug
        {...extra}
      />
    </QueryClientProvider>
  )
  const q = (sel: string) => page.container.querySelector(sel)
  return {
    page,
    onAnswer,
    onGlitch,
    phase: () => q('[data-component="active-session"]')?.getAttribute('data-phase') ?? null,
    shown: () => {
      const answer = q(
        '[data-element="problem-container"] [data-component="vertical-problem"]'
      )?.getAttribute('data-correct-answer')
      return answer ? Number(answer) : null
    },
    /** The ✓/✕ the problem on screen draws */
    status: () =>
      q('[data-element="problem-container"] [data-component="vertical-problem"]')?.getAttribute(
        'data-status'
      ) ?? null,
    note: () => q('[data-component="glitch-note"]'),
    q,
    tryId: () => (onAnswer.mock.calls[0][0] as { tryId: string }).tryId,
  }
}

/** The reply to the try the shell sent: its plan and the stored verdict. */
function replyOf(plan: SessionPlan, tryId: string, isCorrect: boolean): RecordReply {
  return { plan, try: { tryId, isCorrect, outcome: 'answered' } }
}

/** A plan's problem, by its answer (the fixture's answers are all different). */
function answerOf(plan: SessionPlan, slotIndex: number, partIndex = 0): number {
  return plan.parts[partIndex].slots[slotIndex].problem!.answer
}

/** Tap the debug overlay's submit (it sets the answer, then submits on the next frame). */
async function submit(page: ReturnType<typeof render>, correct: boolean) {
  const button = page.container.querySelector(
    `[data-action="${correct ? 'debug-submit-correct' : 'debug-submit-wrong'}"]`
  )
  if (!button) throw new Error('debug overlay not rendered')
  await act(async () => {
    fireEvent.click(button)
  })
  // The overlay submits on the next animation frame
  await act(async () => {
    vi.advanceTimersByTime(16)
  })
}

/** Move the clock by `ms`, flushing React and any promise continuations. */
async function tick(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
}

describe('SessionShell — the reply settles the feedback (A23.5)', () => {
  beforeEach(() => {
    h.vision = false
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
    })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('awaited: a disagreeing reply settles before the feedback, which paces on the stored verdict', async () => {
    const before = inRetryRound()
    const write = heldWrite()
    const s = renderShell(before, write.promise)
    await tick(0)
    await submit(s.page, true)
    expect(s.phase()).toBe('submitting')

    // Shown right, stored wrong (G1)
    await act(async () => {
      write.settle(replyOf(serverAfter(before, 1, false, 1), s.tryId(), false))
    })
    expect(s.phase()).toBe('showingFeedback')
    expect(s.status()).toBe('incorrect')
    expect(s.note()?.getAttribute('data-copy')).toBe('N1')
    expect(s.note()?.getAttribute('data-placement')).toBe('under')
    // A25 (2): the note never replaces the feedback; it has its own slot under it
    expect(s.q('[data-element="practice-feedback"]')).not.toBeNull()
    expect(s.q('[data-element="session-note-slot"] [data-component="glitch-note"]')).not.toBeNull()
    expect(s.onGlitch).toHaveBeenCalledTimes(1)
    const [ref, glitch] = s.onGlitch.mock.calls[0]
    expect(ref).toBe(s.note()?.getAttribute('data-ref'))
    expect(glitch).toMatchObject({
      kind: 'verdict_corrected',
      detail: { tryId: s.tryId(), shown: true, stored: false, slidBeforeReply: false },
    })

    // The stored verdict's pacing: 1500 ms, not the shown right answer's 500
    await tick(1499)
    expect(s.phase()).toBe('showingFeedback')
    await tick(1)
    expect(s.phase()).toBe('transitioning')
    s.page.unmount()
  })

  it('awaited: an agreeing reply changes nothing, and no row is written', async () => {
    const before = inRetryRound()
    const write = heldWrite()
    const s = renderShell(before, write.promise)
    await tick(0)
    await submit(s.page, true)
    await act(async () => {
      write.settle(replyOf(serverAfter(before, 1, true, 1), s.tryId(), true))
    })
    expect(s.status()).toBe('correct')
    expect(s.note()).toBeNull()
    expect(s.onGlitch).not.toHaveBeenCalled()
    await tick(500)
    expect(s.phase()).toBe('transitioning')
    s.page.unmount()
  })

  it('optimistic: a disagreeing reply before the slide settles it and re-arms the slide 1500 ms from the reply', async () => {
    const before = firstPass([true]) // mid-part: slot 1, first round
    const write = heldWrite()
    const s = renderShell(before, write.promise)
    await tick(0)
    await submit(s.page, false)
    expect(s.phase()).toBe('showingFeedback')
    expect(s.status()).toBe('incorrect')

    // 200 ms on, the server says it was right (G2)
    await tick(200)
    await act(async () => {
      write.settle(replyOf(serverAfter(before, 1, true, 0), s.tryId(), true))
    })
    expect(s.status()).toBe('correct')
    expect(s.note()?.getAttribute('data-copy')).toBe('N2')
    // On time, the lock's own line: the problem is still on screen
    expect(noteLine(s)).toBe('You were right! Our screen slipped up.')
    expect(s.onGlitch.mock.calls[0][1]).toMatchObject({
      kind: 'verdict_corrected',
      detail: { shown: false, stored: true, slidBeforeReply: false },
    })

    // The slide armed at submit (1500 ms) was re-armed from the reply
    await tick(1499)
    expect(s.phase()).toBe('showingFeedback')
    await tick(1)
    expect(s.phase()).toBe('transitioning')
    expect(s.shown()).toBe(answerOf(before, 2))
    s.page.unmount()
  })

  it('optimistic: a disagreeing reply after the slide leaves the screen where it is, with the note', async () => {
    const before = firstPass([true])
    const write = heldWrite()
    const s = renderShell(before, write.promise)
    await tick(0)
    await submit(s.page, true)
    await tick(500)
    expect(s.phase()).toBe('transitioning')
    expect(s.shown()).toBe(answerOf(before, 2))

    await act(async () => {
      write.settle(replyOf(serverAfter(before, 1, false, 0), s.tryId(), false))
    })
    expect(s.shown()).toBe(answerOf(before, 2))
    expect(s.note()?.getAttribute('data-copy')).toBe('N1')
    // Late, the note names the problem it corrects (N1L): problem 2, the
    // number its dot and "Redoing Problem #2" show, not the one on screen
    expect(noteLine(s)).toBe("Our mistake: problem 2 isn't right after all.")
    expect(s.onGlitch.mock.calls[0][1]).toMatchObject({
      detail: { shown: true, stored: false, slidBeforeReply: true },
    })
    // The slide-off shows the stored verdict, never a fixed "Correct!" (G12)
    const slideOff = s.page.container.querySelector(
      '[data-element="practice-feedback"][data-correct]'
    )
    if (slideOff) expect(slideOff.getAttribute('data-correct')).toBe('false')
    s.page.unmount()
  })

  it('optimistic: a late G2 names its problem (N2L)', async () => {
    const before = firstPass([true])
    const write = heldWrite()
    const s = renderShell(before, write.promise)
    await tick(0)
    await submit(s.page, false)
    await tick(1500)
    expect(s.phase()).toBe('transitioning')

    await act(async () => {
      write.settle(replyOf(serverAfter(before, 1, true, 0), s.tryId(), true))
    })
    expect(s.note()?.getAttribute('data-copy')).toBe('N2')
    expect(noteLine(s)).toBe('You were right on problem 2! Our screen slipped up.')
    expect(s.onGlitch.mock.calls[0][1]).toMatchObject({
      detail: { shown: false, stored: true, slidBeforeReply: true },
    })
    s.page.unmount()
  })

  it('vision: the columns captured at submit are sent on a settled correct only', async () => {
    h.vision = true
    h.capture = vi.fn(() => [{ column: 0 }])
    const fetchMock = vi.fn(() => Promise.resolve(new Response('{}', { status: 200 })))
    const realFetch = global.fetch
    global.fetch = fetchMock as unknown as typeof fetch
    const collects = () =>
      (fetchMock.mock.calls as unknown as Array<[string]>).filter(([url]) =>
        String(url).includes('/api/vision-training/collect')
      )
    try {
      // A shown right answer the server stores as wrong: captured, discarded
      const before = inRetryRound()
      const first = heldWrite()
      const a = renderShell(before, first.promise)
      await tick(0)
      await submit(a.page, true)
      expect(h.capture).toHaveBeenCalledTimes(1)
      await act(async () => {
        first.settle(replyOf(serverAfter(before, 1, false, 1), a.tryId(), false))
      })
      await tick(0)
      expect(collects()).toHaveLength(0)
      a.page.unmount()

      // Stored correct: sent
      const second = heldWrite()
      const b = renderShell(before, second.promise)
      await tick(0)
      await submit(b.page, true)
      await act(async () => {
        second.settle(replyOf(serverAfter(before, 1, true, 1), b.tryId(), true))
      })
      await tick(0)
      expect(collects()).toHaveLength(1)
      b.page.unmount()
    } finally {
      global.fetch = realFetch
    }
  })

  it('awaited: the answer shows after a settle to wrong only when no round is left (showAnswer)', async () => {
    const before = inRetryRound()
    const write = heldWrite()
    const s = renderShell(before, write.promise)
    await tick(0)
    await submit(s.page, true)
    await act(async () => {
      write.settle(replyOf(serverAfter(before, 1, false, 1), s.tryId(), false))
    })
    // Round 1 of the default rounds: a round is left, so the answer stays hidden
    const problem = s.q('[data-element="problem-container"] [data-component="vertical-problem"]')
    expect(problem?.querySelector('[data-element="user-answer"]')).toBeNull()
    s.page.unmount()
  })

  it("G4: a part's last item held past T2 shows the hold line; the reply moves on with no further tick", async () => {
    const before = firstPass([true, true, true]) // slot 3 is the part's last
    const write = heldWrite()
    const s = renderShell(before, write.promise, { outboxDelayed: true })
    await tick(0)
    await submit(s.page, true)
    expect(s.phase()).toBe('submitting')
    expect(s.q('[data-component="glitch-hold-line"]')).not.toBeNull()

    const after = serverAfter(before, 3, true, 0)
    await act(async () => {
      write.settle(replyOf(after, s.tryId(), true))
    })
    expect(s.q('[data-component="glitch-hold-line"]')).toBeNull()
    expect(s.phase()).toBe('showingFeedback')
    await tick(500)
    expect(s.phase()).not.toBe('showingFeedback')
    s.page.unmount()
  })

  it('drain-on-mount: a pending first-round try mid-part → the item after it, at once', async () => {
    const before = firstPass([true]) // the plan shows slot 1
    const s = renderShell(before, heldWrite().promise, {
      pendingTries: [
        {
          tryId: 'restored-1',
          partIndex: 0,
          itemId: before.parts[0].slots[1].slotId,
          round: 0,
          mode: 'first_or_retry',
          skipped: false,
          answer: answerOf(before, 1),
        },
      ],
    })
    await tick(0)
    expect(s.shown()).toBe(answerOf(before, 2))
    expect(s.q('[data-status="holding"]')).toBeNull()
    s.page.unmount()
  })

  it('drain-on-mount: the last pending try a held step → the hold, until it lands', async () => {
    const before = inRetryRound() // the plan shows slot 1's retry
    const pending = {
      tryId: 'restored-1',
      partIndex: 0,
      itemId: before.parts[0].slots[1].slotId,
      round: 1,
      mode: 'first_or_retry' as const,
      skipped: false,
      answer: answerOf(before, 1),
    }
    const broadcasts: Array<{ holding?: boolean } | null> = []
    const s = renderShell(before, heldWrite().promise, {
      pendingTries: [pending],
      onBroadcastStateChange: (b) => broadcasts.push(b),
    })
    await tick(0)
    expect(s.q('[data-status="holding"]')).not.toBeNull()
    expect(s.q('[data-component="glitch-hold-line"]')).not.toBeNull()
    // The watcher is told the hold, as the kid's screen draws it (K5b)
    expect(broadcasts.at(-1)?.holding).toBe(true)

    // It lands: the server's plan shows the next retry
    const after = serverAfter(before, 1, true, 1)
    s.page.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <SessionShell
          plan={after}
          student={student}
          onAnswer={s.onAnswer}
          onEndEarly={vi.fn()}
          pendingTries={[{ ...pending, landed: true }]}
          debug
        />
      </QueryClientProvider>
    )
    await tick(0)
    expect(s.q('[data-status="holding"]')).toBeNull()
    expect(s.shown()).toBe(answerOf(after, 2))
    s.page.unmount()
  })
})
