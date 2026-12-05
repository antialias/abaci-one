/**
 * Counting by's item view (counting by T10, A39), in the real shell (its
 * answer channel and lifecycle), every write held so a try's count is the
 * shell's `onAnswer` calls, on fake timers. The trail takes digits from the
 * start, with the start's picture on a run's first stretch; Enter sends the
 * end's value as the try; a number on the trail before its end is a check-in
 * on the way (no try, the marker, the hops still to go lit), sent with the
 * try; a wrong try holds its finished trail with the right number's picture
 * until the tick, then the next stretch opens from it and its clock starts
 * at the tick; a key sent to a field is ignored. The pictures are drawn in
 * the answer pad's keys' place (A46), ✓ beside them: the start's until ✓ or
 * a digit, the held one's ✓ the tick.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionShell } from '@/components/practice/session/SessionShell'
import type { RecordReply } from '@/components/practice/session/sessionKind'
import type { SessionPlan } from '@/db/schema/session-plans'
import { tenProblemSession } from '@/test/fixtures/session-report'
import {
  padFace,
  padKey,
  padState,
  pressPadKey,
  renderWithAnswerPad,
} from '@/components/practice/input/__tests__/testPad'
import { placeTyped } from '../browser/ItemView'
import type { CountingPart, CountingRun } from '../content'

const spring = vi.hoisted(() => ({ onRest: null as null | (() => void) }))
vi.mock('@react-spring/web', async () => {
  const { createElement, forwardRef } = await import('react')
  const value = (v: unknown) => ({ to: () => v, get: () => v })
  const stableSpring = makeSpring()
  return {
    animated: {
      div: forwardRef<HTMLDivElement, Record<string, unknown>>(({ style: _s, ...rest }, ref) =>
        createElement('div', { ...rest, ref })
      ),
    },
    // One spring and api for every render, as react-spring's own are stable
    // (a new api each render would re-run the slide's effect and cancel it)
    useSpring: () => stableSpring,
  }
  function makeSpring() {
    return [
      { x: value(0), outgoingOpacity: value(1), activeOpacity: value(1) },
      {
        set: () => {},
        start: (o?: { onRest?: () => void }) => {
          if (o?.onRest) spring.onRest = o.onRest
        },
      },
    ]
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
    setVisionRemoteSession: vi.fn(),
  }),
}))
vi.mock('@/hooks/useSessionPlan', () => ({
  useSetRemoteCameraSession: () => ({ mutate: vi.fn() }),
}))

const student = { id: 'kid-1', name: 'Kid', emoji: '🦊', color: 'blue' }

// One run, adding 3 from 12: c0 passes 20 at 21 (3 additions), c1 passes 29
// at 30 (3 more), c2 passes 38 at 39
const ONE_RUN = {
  runs: [{ chain: { shape: 'same', step: 3 }, direction: 'up', start: 12, skills: [] }],
  items: [
    { itemId: 'c0', run: 0, from: 0, count: 3, cue: { cue: 'pass', target: 20 } },
    { itemId: 'c1', run: 0, from: 3, count: 6, cue: { cue: 'pass', target: 29 } },
    { itemId: 'c2', run: 0, from: 6, count: 9, cue: { cue: 'pass', target: 38 } },
  ],
}
// Two runs: adding 3 from 12 (c0 to 21, c1 to 30), then adding 4 from 7 (d0 to 19)
const TWO_RUNS = {
  runs: [
    { chain: { shape: 'same', step: 3 }, direction: 'up', start: 12, skills: [] },
    { chain: { shape: 'same', step: 4 }, direction: 'up', start: 7, skills: [] },
  ],
  items: [
    { itemId: 'c0', run: 0, from: 0, count: 3, cue: { cue: 'pass', target: 20 } },
    { itemId: 'c1', run: 0, from: 3, count: 6, cue: { cue: 'pass', target: 29 } },
    { itemId: 'd0', run: 1, from: 0, count: 3, cue: { cue: 'pass', target: 18 } },
  ],
}

function countingPlan(chains: typeof ONE_RUN = ONE_RUN): SessionPlan {
  const part: CountingPart = {
    kind: 'counting_by',
    presentation: 'chain',
    partNumber: 1,
    content: {
      level: 1,
      secondsPerAddition: 6,
      ...chains,
    },
  } as unknown as CountingPart
  return {
    ...tenProblemSession().plan,
    id: 'counting-view-plan',
    parts: [part],
    currentPartIndex: 0,
    results: [],
    partStates: {},
  } as unknown as SessionPlan
}

type Sent = {
  slotId: string
  studentAnswer: number
  responseTimeMs: number
  payload?: { kind?: string; timed?: { atMs: number; value: number }[] }
}

function renderView(chains: typeof ONE_RUN = ONE_RUN, { pad = true } = {}) {
  const onAnswer = vi.fn((_r: Sent) => new Promise<RecordReply | null>(() => {}))
  const onPause = vi.fn()
  const client = new QueryClient()
  const plan = countingPlan(chains)
  ;(pad ? renderWithAnswerPad : render)(
    <QueryClientProvider client={client}>
      <SessionShell
        plan={plan}
        student={student}
        onAnswer={onAnswer}
        onEndEarly={vi.fn()}
        onPause={onPause}
      />
    </QueryClientProvider>
  )
  return { onAnswer, onPause }
}

const root = () => document.querySelector('[data-component="active-session"]')
const stage = () => root()?.getAttribute('data-stage')
const text = (element: string) =>
  document.querySelector(`[data-element="${element}"]`)?.textContent ?? null
const itemOnScreen = () =>
  document.querySelector('[data-element="problem-container"]')?.getAttribute('data-item-id')
const all = (selector: string) => Array.from(document.querySelectorAll(selector))
const attr = (element: string, name: string) =>
  document.querySelector(`[data-element="${element}"]`)?.getAttribute(name) ?? null
const trailState = () =>
  document
    .querySelector('[data-element="problem-container"] [data-component="counting-trail"]')
    ?.getAttribute('data-state')
const tap = (action: string) =>
  act(() => {
    const button = document.querySelector(`[data-action="${action}"]`)
    if (!button) throw new Error(`no ${action} button`)
    fireEvent.click(button)
  })
const press = (key: string, target: Document | Element = document) =>
  act(() => {
    fireEvent.keyDown(target, { key })
  })
const type = (value: string) => {
  for (const key of value) press(key)
}
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })
const finishSlide = () =>
  act(() => {
    spring.onRest?.()
    spring.onRest = null
  })

beforeEach(() => {
  vi.useFakeTimers()
  spring.onRest = null
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 300,
  })
})
afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth')
})

describe('CountingItemView', () => {
  it('opens on the trail with the start and its picture; the box takes digits; Enter sends an integer', () => {
    const { onAnswer } = renderView()
    expect(stage()).toBe('trail')
    expect(trailState()).toBe('typing')
    expect(attr('counting-trail-start', 'data-value')).toBe('12')
    expect(all('[data-element="counting-hop"]').map((h) => h.textContent)).toEqual([
      '+3',
      '+3',
      '+3',
    ])
    // The start's picture in the pad's keys' place, ✓ beside it; no gate, no prompt
    expect(attr('counting-picture', 'data-value')).toBe('12')
    expect(attr('counting-picture', 'data-picture')).toBe('start')
    expect(padFace()).toBe('picture')
    expect(padKey('2')).toBeNull()
    expect(document.querySelector('[data-action="counting-set"]')).toBeNull()
    expect(text('counting-grown-line')).toBe('Add 3 each hop. Type what your abacus shows.')
    expect(attr('counting-answer', 'aria-label')).toBe('What does your abacus show?')

    // A digit typed says the picture is set: the keys come
    type('21')
    expect(text('counting-answer-digits')).toBe('21')
    expect(padFace()).toBe('keys')
    expect(document.querySelector('[data-element="counting-picture"]')).toBeNull()
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    const sent = onAnswer.mock.calls[0][0]
    expect(sent).toMatchObject({ slotId: 'c0', studentAnswer: 21 })
    expect(Number.isInteger(sent.studentAnswer)).toBe(true)
    expect(sent.payload).toEqual({ kind: 'counting_by', presentation: 'chain' })
    // Right: every stop filled, green, ticked
    expect(trailState()).toBe('right')
    expect(all('[data-element="counting-stop"][data-filled="true"]')).toHaveLength(2)
    expect(document.querySelector('[data-element="counting-right-badge"]')).not.toBeNull()
  })

  it("an empty box: Enter does nothing but set the start's picture", () => {
    const { onAnswer } = renderView()
    press('Enter')
    expect(padFace()).toBe('keys')
    press('Enter')
    expect(onAnswer).not.toHaveBeenCalled()
    expect(trailState()).toBe('typing')
  })

  it('a right stretch: the next opens on its trail from 21, with no picture', () => {
    renderView()
    type('21')
    press('Enter')
    tick(500)
    tick(150)
    finishSlide()
    expect(itemOnScreen()).toBe('c1')
    expect(stage()).toBe('trail')
    expect(attr('counting-trail-start', 'data-value')).toBe('21')
    expect(document.querySelector('[data-element="counting-picture"]')).toBeNull()
  })

  it('a check-in on the way: no try; the stops fill to it, the marker, the hops to go lit, the box clears; sent with the try', () => {
    const { onAnswer } = renderView()
    tick(7_000)
    type('18')
    press('Enter')
    expect(onAnswer).not.toHaveBeenCalled()
    expect(stage()).toBe('trail')
    expect(text('counting-answer-digits')).toBeNull()
    expect(attr('counting-marker', 'data-at')).toBe('18')
    expect(all('[data-element="counting-stop"][data-filled="true"]')).toHaveLength(2)
    expect(all('[data-element="counting-hop"]').map((h) => h.getAttribute('data-lit'))).toEqual([
      'false',
      'false',
      'true',
    ])
    // The start is on the trail too
    tick(1_000)
    type('12')
    press('Enter')
    expect(attr('counting-marker', 'data-at')).toBe('12')
    expect(onAnswer).not.toHaveBeenCalled()

    type('21')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].payload?.timed).toEqual([
      { atMs: 7_000, value: 18 },
      { atMs: 8_000, value: 12 },
    ])
  })

  it('keeps the first twelve check-ins on the way, no more', () => {
    const { onAnswer } = renderView()
    for (let i = 0; i < 14; i++) {
      type('15')
      press('Enter')
    }
    type('21')
    press('Enter')
    expect(onAnswer.mock.calls[0][0].payload?.timed).toHaveLength(12)
  })

  it('a wrong try is held with the right number and its picture until the tick; the next starts from it, not asking again; its clock starts at the tick', () => {
    const { onAnswer } = renderView()
    type('20')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].studentAnswer).toBe(20)
    // Held: every stop filled, the right number in the box, hers struck by it
    expect(trailState()).toBe('held')
    expect(text('counting-answer-digits')).toBe('21')
    expect(attr('counting-struck', 'data-value')).toBe('20')
    expect(attr('counting-picture', 'data-value')).toBe('21')
    expect(attr('counting-picture', 'data-picture')).toBe('held')
    expect(padFace()).toBe('picture')
    expect(all('[data-element="counting-stop"][data-filled="true"]')).toHaveLength(2)
    expect(text('counting-grown-line')).toBe(
      'Counting by 3 from 12 gets to 21. Set 21 and carry on.'
    )
    expect(text('counting-live')).toBe('Counting by 3 from 12 gets to 21. Set 21 and carry on.')

    // The shell moves on; this screen holds the stretch in place (no slide)
    tick(1500)
    tick(150)
    expect(itemOnScreen()).toBe('c1')
    expect(stage()).toBe('fix')
    expect(trailState()).toBe('held')
    expect(attr('counting-struck', 'data-value')).toBe('20')
    // The tick is the pad's ✓, beside the picture; the trail has none
    expect(document.querySelector('[data-action="counting-set"]')).toBeNull()
    expect(attr('counting-picture', 'data-value')).toBe('21')
    expect(padFace()).toBe('picture')
    expect(padKey('submit')?.getAttribute('aria-disabled')).toBeNull()
    // Digits wait for the tick
    type('30')
    expect(onAnswer).toHaveBeenCalledTimes(1)

    // A minute held is not the stretch's time
    tick(60_000)
    pressPadKey('submit')
    expect(stage()).toBe('trail')
    expect(attr('counting-trail-start', 'data-value')).toBe('21')
    // The start is the number just set: no picture again, the keys
    expect(document.querySelector('[data-element="counting-picture"]')).toBeNull()
    expect(padFace()).toBe('keys')
    expect(text('counting-grown-line')).toBe('Add 3 each hop. Type what your abacus shows.')
    tick(4_000)
    type('30')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(2)
    expect(onAnswer.mock.calls[1][0].slotId).toBe('c1')
    expect(onAnswer.mock.calls[1][0].responseTimeMs).toBe(4_000)
  })

  it('one hop past the end is right: green, her number past the box, no red; the next starts from her number, one hop fewer, no picture', () => {
    const { onAnswer } = renderView()
    type('24')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].studentAnswer).toBe(24)
    expect(trailState()).toBe('right')
    expect(text('counting-answer-digits')).toBe('21')
    expect(attr('counting-beyond', 'data-at')).toBe('24')
    expect(attr('counting-beyond', 'data-hops')).toBe('1')
    expect(document.querySelector('[data-element="counting-struck"]')).toBeNull()
    expect(document.querySelector('[data-element="counting-picture"]')).toBeNull()
    // The same layout as before she typed (one row)
    expect(
      document
        .querySelector('[data-element="problem-container"] [data-component="counting-trail"]')
        ?.getAttribute('data-rows')
    ).toBe('1')

    tick(500)
    tick(150)
    finishSlide()
    expect(itemOnScreen()).toBe('c1')
    expect(stage()).toBe('trail')
    expect(attr('counting-trail-start', 'data-value')).toBe('24')
    expect(all('[data-element="counting-hop"]').map((h) => h.textContent)).toEqual(['+3', '+3'])
    expect(document.querySelector('[data-element="counting-picture"]')).toBeNull()
    type('30')
    press('Enter')
    expect(onAnswer.mock.calls[1][0]).toMatchObject({ slotId: 'c1', studentAnswer: 30 })
    expect(trailState()).toBe('right')
  })

  it("a wrong try at a run's end is not held: no picture, no tick, no set-back; then the next run's start with its picture (F1)", () => {
    const { onAnswer } = renderView(TWO_RUNS)
    type('21')
    press('Enter')
    tick(500)
    tick(150)
    finishSlide()
    expect(itemOnScreen()).toBe('c1')
    type('31')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(2)
    expect(trailState()).toBe('held')
    expect(attr('counting-struck', 'data-value')).toBe('31')
    expect(text('counting-answer-digits')).toBe('30')
    expect(document.querySelector('[data-element="counting-picture"]')).toBeNull()
    expect(document.querySelector('[data-action="counting-set"]')).toBeNull()
    expect(text('counting-grown-line')).toBe('Counting by 3 from 21 gets to 30.')

    tick(1500)
    tick(150)
    finishSlide()
    expect(itemOnScreen()).toBe('d0')
    expect(stage()).toBe('trail')
    expect(attr('counting-trail-start', 'data-value')).toBe('7')
    expect(attr('counting-picture', 'data-value')).toBe('7')
    expect(attr('counting-picture', 'data-picture')).toBe('start')
    expect(document.querySelector('[data-action="counting-set"]')).toBeNull()
  })

  it('Enter on the held stretch is the tick', () => {
    renderView()
    type('20')
    press('Enter')
    tick(1500)
    tick(150)
    expect(stage()).toBe('fix')
    press('Enter')
    expect(stage()).toBe('trail')
  })

  it('a key sent to a field is not an answer', () => {
    const { onAnswer } = renderView()
    const input = document.createElement('input')
    document.body.appendChild(input)
    press('2', input)
    press('1', input)
    press('Enter', input)
    expect(onAnswer).not.toHaveBeenCalled()
    expect(text('counting-answer-digits')).toBeNull()
    type('21')
    press('Enter')
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })

  it('the answer box takes the focus on a keyboard device', () => {
    renderView()
    expect(document.activeElement?.getAttribute('data-element')).toBe('counting-answer')
  })

  it("the answer pad: the start's picture with ✓ alone, then the trail's digits and ✓ (an empty ✓ sends nothing); in the fix stage the held picture, ✓ the tick", () => {
    const { onAnswer } = renderView(ONE_RUN, { pad: true })
    expect(padState()).toMatchObject({ keys: 'full', enabled: true })
    // The start's picture in the keys' place: ✓ alone, the ⌫ cell empty
    expect(padFace()).toBe('picture')
    expect(padKey('backspace')).toBeNull()
    expect(document.querySelector('[data-cell="backspace"]')).not.toBeNull()
    pressPadKey('submit')
    expect(padFace()).toBe('keys')
    expect(onAnswer).not.toHaveBeenCalled()
    // ✓ is always there and pressable; on an empty box it sends nothing
    expect(padKey('submit')?.getAttribute('data-action')).toBe('submit')
    pressPadKey('submit')
    expect(onAnswer).not.toHaveBeenCalled()
    pressPadKey('2')
    pressPadKey('0')
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    expect(onAnswer.mock.calls[0][0].studentAnswer).toBe(20)

    tick(1500)
    tick(150)
    expect(stage()).toBe('fix')
    expect(padState()).toMatchObject({ keys: 'tick', enabled: true })
    expect(padFace()).toBe('picture')
    expect(padKey('3')).toBeNull()
    expect(text('counting-answer-digits')).toBe('21')
    pressPadKey('submit')
    expect(stage()).toBe('trail')
    expect(padState()).toMatchObject({ keys: 'full', enabled: true })
    expect(padFace()).toBe('keys')
  })

  it('without the answer pad the trail draws no picture (the pad is where it goes)', () => {
    renderView(ONE_RUN, { pad: false })
    expect(document.querySelector('[data-element="counting-picture-row"]')).toBeNull()
    expect(document.querySelector('[data-element="counting-picture"]')).toBeNull()
    expect(attr('problem-container', 'data-picture')).toBe('true')
  })

  it('after the tick, the pad types the next stretch', () => {
    const { onAnswer } = renderView(ONE_RUN, { pad: true })
    // ✓ beside the start's picture: the keys
    pressPadKey('submit')
    pressPadKey('2')
    pressPadKey('0')
    pressPadKey('submit')
    tick(1500)
    tick(150)
    expect(stage()).toBe('fix')
    pressPadKey('submit')
    expect(stage()).toBe('trail')
    pressPadKey('3')
    expect(text('counting-answer-digits')).toBe('3')
    pressPadKey('0')
    expect(text('counting-answer-digits')).toBe('30')
    pressPadKey('submit')
    expect(onAnswer).toHaveBeenCalledTimes(2)
  })
})

describe('placeTyped (A39 D2)', () => {
  const by3: CountingRun = {
    chain: { shape: 'same', step: 3 },
    direction: 'up',
    start: 12,
    skills: [],
  }
  const item = {
    itemId: 'c1',
    run: 0,
    from: 3,
    count: 6,
    cue: { cue: 'pass', target: 29 },
  } as const
  // The run's next stretch, 30 → 39 (three hops)
  const next = { count: 9 }
  it('the end is right; the trail before it is on the way (its start too); off it is wrong', () => {
    expect(placeTyped(by3, item, next, 30)).toEqual({ kind: 'right', past: 0 })
    expect(placeTyped(by3, item, next, 21)).toEqual({ kind: 'on-the-way', index: 3 })
    expect(placeTyped(by3, item, next, 27)).toEqual({ kind: 'on-the-way', index: 5 })
    // Earlier on the run, before this stretch: wrong
    expect(placeTyped(by3, item, next, 18)).toEqual({ kind: 'wrong' })
    expect(placeTyped(by3, item, next, 29)).toEqual({ kind: 'wrong' })
  })
  it("a hop or two past the end is right, short of the next stretch's end (sketch 3)", () => {
    expect(placeTyped(by3, item, next, 33)).toEqual({ kind: 'right', past: 1 })
    expect(placeTyped(by3, item, next, 36)).toEqual({ kind: 'right', past: 2 })
    // The next stretch's end itself, and past it: wrong
    expect(placeTyped(by3, item, next, 39)).toEqual({ kind: 'wrong' })
    // A run's last stretch: up to three past
    expect(placeTyped(by3, item, undefined, 39)).toEqual({ kind: 'right', past: 3 })
    expect(placeTyped(by3, item, undefined, 42)).toEqual({ kind: 'wrong' })
  })
  it('counting down and the running sum', () => {
    const down: CountingRun = {
      ...by3,
      chain: { shape: 'same', step: 4 },
      direction: 'down',
      start: 47,
    }
    const d = { itemId: 'd', run: 0, from: 0, count: 4, cue: { cue: 'pass', target: 32 } } as const
    expect(placeTyped(down, d, undefined, 31)).toEqual({ kind: 'right', past: 0 })
    expect(placeTyped(down, d, undefined, 39)).toEqual({ kind: 'on-the-way', index: 2 })
    expect(placeTyped(down, d, undefined, 27)).toEqual({ kind: 'right', past: 1 })
    const running: CountingRun = { ...by3, chain: { shape: 'running' }, start: 0 }
    const r = { itemId: 'r', run: 0, from: 0, count: 10, cue: { cue: 'count', n: 10 } } as const
    expect(placeTyped(running, r, { count: 20 }, 55)).toEqual({ kind: 'right', past: 0 })
    expect(placeTyped(running, r, { count: 20 }, 15)).toEqual({ kind: 'on-the-way', index: 5 })
    expect(placeTyped(running, r, { count: 20 }, 66)).toEqual({ kind: 'right', past: 1 })
    expect(placeTyped(running, r, { count: 20 }, 16)).toEqual({ kind: 'wrong' })
  })
})
