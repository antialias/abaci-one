/**
 * Divide's three result views (multiply-divide §7.3, §7.4, §11), each for
 * a right answer, a wrong one with a slip, a wrong one without, and a
 * skip: the kid's feedback card, the watcher's view, and the summary's try
 * card. The watcher and the card read the slip the server stored, never a
 * recomputation.
 */
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { BroadcastState } from '@/components/practice/session/types'
import type { SlotResult } from '@/db/schema/session-plans'
import { divideSlipOf } from '../../soroban/slips'
import { DivideFeedback } from '../browser/Feedback'
import { DivideObserverView } from '../browser/ObserverView'
import { DivideTryCard } from '../browser/TryCard'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))

const problem = { dividend: 86, divisor: 4 }
const slipped = { quotient: 20, remainder: 6 }
// Wrong, and no slip the engine names
const plain = { quotient: 17, remainder: 3 }
const SLIP_LINE = '6 is not smaller than 4: 4 fits one more time.'

const q = (c: Element, selector: string) => c.querySelector(selector)

describe('the preconditions', () => {
  it('20 r 6 is remainder-too-big; 17 r 3 names no slip', () => {
    expect(divideSlipOf(86, 4, slipped)).toBe('remainder-too-big')
    expect(divideSlipOf(86, 4, plain)).toBeNull()
  })
})

describe('DivideFeedback (§7.3)', () => {
  const card = (said: typeof slipped | null, showAnswer = false) =>
    render(
      <DivideFeedback
        problem={problem}
        said={said}
        showAnswer={showAnswer}
        showRemainder
        isDark={false}
      />
    ).container

  it('wrong with a slip: "Not quite." and the slip line in its two weights', () => {
    const c = card(slipped)
    expect(c.textContent).toMatch(/^Not quite\./)
    expect(q(c, '[data-element="divide-slip"]')?.getAttribute('data-slip')).toBe(
      'remainder-too-big'
    )
    expect(q(c, '[data-element="divide-slip-strong"]')?.textContent).toBe(
      '6 is not smaller than 4:'
    )
  })

  it('wrong without a slip: the heading alone', () => {
    const c = card(plain)
    expect(c.textContent).toBe('Not quite.')
    expect(q(c, '[data-element="divide-slip"]')).toBeNull()
  })

  it('skipped: nothing typed, the answer shown, no slip', () => {
    const c = card(null, true)
    expect(c.textContent).toBe('The answer was 21 r 2')
    expect(q(c, '[data-element="divide-slip"]')).toBeNull()
  })
})

function watched(over: Partial<BroadcastState>, stored?: { slip: string | null }): BroadcastState {
  return {
    currentProblem: { terms: [86, 4], answer: 21 },
    slotId: 'd0',
    phase: 'feedback',
    studentAnswer: '',
    isCorrect: null,
    startedAt: 0,
    purpose: 'focus',
    item: { partIndex: 0, itemId: 'd0', doOver: false, round: 0 },
    presentationState: {
      op: '÷',
      remainder: 2,
      showRemainder: true,
      ...(stored ? { stored } : {}),
    },
    ...over,
  } as BroadcastState
}

describe('DivideObserverView (§7.4)', () => {
  const view = (state: BroadcastState) =>
    render(<DivideObserverView state={state} presentation="divide" isDark={false} />).container
  const slipOf = (c: Element) =>
    q(c, '[data-component="divide-feedback"] [data-element="divide-slip"]')

  it('right: the verdict, no slip line', () => {
    const c = view(watched({ studentAnswer: '21 r 2', isCorrect: true }, { slip: null }))
    expect(q(c, '[data-element="practice-feedback"]')).not.toBeNull()
    expect(slipOf(c)).toBeNull()
  })

  it('wrong with a slip: nothing until stored, then the stored slip line', () => {
    expect(slipOf(view(watched({ studentAnswer: '20 r 6', isCorrect: false })))).toBeNull()
    const c = view(
      watched({ studentAnswer: '20 r 6', isCorrect: false }, { slip: 'remainder-too-big' })
    )
    expect(slipOf(c)?.getAttribute('data-line')).toBe(SLIP_LINE)
    expect(slipOf(c)?.getAttribute('data-slip')).toBe('remainder-too-big')
    expect(q(c, '[data-component="divide-feedback"]')?.textContent).toMatch(/^Not quite\./)
  })

  it('in the last round, what the kid sees: the answer, and the stored slip line', () => {
    const last = { partIndex: 0, itemId: 'd0', doOver: false, round: 2 }
    const c = view(
      watched(
        { studentAnswer: '20 r 6', isCorrect: false, item: last },
        { slip: 'remainder-too-big' }
      )
    )
    const card = q(c, '[data-component="divide-feedback"]')
    expect(card?.textContent).toMatch(/^The answer was 21 r 2/)
    expect(slipOf(c)?.getAttribute('data-line')).toBe(SLIP_LINE)
    // The kid's card, drawn from the same words
    const kid = render(
      <DivideFeedback problem={problem} said={slipped} showAnswer showRemainder isDark={false} />
    ).container
    expect(card?.textContent).toBe(kid.textContent)
    // An earlier round: not yet
    const one = { ...last, round: 1 }
    expect(
      q(
        view(watched({ studentAnswer: '20 r 6', isCorrect: false, item: one })),
        '[data-component="divide-feedback"]'
      )?.textContent
    ).toBe('Not quite.')
  })

  it("the server's slip, not a recomputation", () => {
    const c = view(
      watched({ studentAnswer: '17 r 3', isCorrect: false }, { slip: 'remainder-forgotten' })
    )
    expect(slipOf(c)?.getAttribute('data-slip')).toBe('remainder-forgotten')
  })

  it('wrong without a slip: the verdict, no line', () => {
    const c = view(watched({ studentAnswer: '17 r 3', isCorrect: false }, { slip: null }))
    expect(q(c, '[data-element="practice-feedback"]')).not.toBeNull()
    expect(slipOf(c)).toBeNull()
  })

  it('skipped: nothing typed, no line', () => {
    const c = view(watched({ studentAnswer: '', isCorrect: false }, { slip: null }))
    expect(slipOf(c)).toBeNull()
    expect(c.textContent).toContain('86')
  })
})

function result(over: Partial<SlotResult> & { payload?: unknown }): SlotResult {
  return {
    partNumber: 1,
    slotIndex: 0,
    slotId: 'd0',
    problem: { terms: [86, 4], answer: 21, skillsRequired: [] },
    studentAnswer: 21,
    isCorrect: true,
    responseTimeMs: 20_000,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: new Date(0),
    hadHelp: false,
    incorrectAttempts: 0,
    ...over,
  } as SlotResult
}

describe('DivideTryCard (§11)', () => {
  const card = (r: SlotResult) =>
    render(<DivideTryCard result={r} presentation="divide" isDark={false} />).container
  const base = { kind: 'divide', item: problem, level: 5 }

  it('right: the line, nothing struck, no slip', () => {
    const c = card(
      result({ payload: { ...base, said: { quotient: 21, remainder: 2 }, slip: null } })
    )
    expect(q(c, '[data-element="divide-try-answer"]')?.textContent).toBe('86 ÷ 4 = 21 r 2')
    expect(q(c, '[data-element="divide-try-said"]')).toBeNull()
    expect(q(c, '[data-element="divide-try-slip"]')).toBeNull()
  })

  it('wrong with a slip: what was typed, struck, and the stored slip line under it', () => {
    const c = card(
      result({
        isCorrect: false,
        studentAnswer: 20,
        payload: { ...base, said: slipped, slip: 'remainder-too-big' },
      })
    )
    expect(q(c, '[data-element="divide-try-said"]')?.textContent).toBe('20 r 6')
    expect(q(c, '[data-element="divide-try-slip"]')?.textContent).toBe(SLIP_LINE)
  })

  it('wrong without a slip: struck, no line', () => {
    const c = card(
      result({ isCorrect: false, studentAnswer: 17, payload: { ...base, said: plain, slip: null } })
    )
    expect(q(c, '[data-element="divide-try-said"]')?.textContent).toBe('17 r 3')
    expect(q(c, '[data-element="divide-try-slip"]')).toBeNull()
  })

  it('skipped: the line, nothing typed, no line', () => {
    const c = card(result({ isCorrect: false, outcome: 'skipped', payload: { ...base } }))
    expect(q(c, '[data-element="divide-try-answer"]')?.textContent).toBe('86 ÷ 4 = 21 r 2')
    expect(q(c, '[data-element="divide-try-said"]')).toBeNull()
    expect(q(c, '[data-element="divide-try-slip"]')).toBeNull()
  })
})

describe("the watcher's parse of the broadcast (§7.4)", () => {
  it('keeps a stored slip, reads an unknown one as none, and adds none before storing', async () => {
    const { divideObservedStateOf } = await import('../browser')
    const sent = (stored?: unknown) => ({
      ...watched({ studentAnswer: '20 r 6', isCorrect: false }),
      presentationState: { op: '÷', remainder: 2, showRemainder: true, stored },
    })
    const ps = (s: ReturnType<typeof divideObservedStateOf>) =>
      s?.presentationState as { stored?: unknown } | undefined
    expect(ps(divideObservedStateOf(sent({ slip: 'remainder-too-big' })))?.stored).toEqual({
      slip: 'remainder-too-big',
    })
    expect(ps(divideObservedStateOf(sent({ slip: 'made-up' })))?.stored).toEqual({ slip: null })
    expect(ps(divideObservedStateOf(sent()))).not.toHaveProperty('stored')
  })
})
