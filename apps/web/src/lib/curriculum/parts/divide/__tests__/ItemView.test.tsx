/**
 * Divide's item view (multiply-divide §7.3, §10, T17): digits go to the box
 * in focus, Enter in the quotient box moves to the remainder box and Enter
 * there submits `{ quotient, remainder }`; a wrong answer names its slip;
 * the idle pause fires at `max(90 s, 3 × secondsPerItem)` and restarts on a
 * key press. Rendered in the real shell (its answer channel and
 * lifecycle), every write held so a try's count is the shell's `onAnswer`
 * calls; fake timers.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RETRY_TRANSITION_COUNTDOWN_MS } from '@/components/practice/session/RetryTransitionScreen'
import { SessionShell } from '@/components/practice/session/SessionShell'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import { calculateAutoPauseInfo } from '@/components/practice/autoPauseCalculator'
import type { BroadcastState } from '@/components/practice/session/types'
import type { SessionPlan, SlotResult } from '@/db/schema/session-plans'
import { tenProblemSession } from '@/test/fixtures/session-report'
import {
  padKey,
  padState,
  pressPadKey,
  renderWithAnswerPad,
} from '@/components/practice/input/__tests__/testPad'
import { answerOfBoxes, lastTimeOf } from '../browser/ItemView'
import type { DividePart } from '../content'
import { divideIdleMs } from '../levels'

const spring = vi.hoisted(() => ({ onRest: null as null | (() => void) }))
vi.mock('@react-spring/web', async () => {
  const { createElement, forwardRef } = await import('react')
  const value = (v: unknown) => ({ to: () => v, get: () => v })
  return {
    animated: {
      div: forwardRef<HTMLDivElement, Record<string, unknown>>(({ style: _s, ...rest }, ref) =>
        createElement('div', { ...rest, ref })
      ),
    },
    useSpring: () => [
      { x: value(0), outgoingOpacity: value(1), activeOpacity: value(1) },
      {
        set: () => {},
        start: (o?: { onRest?: () => void }) => {
          if (o?.onRest) spring.onRest = o.onRest
        },
      },
    ],
  }
})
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
    setBottomOffset: vi.fn(),
    setRightOffset: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

function dividePlan(level: number, showRemainder = level > 1): SessionPlan {
  const part: DividePart = {
    kind: 'divide',
    presentation: 'divide',
    partNumber: 1,
    content: {
      level,
      rods: 4,
      showRemainder,
      items: [
        { itemId: 'd0', dividend: 86, divisor: 4 },
        { itemId: 'd1', dividend: 75, divisor: 3 },
      ],
    },
  }
  return {
    ...tenProblemSession().plan,
    id: 'divide-view-plan',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
  } as unknown as SessionPlan
}

type Sent = {
  studentAnswer: unknown
  slotId: string
  payload?: unknown
  tryId: string
  responseTimeMs: number
  wasIdleCapped?: boolean
  capThresholdMs?: number
}

function renderView(
  level = 5,
  opts: {
    plan?: SessionPlan
    historicalResults?: SlotResult[]
    onBroadcastStateChange?: (s: BroadcastState | null) => void
    /** The session's answer pad in the tree (A40) */
    pad?: boolean
  } = {}
) {
  const onAnswer = vi.fn((_r: Sent) => new Promise<RecordReply | null>(() => {}))
  const client = new QueryClient()
  const view = (plan: SessionPlan) => (
    <QueryClientProvider client={client}>
      <SessionShell
        plan={plan}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        historicalResults={opts.historicalResults}
        onBroadcastStateChange={opts.onBroadcastStateChange}
      />
    </QueryClientProvider>
  )
  const { rerender } = (opts.pad ? renderWithAnswerPad : render)(
    view(opts.plan ?? dividePlan(level))
  )
  return { onAnswer, rerender: (plan: SessionPlan) => rerender(view(plan)) }
}

const q = (selector: string) => document.querySelector(selector)
const box = (which: 'quotient' | 'remainder') => q(`[data-element="divide-${which}-box"]`)
const paused = () => q('[data-component="session-paused-modal"]') !== null
const press = (key: string) =>
  act(() => {
    fireEvent.keyDown(document, { key })
  })
const type = (keys: string) => {
  for (const k of keys) press(k)
}
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })

beforeEach(() => {
  vi.useFakeTimers()
  spring.onRest = null
})
afterEach(() => {
  vi.useRealTimers()
})

describe('DivideItemView — the two boxes (§7.3)', () => {
  it('types into the quotient box; Enter moves to the remainder box; Enter there submits the pair', () => {
    const { onAnswer } = renderView()
    expect(box('quotient')?.getAttribute('data-focused')).toBe('true')
    type('20')
    expect(box('quotient')?.textContent).toBe('20')
    press('Enter')
    expect(onAnswer).not.toHaveBeenCalled()
    expect(box('remainder')?.getAttribute('data-focused')).toBe('true')
    type('6')
    expect(box('remainder')?.textContent).toBe('6')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({
      slotId: 'd0',
      studentAnswer: { quotient: 20, remainder: 6 },
      payload: { kind: 'divide', presentation: 'divide' },
    })
    // A wrong answer names its slip (DV-E1), in the copy row's words
    expect(q('[data-element="divide-slip"]')?.getAttribute('data-slip')).toBe('remainder-too-big')
    expect(q('[data-element="divide-slip-strong"]')?.textContent).toBe('6 is not smaller than 4:')
    expect(q('[data-element="divide-slip-rest"]')?.textContent).toBe('4 fits one more time.')
    expect(q('[data-component="divide-feedback"]')?.textContent).toMatch(/^Not quite\./)
    // No button on the feedback
    expect(q('[data-component="divide-feedback"] button')).toBeNull()
  })

  it('answerOfBoxes reads empty, non-digit, leading-zero and too-long input', () => {
    // Nothing to send without a quotient
    expect(answerOfBoxes({ quotient: '', remainder: '' })).toBeNull()
    expect(answerOfBoxes({ quotient: '', remainder: '3' })).toBeNull()
    // A leading zero reads as the number
    expect(answerOfBoxes({ quotient: '021', remainder: '06' })).toEqual({
      quotient: 21,
      remainder: 6,
    })
    // Anything but digits
    for (const quotient of ['x', '2 1', '-3', '1.5', '1e3']) {
      expect(answerOfBoxes({ quotient, remainder: '' })).toBeNull()
    }
    expect(answerOfBoxes({ quotient: '21', remainder: 'r' })).toBeNull()
    // Four digits a box (MAX_ANSWER_DIGITS); five is too long
    expect(answerOfBoxes({ quotient: '9999', remainder: '9999' })).toEqual({
      quotient: 9999,
      remainder: 9999,
    })
    expect(answerOfBoxes({ quotient: '12345', remainder: '' })).toBeNull()
    expect(answerOfBoxes({ quotient: '1', remainder: '12345' })).toBeNull()
  })

  it('a tap focuses a box; an empty remainder is 0', () => {
    const { onAnswer } = renderView()
    act(() => {
      fireEvent.click(box('remainder')!)
    })
    expect(box('remainder')?.getAttribute('data-focused')).toBe('true')
    act(() => {
      fireEvent.click(box('quotient')!)
    })
    type('25')
    press('Enter')
    press('Enter')
    expect(onAnswer.mock.calls[0][0].studentAnswer).toEqual({ quotient: 25, remainder: 0 })
    expect(answerOfBoxes({ quotient: '3', remainder: '' })).toEqual({ quotient: 3, remainder: 0 })
  })

  it('level 1 has one box, and Enter submits from it', () => {
    const { onAnswer } = renderView(1)
    expect(box('remainder')).toBeNull()
    type('21')
    press('Enter')
    expect(onAnswer.mock.calls[0][0].studentAnswer).toEqual({ quotient: 21, remainder: 0 })
  })
})

describe('DivideItemView — keys and a screen reader (review 2026-11-30)', () => {
  const focused = () =>
    box('remainder')?.getAttribute('data-focused') === 'true' ? 'remainder' : 'quotient'

  it('Backspace in an empty remainder box goes back to the quotient box', () => {
    renderView()
    type('21')
    press('Enter')
    type('3')
    press('Backspace')
    expect(focused()).toBe('remainder')
    expect(box('remainder')?.getAttribute('aria-label')).toBe('Remainder: empty')
    press('Backspace')
    expect(focused()).toBe('quotient')
    expect(box('quotient')?.textContent).toBe('21')
    press('Backspace')
    expect(box('quotient')?.textContent).toBe('2')
  })

  it('Tab and Shift+Tab move between the boxes', () => {
    renderView()
    const tab = (shiftKey: boolean) =>
      act(() => {
        fireEvent.keyDown(document, { key: 'Tab', shiftKey })
      })
    tab(false)
    expect(focused()).toBe('remainder')
    tab(false)
    expect(focused()).toBe('remainder')
    tab(true)
    expect(focused()).toBe('quotient')
    tab(true)
    expect(focused()).toBe('quotient')
  })

  it('Enter or ✓ with an empty quotient stays in the quotient box and does nothing else', () => {
    const { onAnswer } = renderView()
    press('Enter')
    expect(focused()).toBe('quotient')
    act(() => {
      fireEvent.click(box('remainder')!)
    })
    type('2')
    press('Enter')
    expect(focused()).toBe('quotient')
    expect(box('remainder')?.textContent).toBe('2')
    const check = q('[data-action="divide-check"]') as HTMLButtonElement | null
    if (check) {
      act(() => {
        fireEvent.click(check)
      })
    }
    expect(onAnswer).not.toHaveBeenCalled()
  })

  it('Enter in the quotient moves on; Enter in the remainder submits, an empty one as 0', () => {
    const { onAnswer } = renderView()
    type('21')
    press('Enter')
    expect(focused()).toBe('remainder')
    expect(onAnswer).not.toHaveBeenCalled()
    press('Enter')
    expect(onAnswer.mock.calls[0][0].studentAnswer).toEqual({ quotient: 21, remainder: 0 })
  })

  it('the boxes have names in kid words and are reachable by Tab', () => {
    renderView()
    type('21')
    expect(box('quotient')?.getAttribute('aria-label')).toBe('Answer: 21')
    expect(box('remainder')?.getAttribute('aria-label')).toBe('Remainder: empty')
    expect(box('quotient')?.getAttribute('tabindex')).toBe('0')
    expect(box('remainder')?.getAttribute('tabindex')).toBe('0')
    // Focus by Tab lands the keys in the box
    act(() => {
      fireEvent.focus(box('remainder')!)
    })
    expect(focused()).toBe('remainder')
  })

  it('a polite live region says the verdict and the slip line', () => {
    renderView()
    const region = () => q('[data-element="divide-announce"]')
    // An <output>: role status by default
    expect(region()?.tagName).toBe('OUTPUT')
    expect(region()?.getAttribute('aria-live')).toBe('polite')
    expect(region()?.textContent).toBe('')
    type('20')
    press('Enter')
    type('6')
    press('Enter')
    expect(region()?.textContent).toBe('Not quite. 6 is not smaller than 4: 4 fits one more time.')
  })

  it('a right answer is announced as Correct!', () => {
    renderView()
    type('21')
    press('Enter')
    type('2')
    press('Enter')
    expect(q('[data-element="divide-announce"]')?.textContent).toBe('Correct!')
  })
})

describe('DivideItemView — the answer-time cap (§10)', () => {
  it("caps a try at the kind's idle pause, not arithmetic's threshold", () => {
    // Six quick tries: arithmetic's threshold is its 30 s floor
    const quick = Array.from({ length: 6 }, (_, i) => ({
      ...tenProblemSession().plan.results[0],
      slotIndex: i,
      responseTimeMs: 2000,
    })) as SlotResult[]
    expect(calculateAutoPauseInfo(quick).threshold).toBe(30_000)
    const { onAnswer } = renderView(5, { historicalResults: quick })
    tick(60_000)
    type('21')
    press('Enter')
    type('2')
    press('Enter')
    // Arithmetic's cap would have cut this to 30 s and flagged it
    expect(onAnswer.mock.calls[0][0].responseTimeMs).toBe(60_000)
    expect(onAnswer.mock.calls[0][0].wasIdleCapped).not.toBe(true)
  })
})

describe('DivideItemView — Show me (DV-H1)', () => {
  it('is absent on a first try and present in a retry round', () => {
    renderView()
    expect(q('[data-action="divide-show-me"]')).toBeNull()
  })

  it('shows in a retry round', () => {
    const plan = {
      ...dividePlan(5),
      partStates: {
        '0': {
          slotIndex: 2,
          retry: {
            currentEpoch: 1,
            pendingRetries: [],
            currentEpochItems: [{ slotId: 'd0', originalSlotIndex: 0, epochNumber: 1 }],
            currentRetryIndex: 0,
          },
        },
      },
    } as unknown as SessionPlan
    renderView(5, { plan })
    expect(q('[data-element="retry-indicator"]')?.getAttribute('data-round')).toBe('1')
    expect(q('[data-action="divide-show-me"]')).not.toBeNull()
  })
  it('Show me opens in the shared problem area, at its top, and closes back to the item', () => {
    const plan = {
      ...dividePlan(5),
      partStates: {
        '0': {
          slotIndex: 2,
          retry: {
            currentEpoch: 1,
            pendingRetries: [],
            currentEpochItems: [{ slotId: 'd0', originalSlotIndex: 0, epochNumber: 1 }],
            currentRetryIndex: 0,
          },
        },
      },
    } as unknown as SessionPlan
    renderView(5, { plan })
    // Past the round's interlude
    tick(RETRY_TRANSITION_COUNTDOWN_MS + 1000)
    expect((q('[data-action="divide-show-me"]') as HTMLButtonElement).disabled).toBe(false)
    const area = q('[data-section="problem-area"]') as HTMLElement
    expect(area.getAttribute('data-help')).toBe('closed')
    area.scrollTop = 120
    act(() => {
      fireEvent.click(q('[data-action="divide-show-me"]') as Element)
    })
    // The same box, now holding the steps, scrolled to its top
    expect(q('[data-section="problem-area"]')).toBe(area)
    expect(area.getAttribute('data-help')).toBe('open')
    expect(area.scrollTop).toBe(0)
    expect(area.querySelector('[data-component="step-help"]')).not.toBeNull()
    expect(q('[data-element="divide-help-scroll"]')).toBeNull()
    act(() => {
      fireEvent.click(q('[data-action="step-help-close"]') as Element)
    })
    expect(area.getAttribute('data-help')).toBe('closed')
    expect(q('[data-component="step-help"]')).toBeNull()
  })

  it("the answer pad: ✓ is Enter; while Show me is open the pad's region yields to it", () => {
    const plan = {
      ...dividePlan(5),
      partStates: {
        '0': {
          slotIndex: 2,
          retry: {
            currentEpoch: 1,
            pendingRetries: [],
            currentEpochItems: [{ slotId: 'd0', originalSlotIndex: 0, epochNumber: 1 }],
            currentRetryIndex: 0,
          },
        },
      },
    } as unknown as SessionPlan
    renderView(5, { plan, pad: true })
    tick(RETRY_TRANSITION_COUNTDOWN_MS + 1000)
    expect(padState()).toEqual({ keys: 'full', enabled: true, collapsed: false })
    expect(padKey('submit')?.hasAttribute('disabled')).toBe(false)
    pressPadKey('3')
    pressPadKey('submit')
    expect(box('quotient')?.textContent).toBe('3')
    expect(box('remainder')?.getAttribute('data-focused')).toBe('true')

    act(() => {
      fireEvent.click(q('[data-action="divide-show-me"]') as Element)
    })
    expect(padState()).toEqual({ keys: 'none', enabled: false, collapsed: true })
    act(() => {
      fireEvent.click(q('[data-action="step-help-close"]') as Element)
    })
    expect(padState()).toEqual({ keys: 'full', enabled: true, collapsed: false })
  })
})

describe("DivideItemView — the watcher's slip is the server's (§7.4)", () => {
  it('the broadcast carries no slip until the try is stored, then the stored one', () => {
    const states: Array<BroadcastState | null> = []
    const { onAnswer, rerender } = renderView(5, { onBroadcastStateChange: (s) => states.push(s) })
    type('20')
    press('Enter')
    type('6')
    press('Enter')
    const stored = () =>
      (states.at(-1)?.presentationState as { stored?: { slip: string | null } } | undefined)?.stored
    expect(states.at(-1)?.phase).toBe('feedback')
    expect(stored()).toBeUndefined()
    const sent = onAnswer.mock.calls[0][0]
    const plan = dividePlan(5)
    // The server named a different slip than the screen would: the server's is what rides
    rerender({
      ...plan,
      results: [
        {
          ...tenProblemSession().plan.results[0],
          partNumber: 1,
          slotId: 'd0',
          tryId: sent.tryId,
          isCorrect: false,
          payload: {
            kind: 'divide',
            said: { quotient: 20, remainder: 6 },
            slip: 'quotient-rod-off',
          },
        },
      ],
    } as unknown as SessionPlan)
    expect(stored()).toEqual({ slip: 'quotient-rod-off' })
  })
})

describe('DivideItemView — the idle pause (§10, T17)', () => {
  it('pauses at max(90 s, 3 × secondsPerItem), restarted by a key press', () => {
    const idle = divideIdleMs(5)
    // Level 5: 45 s an item
    expect(idle).toBe(135_000)
    renderView(5)
    tick(idle - 1000)
    expect(paused()).toBe(false)
    press('2')
    tick(idle - 1000)
    expect(paused()).toBe(false)
    tick(1000)
    expect(paused()).toBe(true)
  })

  it('holds while the tab is hidden, and starts over when it shows', () => {
    const setHidden = (hidden: boolean) =>
      act(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => (hidden ? 'hidden' : 'visible'),
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })
    try {
      const idle = divideIdleMs(5)
      renderView(5)
      tick(60_000)
      setHidden(true)
      tick(idle * 2)
      expect(paused()).toBe(false)
      setHidden(false)
      tick(idle - 1)
      expect(paused()).toBe(false)
      tick(1)
      expect(paused()).toBe(true)
    } finally {
      setHidden(false)
    }
  })

  it('is never shorter than 90 s', () => {
    expect(divideIdleMs(1)).toBe(90_000)
    expect(divideIdleMs(10)).toBe(210_000)
  })
})

describe('the line the item comes back under (DV7)', () => {
  it("is the server's slip on the item's last try", () => {
    const plan = {
      results: [
        {
          partNumber: 1,
          slotId: 'd0',
          payload: {
            kind: 'divide',
            said: { quotient: 20, remainder: 6 },
            slip: 'remainder-too-big',
          },
        },
      ],
    } as unknown as SessionPlan
    expect(lastTimeOf(plan, 1, 'd0', { dividend: 86, divisor: 4 })).toBe(
      'Last time: 6 is not smaller than 4: 4 fits one more time.'
    )
    expect(lastTimeOf(plan, 1, 'd1', { dividend: 75, divisor: 3 })).toBeNull()
  })
})
