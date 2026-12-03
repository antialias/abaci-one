/**
 * Counting by's observer view (A39 D11): the watcher draws the kid's trail
 * in step (the digits typed, the marker of the last check-in on the way,
 * the start's picture, the verdict, a wrong stretch held until the tick),
 * from a tab on this bundle and from a tab before A39 (the stages `gate`,
 * `prompt`, `entry`, `timed`, `timed-on`, `timed-off`); and this tab's
 * broadcast still reads in a watcher before A39, which needs the cue, the
 * start and one of its six stages.
 */

import { render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'
import type { BroadcastState } from '@/components/practice/session/types'
import type { SessionPart } from '@/db/schema/session-plans'
import { countingSessionKind } from '../browser'
import { CountingObserverView, countingLiveOf } from '../browser/ObserverView'
import type { CountingAttempt } from '../browser/types'
import type { CountingPart } from '../content'

afterEach(cleanup)

const state = (
  live: Record<string, unknown>,
  over: Partial<BroadcastState> = {},
  terms = [12, 3, 3, 3],
  answer = 21
): BroadcastState =>
  ({
    currentProblem: { terms, answer },
    slotId: 'c0',
    phase: 'problem',
    studentAnswer: '',
    isCorrect: null,
    startedAt: 0,
    purpose: 'focus',
    item: { partIndex: 0, itemId: 'c0', doOver: false, round: 0 },
    presentationState: { cue: { cue: 'pass', target: 20 }, startValue: 12, timed: 0, ...live },
    ...over,
  }) as BroadcastState

const draw = (s: BroadcastState) =>
  render(<CountingObserverView state={s} presentation="chain" isDark={false} />)
const q = (element: string) => document.querySelector(`[data-element="${element}"]`)
const trailState = () =>
  document.querySelector('[data-component="counting-trail"]')?.getAttribute('data-state')

describe('the watcher draws the trail (a tab on this bundle)', () => {
  it('typing, with the start picture and the digits', () => {
    draw(state({ stage: 'entry', picture: true, columns: 2 }, { studentAnswer: '2' }))
    expect(trailState()).toBe('typing')
    expect(q('counting-trail-start')?.getAttribute('data-value')).toBe('12')
    expect(q('counting-answer-digits')?.textContent).toBe('2')
    expect(q('counting-picture')?.getAttribute('data-value')).toBe('12')
    expect(q('counting-grown-line')?.textContent).toBe(
      'Add 3 each hop. Type what your abacus shows.'
    )
  })

  it('the marker at the last check-in on the way', () => {
    draw(state({ stage: 'entry', timed: 1, lastTimed: { value: 18, on: true } }))
    expect(q('counting-marker')?.getAttribute('data-at')).toBe('18')
    expect(q('counting-picture')).toBeNull()
  })

  it('the verdict: right, and wrong held with the right number', () => {
    draw(state({ stage: 'entry' }, { phase: 'feedback', isCorrect: true, studentAnswer: '21' }))
    expect(trailState()).toBe('right')
    cleanup()
    draw(state({ stage: 'entry' }, { phase: 'feedback', isCorrect: false, studentAnswer: '20' }))
    expect(trailState()).toBe('held')
    expect(q('counting-struck')?.getAttribute('data-value')).toBe('20')
    expect(q('counting-picture')?.getAttribute('data-value')).toBe('21')
  })

  it("a wrong try at a run's end: the right number, no picture, no set-back (F1)", () => {
    draw(
      state(
        { stage: 'entry', ends: true },
        { phase: 'feedback', isCorrect: false, studentAnswer: '20' }
      )
    )
    expect(trailState()).toBe('held')
    expect(q('counting-struck')?.getAttribute('data-value')).toBe('20')
    expect(q('counting-picture')).toBeNull()
    expect(q('counting-grown-line')?.textContent).toBe('Counting by 3 from 12 gets to 21.')
  })

  it('a right try a hop past the end: green, with her number past the box', () => {
    draw(state({ stage: 'entry' }, { phase: 'feedback', isCorrect: true, studentAnswer: '24' }))
    expect(trailState()).toBe('right')
    expect(q('counting-beyond')?.getAttribute('data-at')).toBe('24')
    expect(q('counting-struck')).toBeNull()
  })

  it('the stretch before, held until the tick, while the next one waits', () => {
    draw(
      state(
        {
          stage: 'gate',
          picture: true,
          held: { startValue: 12, terms: [3, 3, 3], typed: 20 },
          startValue: 21,
        },
        {},
        [21, 3, 3, 3],
        30
      )
    )
    expect(trailState()).toBe('held')
    expect(q('counting-trail-start')?.getAttribute('data-value')).toBe('12')
    expect(q('counting-answer-digits')?.textContent).toBe('21')
    expect(q('counting-struck')?.getAttribute('data-value')).toBe('20')
    expect(q('counting-grown-line')?.textContent).toBe(
      'Counting by 3 from 12 gets to 21. Set 21 and carry on.'
    )
    // The watcher has no tick to tap
    expect(document.querySelector('[data-action="counting-set"]')).toBeNull()
  })

  it('a zoomed running sum with its pips', () => {
    const terms = [465, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40]
    draw(
      state(
        {
          cue: { cue: 'count', n: 40 },
          startValue: 465,
          stage: 'entry',
          pips: { labels: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100], at: 3 },
        },
        {},
        terms,
        820
      )
    )
    expect(
      document.querySelector('[data-component="counting-trail"]')?.getAttribute('data-zoomed')
    ).toBe('true')
    expect(document.querySelectorAll('[data-element="counting-pip"]')).toHaveLength(10)
    expect(q('counting-grown-line')?.textContent).toBe(
      'Add 31, then 32… up to 40. Type what your abacus shows.'
    )
  })
})

describe('the watcher draws a tab before A39', () => {
  it('gate: the trail with the start picture; prompt: the empty box; entry and timed: the digits', () => {
    draw(state({ stage: 'gate' }, { studentAnswer: '' }))
    expect(q('counting-picture')?.getAttribute('data-value')).toBe('12')
    cleanup()
    draw(state({ stage: 'prompt' }, { studentAnswer: '7' }))
    expect(q('counting-answer-digits')).toBeNull()
    expect(q('counting-picture')).toBeNull()
    cleanup()
    for (const stage of ['entry', 'timed']) {
      draw(state({ stage }, { studentAnswer: '19' }))
      expect(q('counting-answer-digits')?.textContent).toBe('19')
      cleanup()
    }
  })

  it('timed-on: the marker; timed-off: none; no stage at all: the trail', () => {
    draw(state({ stage: 'timed-on', timed: 1, lastTimed: { value: 15, on: true } }))
    expect(q('counting-marker')?.getAttribute('data-at')).toBe('15')
    cleanup()
    draw(state({ stage: 'timed-off', timed: 1, lastTimed: { value: 17, on: false } }))
    expect(q('counting-marker')).toBeNull()
    cleanup()
    draw(state({}))
    expect(trailState()).toBe('typing')
  })
})

describe("this tab's broadcast in a watcher before A39", () => {
  const OLD_STAGES = ['gate', 'prompt', 'entry', 'timed', 'timed-on', 'timed-off']
  const part = {
    kind: 'counting_by',
    presentation: 'chain',
    partNumber: 1,
    content: {
      level: 1,
      secondsPerAddition: 6,
      runs: [{ chain: { shape: 'same', step: 3 }, direction: 'up', start: 12, skills: [] }],
      items: [
        { itemId: 'c0', run: 0, from: 0, count: 3, cue: { cue: 'pass', target: 20 } },
        { itemId: 'c1', run: 0, from: 3, count: 6, cue: { cue: 'pass', target: 29 } },
      ],
    },
  } as unknown as CountingPart
  const attemptOf = (itemIndex: number, over: Partial<CountingAttempt>): CountingAttempt =>
    ({
      ...countingSessionKind.tryItems.attemptOf({
        partIndex: 0,
        itemId: `c${itemIndex}`,
        itemIndex,
        round: 0,
        item: part.content.items[itemIndex],
      }),
      ...over,
    }) as CountingAttempt
  const live = (at: CountingAttempt) =>
    countingSessionKind.broadcastOf([part] as unknown as SessionPart[], at, {
      phase: 'problem',
      isCorrect: null,
      startedAt: 0,
      item: { partIndex: 0, itemId: at.itemId, doOver: false, round: 0 },
    }).presentationState as Record<string, unknown>

  it('carries the cue, the start, the count and one of the six old stages', () => {
    const trail = live(
      attemptOf(0, { stage: 'trail', picture: true, here: 2, onTheWay: [{ atMs: 1, value: 18 }] })
    )
    expect(trail).toMatchObject({
      cue: { cue: 'pass', target: 20 },
      startValue: 12,
      timed: 1,
      lastTimed: { value: 18, on: true },
      stage: 'entry',
    })
    const fix = live(attemptOf(1, { stage: 'fix', picture: true, heldTyped: 20 }))
    expect(fix).toMatchObject({
      startValue: 21,
      stage: 'gate',
      held: { startValue: 12, typed: 20, terms: [3, 3, 3] },
    })
    for (const s of [trail, fix]) expect(OLD_STAGES).toContain(s.stage)
    // c1 ends the run: a wrong try there is not held
    expect(fix.ends).toBe(true)
    expect(trail.ends).toBeUndefined()
    // Past the last end: the next stretch from where she is (24), one hop fewer
    const shifted = countingSessionKind.broadcastOf(
      [part] as unknown as SessionPart[],
      attemptOf(1, { stage: 'trail', picture: false, startAt: 4 }),
      {
        phase: 'problem',
        isCorrect: null,
        startedAt: 0,
        item: { partIndex: 0, itemId: 'c1', doOver: false, round: 0 },
      }
    )
    expect(shifted.currentProblem.terms).toEqual([24, 3, 3])
    expect(shifted.presentationState).toMatchObject({ startValue: 24 })
    // This bundle's reader takes both back
    expect(countingLiveOf(fix)?.held?.typed).toBe(20)
  })
})
