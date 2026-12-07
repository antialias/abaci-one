/**
 * Flash's give-up (A48) in the real shell, the flash on fake timers: the
 * shrugging button comes with Watch again once the flash is done (never
 * during it); a tap records the try as a skip whose payload says `gaveUp`,
 * the hands go up and then the character looks at the total, shown calmly
 * (no wrong verdict, no feedback line); ✓ with nothing typed plays Watch
 * again first, then gives up; with digits typed ✓ is a plain answer. A
 * held Enter (key repeats) never plays Watch again nor gives up. During a
 * do-over the button, as any skip there, cancels the do-over and records
 * nothing.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UP_MS } from '@/components/practice/give-up/useShrugMoments'
import { moveBeads } from '@/components/practice/input/__tests__/abacusDockStub'
import {
  memoryFace,
  memoryVisibility,
  pressPadKey,
  renderWithAnswerPad,
} from '@/components/practice/input/__tests__/testPad'
import { SessionShell } from '@/components/practice/session/SessionShell'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { ActiveRedo } from '@/components/practice/session/types'
import type { SessionPlan, SlotResult } from '@/db/schema/session-plans'
import { tenProblemSession } from '@/test/fixtures/session-report'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({
    isDockedByUser: false,
    requestDock: vi.fn(),
    undock: vi.fn(),
    dock: vi.fn(),
    setDockedValue: vi.fn(),
    visionConfig: { enabled: false, remoteCameraSessionId: null },
    setVisionRemoteSession: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/components/practice/input/AbacusDock', async () => ({
  AbacusDock: (await import('@/components/practice/input/__tests__/abacusDockStub')).AbacusDockStub,
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }
const TERMS = [3, 4, 2]

function flashPlan(): SessionPlan {
  const part = {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'flash_anzan',
    presentation: 'flash_anzan',
    format: 'vertical',
    useAbacus: false,
    estimatedMinutes: 2,
    level: 3,
    pacing: { perTermMs: 500 },
    slots: [TERMS, [5, 1, 2]].map((terms, index) => ({
      slotId: `f${index}`,
      index,
      purpose: 'focus',
      constraints: {},
      problem: {
        terms,
        answer: terms.reduce((a, b) => a + b, 0),
        skillsRequired: ['basic.directAddition'],
      },
    })),
  }
  return {
    ...tenProblemSession().plan,
    id: 'flash-give-up-plan',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
  } as unknown as SessionPlan
}

type Sent = {
  studentAnswer: number
  slotId: string
  outcome?: string
  isCorrect?: boolean
  payload?: Record<string, unknown>
}

/** The plan after a wrong answer to the first problem: the kid is on the second */
function afterAWrongFirst(): { plan: SessionPlan; redo: ActiveRedo } {
  const plan = flashPlan()
  const slot = (plan.parts[0] as unknown as { slots: { slotId: string; problem: object }[] })
    .slots[0]
  const wrong = {
    tryId: 'try-0',
    partNumber: 1,
    slotIndex: 0,
    slotId: slot.slotId,
    problem: slot.problem,
    studentAnswer: 8,
    isCorrect: false,
    responseTimeMs: 3000,
    timestamp: new Date('2026-12-06T10:00:00.000Z'),
    kind: 'first',
    round: 0,
    practiceOnly: false,
  } as unknown as SlotResult
  return {
    plan: { ...plan, results: [wrong], partStates: { '0': { slotIndex: 1 } } } as SessionPlan,
    redo: {
      isActive: true,
      partIndex: 0,
      itemId: slot.slotId,
      linearIndex: 0,
      originalResult: wrong,
    },
  }
}

function renderView(
  redoOf?: { plan: SessionPlan; redo: ActiveRedo },
  face: 'keys' | 'abacus' = 'keys'
) {
  const onAnswer = vi.fn((_r: Sent) => new Promise<RecordReply | null>(() => {}))
  const onRecordRedo = vi.fn(() => new Promise<RecordReply | null>(() => {}))
  const onCancelRedo = vi.fn()
  const client = new QueryClient()
  renderWithAnswerPad(
    <QueryClientProvider client={client}>
      <SessionShell
        plan={redoOf?.plan ?? flashPlan()}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        covered={false}
        manualPauseRequest={false}
        onManualPauseHandled={() => {}}
        {...(redoOf ? { redoState: redoOf.redo, onRecordRedo, onCancelRedo } : {})}
      />
    </QueryClientProvider>,
    memoryVisibility(),
    memoryFace(face)
  )
  return { onAnswer, onRecordRedo, onCancelRedo }
}

/** A physical Enter; `repeat` as a held key sends it */
function enter(repeat: boolean) {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true }))
  })
}

const q = <E extends Element = Element>(sel: string) => document.querySelector<E>(sel)
const flashStep = () => q('[data-presentation="flash_anzan"]')?.getAttribute('data-flash')
const giveUp = () => q<HTMLButtonElement>('[data-action="give-up"]')
const answerBox = () => q('[data-element="flash-answer"]')
function advance(ms: number) {
  let left = ms
  while (left > 0) {
    const step = Math.min(50, left)
    act(() => {
      vi.advanceTimersByTime(step)
    })
    left -= step
  }
}
/** The flash runs to its end */
function flashEnds() {
  advance(5000)
  expect(flashStep()).toBe('done')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 300,
  })
})
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth')
  vi.useRealTimers()
})

describe('Flash: the give-up button (A48)', () => {
  it('comes with Watch again once the flash is done, never during it, at the shrug', () => {
    renderView()
    advance(600)
    expect(flashStep()).not.toBe('done')
    expect(giveUp()).toBeNull()
    expect(q('[data-action="flash-again"]')).toBeNull()
    flashEnds()
    expect(q('[data-action="flash-again"]')).not.toBeNull()
    expect(giveUp()).not.toBeNull()
    expect(giveUp()?.getAttribute('data-pose')).toBe('shrug')
    expect(giveUp()?.getAttribute('aria-label')).toBe('I give up')
    // On the answer's right (Watch again is on its left), out of the row's flow
    const row = q('[data-element="paced-answer-row"]')!
    expect(row.lastElementChild?.getAttribute('data-element')).toBe('give-up-slot')
  })

  it('a tap records a give-up (a skip saying gaveUp), shows the total calmly, then looks at it', () => {
    const { onAnswer } = renderView()
    flashEnds()
    act(() => {
      fireEvent.click(giveUp()!)
    })
    expect(onAnswer).toHaveBeenCalledTimes(1)
    const sent = onAnswer.mock.calls[0][0]
    expect(sent).toMatchObject({
      slotId: 'f0',
      outcome: 'skipped',
      isCorrect: false,
      studentAnswer: 9,
    })
    expect(sent.payload).toMatchObject({
      kind: 'arithmetic',
      presentation: 'flash_anzan',
      gaveUp: true,
      replays: 0,
    })
    // The total in the box, with no verdict's colour, and no feedback line
    expect(answerBox()?.textContent).toContain('9')
    expect(answerBox()?.getAttribute('data-verdict')).toBe('none')
    expect(q('[data-element="practice-feedback"]')).toBeNull()
    expect(q('[data-gave-up="true"]')).not.toBeNull()
    // Hands up at once, held, then a look at the total; no second tap is taken
    expect(giveUp()?.getAttribute('data-pose')).toBe('up')
    expect(giveUp()?.disabled).toBe(true)
    advance(UP_MS - 50)
    expect(giveUp()?.getAttribute('data-pose')).toBe('up')
    advance(100)
    expect(giveUp()?.getAttribute('data-pose')).toBe('look')
    act(() => {
      fireEvent.click(giveUp()!)
    })
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('✓ with nothing typed: Watch again first, then a give-up', () => {
    const { onAnswer } = renderView()
    flashEnds()
    pressPadKey('submit')
    expect(onAnswer).not.toHaveBeenCalled()
    expect(flashStep()).not.toBe('done')
    expect(q('[data-presentation="flash_anzan"]')?.getAttribute('data-again')).toBe('1')
    flashEnds()
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ outcome: 'skipped', isCorrect: false })
    expect(onAnswer.mock.calls[0][0].payload).toMatchObject({ gaveUp: true, again: 1 })
  })

  it('✓ with nothing typed after Watch again was tapped: a give-up at once', () => {
    const { onAnswer } = renderView()
    flashEnds()
    act(() => {
      fireEvent.click(q('[data-action="flash-again"]')!)
    })
    flashEnds()
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].payload).toMatchObject({ gaveUp: true })
  })

  it('a held Enter never plays Watch again nor gives up; a fresh press does', () => {
    const { onAnswer } = renderView()
    const again = () => q('[data-presentation="flash_anzan"]')?.getAttribute('data-again')
    flashEnds()
    enter(true)
    expect(again()).not.toBe('1')
    expect(flashStep()).toBe('done')
    // A fresh press plays it again; the key held through the replay does nothing after it
    enter(false)
    expect(again()).toBe('1')
    flashEnds()
    enter(true)
    enter(true)
    expect(onAnswer).not.toHaveBeenCalled()
    expect(giveUp()?.getAttribute('data-pose')).toBe('shrug')
    // A fresh press gives up
    enter(false)
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].payload).toMatchObject({ gaveUp: true })
  })

  it('during a do-over: the button cancels the do-over and records nothing (as any skip there)', () => {
    const { onAnswer, onRecordRedo, onCancelRedo } = renderView(afterAWrongFirst())
    flashEnds()
    expect(q('[data-presentation="flash_anzan"]')).not.toBeNull()
    expect(giveUp()).not.toBeNull()
    act(() => {
      fireEvent.click(giveUp()!)
    })
    expect(onCancelRedo).toHaveBeenCalledTimes(1)
    expect(onAnswer).not.toHaveBeenCalled()
    expect(onRecordRedo).not.toHaveBeenCalled()
  })

  it('a wrong answer (A50): the right total shows at once, as a last round’s miss shows it', () => {
    const { onAnswer } = renderView()
    flashEnds()
    pressPadKey('8')
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(q('[data-gave-up="true"]')).toBeNull()
    expect(answerBox()?.getAttribute('data-verdict')).toBe('incorrect')
    const feedback = q('[data-element="practice-feedback"]')
    expect(feedback?.textContent).toBe('The answer was 9')
  })

  it('with digits typed, ✓ is a plain answer', () => {
    const { onAnswer } = renderView()
    flashEnds()
    pressPadKey('8')
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    const sent = onAnswer.mock.calls[0][0]
    expect(sent).toMatchObject({ slotId: 'f0', studentAnswer: 8 })
    expect(sent.outcome).toBeUndefined()
    expect(sent.payload?.gaveUp).toBeUndefined()
  })

  it('the try carries its record of its digits (A51): erasures counted, nothing refused', () => {
    const { onAnswer } = renderView()
    flashEnds()
    pressPadKey('backspace') // nothing to erase: not counted
    pressPadKey('8')
    pressPadKey('backspace')
    pressPadKey('9')
    pressPadKey('submit')
    expect(onAnswer.mock.calls[0][0].payload?.entry).toEqual({ refused: [], backspaces: 1 })
  })

  it('an answer set on the beads carries none, even after an erasure on the keys (A51)', () => {
    const { onAnswer } = renderView(undefined, 'abacus')
    flashEnds()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '8', bubbles: true }))
    })
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    })
    moveBeads(9)
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0]).toMatchObject({ studentAnswer: 9 })
    expect(onAnswer.mock.calls[0][0].payload?.entry).toBeUndefined()
  })

  it('a give-up carries the record of what was typed and erased before it (A51)', () => {
    const { onAnswer } = renderView()
    flashEnds()
    pressPadKey('8')
    pressPadKey('backspace')
    act(() => {
      fireEvent.click(giveUp()!)
    })
    expect(onAnswer.mock.calls[0][0].payload).toMatchObject({
      gaveUp: true,
      entry: { refused: [], backspaces: 1 },
    })
  })
})
