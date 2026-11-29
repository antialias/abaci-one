/**
 * A part nobody is at stops itself (K9 review, F1), and a time-up is a try
 * (K9): the shell sends a try whose time ran out as a wrong try with no
 * answer and outcome `timeout`, shows it a wrong try's feedback, and the
 * third time-up in a row pauses the session on the paused screen's own
 * words, with no rhythm stats. Any answer starts the count again, and so
 * does the pause. While paused, nothing further is sent and the screen
 * stays where it was; Keep Going carries on.
 *
 * Driven through a Friends of 5 and 10 part at level 2 (5 s an item): the
 * kind whose clock sends time-ups. The shell's code under test names no kind.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionPlan, SlotResult } from '@/db/schema/session-plans'
import type { FriendsPart } from '@/lib/curriculum/parts/friends/content'
import { applyFlowEvent } from '@/lib/curriculum/session-flow'
import { tenProblemSession } from '@/test/fixtures/session-report'
import { SessionShell, UNATTENDED_TIMEOUTS } from '../SessionShell'
import type { RecordReply } from '../sessionKind'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({
    isDockedByUser: false,
    requestDock: vi.fn(),
    undock: vi.fn(),
    dock: vi.fn(),
    setDockedValue: vi.fn(),
    visionConfig: { enabled: false, remoteCameraSessionId: null },
    captureTrainingColumns: vi.fn(),
    setVisionRemoteSession: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))
vi.mock('../../input/NumericKeypad', () => ({ NumericKeypad: () => null }))
vi.mock('../../input/useDeviceDetection', async (importActual) => ({
  ...(await importActual<typeof import('../../input/useDeviceDetection')>()),
  useHasPhysicalKeyboard: () => true,
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }
const LIMIT = 5000
const WRONG_FEEDBACK = 1500

function friendsPlan(items: number): SessionPlan {
  const part: FriendsPart = {
    kind: 'friends',
    presentation: 'quickfire',
    partNumber: 1,
    content: {
      level: 2,
      targets: [5],
      items: Array.from({ length: items }, (_, i) => ({
        itemId: `f${i}`,
        target: 5,
        shown: 1 + (i % 4),
      })),
    },
  }
  return {
    ...tenProblemSession().plan,
    id: 'unattended-plan',
    status: 'in_progress',
    flowState: 'practicing',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
  } as unknown as SessionPlan
}

type Sent = { outcome?: string; studentAnswer: number; isCorrect: boolean; slotId: string }

let showPlan: (plan: SessionPlan) => void = () => {}

/** The page: it holds the plan, and shows the server's when a test hands it one */
function Page({
  initial,
  onAnswer,
}: {
  initial: SessionPlan
  onAnswer: (r: Sent) => Promise<RecordReply | null>
}) {
  const [plan, setPlan] = useState(initial)
  showPlan = setPlan
  return <SessionShell plan={plan} student={student} onAnswer={onAnswer} onEndEarly={vi.fn()} />
}

function renderShell(plan = friendsPlan(12)) {
  // Every write is held (its reply never comes): mid-part tries go on at once
  const onAnswer = vi.fn((_r: Sent) => new Promise<RecordReply | null>(() => {}))
  // The paused screen reads the session report
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page initial={plan} onAnswer={onAnswer} />
    </QueryClientProvider>
  )
  return onAnswer
}

/** The plan the server holds once each sent try is recorded, as its flow machine moves it */
function serverPlanAfter(initial: SessionPlan, sent: Sent[]): SessionPlan {
  let plan = initial
  sent.forEach((t, n) => {
    const row = {
      ...t,
      itemId: t.slotId,
      kind: 'first',
      round: 0,
      practiceOnly: false,
      partIndex: 0,
      tryId: `00000000-0000-4000-8000-${String(n + 1).padStart(12, '0')}`,
    } as unknown as SlotResult
    const { patch } = applyFlowEvent(plan, {
      type: 'TRY_RECORDED',
      row,
      try: {
        itemId: t.slotId,
        kind: 'first',
        round: 0,
        practiceOnly: false,
        isCorrect: false,
        partIndex: 0,
      },
    })
    plan = { ...plan, ...patch, rowVersion: (plan.rowVersion ?? 0) + 1 } as SessionPlan
  })
  return plan
}

const itemOnScreen = () =>
  document.querySelector('[data-element="problem-container"]')?.getAttribute('data-item-id')
const paused = () => document.querySelector('[data-component="session-paused-modal"]')

/** Let the item on screen run out of time, then its wrong feedback pass */
function letTimeOut() {
  act(() => {
    vi.advanceTimersByTime(LIMIT)
  })
}
function passFeedback() {
  act(() => {
    vi.advanceTimersByTime(WRONG_FEEDBACK)
  })
}
function answer(digit: string) {
  act(() => {
    fireEvent.keyDown(document, { key: digit })
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('a time-up is a wrong try with no answer', () => {
  it('is sent with outcome timeout, shown wrong, and moves on at a wrong try’s pace', () => {
    const onAnswer = renderShell()
    expect(itemOnScreen()).toBe('f0')
    letTimeOut()
    expect(onAnswer).toHaveBeenCalledTimes(1)
    const sent = onAnswer.mock.calls[0][0]
    expect(sent).toMatchObject({ outcome: 'timeout', studentAnswer: 0, isCorrect: false })
    expect(sent.slotId).toBe('f0')
    // A wrong try's feedback: the verdict, the time-up words, the answer shown
    const root = document.querySelector('[data-component="active-session"]')
    expect(root?.getAttribute('data-phase')).toBe('showingFeedback')
    expect(
      document.querySelector('[data-element="friends-answer"]')?.getAttribute('data-verdict')
    ).toBe('incorrect')
    expect(screen.getByText("Time's up.")).toBeTruthy()
    // Still there just before a wrong try's 1500 ms; gone at it
    act(() => {
      vi.advanceTimersByTime(WRONG_FEEDBACK - 1)
    })
    expect(itemOnScreen()).toBe('f0')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(itemOnScreen()).toBe('f1')
  })
})

describe('an unattended part stops itself', () => {
  it(`pauses on the ${UNATTENDED_TIMEOUTS}rd time-up in a row, with the paused screen’s own reason`, () => {
    const onAnswer = renderShell()
    letTimeOut()
    passFeedback()
    letTimeOut()
    passFeedback()
    expect(paused()).toBeNull()
    letTimeOut()
    expect(onAnswer).toHaveBeenCalledTimes(3)
    expect(onAnswer.mock.calls.map((c) => c[0].outcome)).toEqual(['timeout', 'timeout', 'timeout'])
    expect(paused()).not.toBeNull()
    // The auto-pause words, and no rhythm explanation (no stats)
    expect(document.querySelector('[data-element="rhythm-explanation"]')).toBeNull()
    expect(screen.getByText('▶️ Keep Going!')).toBeTruthy()

    // While paused nothing is sent and the screen stays on the third item
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(onAnswer).toHaveBeenCalledTimes(3)
    expect(itemOnScreen()).toBe('f2')
    expect(paused()).not.toBeNull()

    // Keep Going: the held step runs, the next item is up and its clock runs
    act(() => {
      fireEvent.click(screen.getByText('▶️ Keep Going!'))
    })
    expect(paused()).toBeNull()
    expect(itemOnScreen()).toBe('f3')
    letTimeOut()
    expect(onAnswer).toHaveBeenCalledTimes(4)
  })

  it('does not pause on two, an answer, then two more', () => {
    const onAnswer = renderShell()
    letTimeOut()
    passFeedback()
    letTimeOut()
    passFeedback()
    answer('3')
    expect(onAnswer).toHaveBeenCalledTimes(3)
    expect(onAnswer.mock.calls[2][0].outcome).not.toBe('timeout')
    act(() => {
      vi.advanceTimersByTime(WRONG_FEEDBACK)
    })
    letTimeOut()
    passFeedback()
    letTimeOut()
    passFeedback()
    expect(onAnswer).toHaveBeenCalledTimes(5)
    expect(paused()).toBeNull()
  })

  it('takes three more after Keep Going', () => {
    const onAnswer = renderShell()
    for (let i = 0; i < 3; i++) {
      letTimeOut()
      if (i < 2) passFeedback()
    }
    expect(paused()).not.toBeNull()
    act(() => {
      fireEvent.click(screen.getByText('▶️ Keep Going!'))
    })
    // Resumed at once: the third's feedback runs its course, then the next item
    passFeedback()
    expect(itemOnScreen()).toBe('f3')
    letTimeOut()
    passFeedback()
    letTimeOut()
    passFeedback()
    expect(onAnswer).toHaveBeenCalledTimes(5)
    expect(paused()).toBeNull()
    letTimeOut()
    expect(onAnswer).toHaveBeenCalledTimes(6)
    expect(paused()).not.toBeNull()
  })

  it('stays paused when the server’s plan for the third arrives behind the paused screen', () => {
    const initial = friendsPlan(12)
    const onAnswer = renderShell(initial)
    letTimeOut()
    passFeedback()
    letTimeOut()
    passFeedback()
    letTimeOut()
    expect(paused()).not.toBeNull()
    // The replies land: the page shows the server's plan, its cursor past the third
    act(() => {
      showPlan(
        serverPlanAfter(
          initial,
          onAnswer.mock.calls.map((c) => c[0])
        )
      )
    })
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(paused()).not.toBeNull()
    expect(onAnswer).toHaveBeenCalledTimes(3)
    act(() => {
      fireEvent.click(screen.getByText('▶️ Keep Going!'))
    })
    expect(paused()).toBeNull()
    expect(itemOnScreen()).toBe('f3')
    letTimeOut()
    expect(onAnswer).toHaveBeenCalledTimes(4)
    expect(onAnswer.mock.calls[3][0].slotId).toBe('f3')
  })
})
