// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { QuadCorners } from '@/types/vision'
import {
  AGREE_SHARE,
  cornersOff,
  expireHold,
  HOLD_FOR_MS,
  type HoldState,
  KEEP_UNCONFIRMED_MS,
  NO_HOLD,
  quadWidth,
  stepHold,
} from '../frameFinderHold'

const T = 0.5
/** An abacus 400 px wide: 2 % is 8 px */
const A: QuadCorners = {
  topLeft: { x: 100, y: 100 },
  topRight: { x: 500, y: 100 },
  bottomRight: { x: 500, y: 300 },
  bottomLeft: { x: 100, y: 300 },
}

function shift(q: QuadCorners, dx: number, dy: number, only?: (keyof QuadCorners)[]): QuadCorners {
  const out = { ...q }
  for (const k of only ?? (Object.keys(q) as (keyof QuadCorners)[])) {
    out[k] = { x: q[k].x + dx, y: q[k].y + dy }
  }
  return out
}

/** The quad turned by `rad` about `c` */
function turn(q: QuadCorners, c: { x: number; y: number }, rad: number): QuadCorners {
  const out = { ...q }
  for (const k of Object.keys(q) as (keyof QuadCorners)[]) {
    const dx = q[k].x - c.x
    const dy = q[k].y - c.y
    out[k] = {
      x: c.x + dx * Math.cos(rad) - dy * Math.sin(rad),
      y: c.y + dx * Math.sin(rad) + dy * Math.cos(rad),
    }
  }
  return out
}

/** Feed readings in order; the decisions and the final state */
function run(readings: { corners: QuadCorners; here?: number; t: number }[], from = NO_HOLD) {
  let state: HoldState = from
  const decisions: string[] = []
  for (const r of readings) {
    const step = stepHold(state, { corners: r.corners, here: r.here ?? 0.9, t: r.t }, T)
    state = step.state
    decisions.push(step.dropped ? `drop+${step.decision}` : step.decision)
  }
  return { state, decisions }
}

describe('cornersOff', () => {
  it('counts corners beyond 2 % of the abacus width', () => {
    expect(quadWidth(A)).toBe(400)
    expect(AGREE_SHARE * quadWidth(A)).toBe(8)
    expect(cornersOff(A, shift(A, 7.9, 0))).toBe(0)
    expect(cornersOff(A, shift(A, 8.1, 0))).toBe(4)
    expect(cornersOff(A, shift(A, 0, 20, ['bottomLeft']))).toBe(1)
  })
})

describe('stepHold', () => {
  it('takes a hold after two confident results in a row that agree', () => {
    const { state, decisions } = run([
      { corners: A, t: 0 },
      { corners: shift(A, 3, 2), t: 100 },
    ])
    expect(decisions).toEqual(['wait', 'take'])
    expect(state.held).toEqual(shift(A, 3, 2))
  })

  it('needs them in a row: an unsure result in between starts again', () => {
    const { state, decisions } = run([
      { corners: A, t: 0 },
      { corners: A, here: 0.2, t: 100 },
      { corners: A, t: 200 },
    ])
    expect(decisions).toEqual(['wait', 'unsure', 'wait'])
    expect(state.held).toBeNull()
  })

  it('two confident results that disagree take nothing', () => {
    const { state, decisions } = run([
      { corners: A, t: 0 },
      { corners: shift(A, 0, 30, ['topLeft']), t: 100 },
    ])
    expect(decisions).toEqual(['wait', 'wait'])
    expect(state.held).toBeNull()
  })

  const held = run([
    { corners: A, t: 0 },
    { corners: A, t: 100 },
  ]).state

  it('a result that agrees refreshes the hold and follows it', () => {
    const { state, decisions } = run([{ corners: shift(A, 4, 0), t: 2500 }], held)
    expect(decisions).toEqual(['refresh'])
    expect(state.held).toEqual(shift(A, 4, 0))
    expect(state.supportedAt).toBe(2500)
  })

  it('one corner off (a hand) keeps the hold as it was, and counts as support', () => {
    const hand = shift(A, 60, 40, ['bottomLeft'])
    const { state, decisions } = run(
      [
        { corners: hand, t: 1000 },
        { corners: hand, t: 2000 },
        { corners: hand, t: 3000 },
        { corners: hand, t: 4000 },
      ],
      held
    )
    expect(decisions).toEqual(['keep', 'keep', 'keep', 'keep'])
    expect(state.held).toEqual(A)
    expect(state.supportedAt).toBe(4000)
  })

  it('a hand over one side (both left-hand corners off) keeps the hold past HOLD_FOR_MS (#71)', () => {
    // The hidden corners are guessed, and guessed differently each time
    const readings = [1000, 2000, 3000, 4000, 5000, 6000].map((t, i) => ({
      corners: shift(A, 30 + 7 * i, -20 + 9 * i, ['topLeft', 'bottomLeft']),
      t,
    }))
    const { state, decisions } = run(readings, held)
    expect(decisions).toEqual(['keep', 'keep', 'keep', 'keep', 'keep', 'keep'])
    expect(state.held).toEqual(A)
    expect(state.supportedAt).toBe(6000)
  })

  it('two corners off anywhere keep the hold as it was and count as support', () => {
    for (const pair of [
      ['bottomLeft', 'bottomRight'],
      ['topRight', 'bottomRight'],
      ['topLeft', 'bottomRight'],
    ] as (keyof QuadCorners)[][]) {
      const { state, decisions } = run([{ corners: shift(A, 50, 0, pair), t: 1000 }], held)
      expect(decisions).toEqual(['keep'])
      expect(state.held).toEqual(A)
      expect(state.supportedAt).toBe(1000)
    }
  })

  it('follows an abacus turned about one short end, which leaves two corners in place (#71 review)', () => {
    // A long soroban, 600 x 200, turned 6 degrees about the middle of its left end: the left-hand
    // corners stay within 2 % and the right-hand ones move over a column
    const S: QuadCorners = {
      topLeft: { x: 100, y: 100 },
      topRight: { x: 700, y: 100 },
      bottomRight: { x: 700, y: 300 },
      bottomLeft: { x: 100, y: 300 },
    }
    const turned = turn(S, { x: 100, y: 200 }, (6 * Math.PI) / 180)
    expect(cornersOff(S, turned)).toBe(2)
    const takeS = run([
      { corners: S, t: 0 },
      { corners: S, t: 100 },
    ]).state
    const { state, decisions } = run(
      [
        { corners: turned, t: 1000 },
        { corners: turned, t: 1100 },
      ],
      takeS
    )
    expect(decisions).toEqual(['moving', 'move'])
    for (const k of Object.keys(S) as (keyof QuadCorners)[]) {
      expect(state.held?.[k].x).toBeCloseTo(turned[k].x, 6)
      expect(state.held?.[k].y).toBeCloseTo(turned[k].y, 6)
    }
  })

  it('a hand over one side keeps the hold for KEEP_UNCONFIRMED_MS, then lets it expire', () => {
    const times = Array.from({ length: 16 }, (_, i) => 1000 * (i + 1))
    const { decisions } = run(
      times.map((t, i) => ({
        corners: shift(A, 30 + 7 * (i % 5), -20 + 9 * (i % 4), ['topLeft', 'bottomLeft']),
        t,
      })),
      held
    )
    // held was confirmed at t = 100: kept to 10100, unsupported after, dropped 3 s after the last support
    const lastKept = times.filter((t) => t - 100 <= KEEP_UNCONFIRMED_MS).length
    expect(decisions.slice(0, lastKept).every((d) => d === 'keep')).toBe(true)
    expect(decisions[lastKept]).toBe('doubt')
    const lastSupport = times[lastKept - 1]
    const dropAt = times.findIndex((t) => t - lastSupport > HOLD_FOR_MS)
    expect(decisions[dropAt]).toBe('drop+wait')
  })

  it('a frame taken with two wrong corners gives way to the right one in the end', () => {
    const wrong = shift(A, 40, 25, ['topLeft', 'bottomLeft'])
    const takenWrong = run([
      { corners: wrong, t: 0 },
      { corners: wrong, t: 100 },
    ]).state
    const readings = Array.from({ length: 16 }, (_, i) => ({ corners: A, t: 1000 * (i + 1) }))
    const { state, decisions } = run(readings, takenWrong)
    expect(decisions[0]).toBe('keep')
    expect(decisions).toContain('drop+wait')
    expect(decisions[decisions.length - 1]).toBe('refresh')
    expect(state.held).toEqual(A)
  })

  it('moves only when three or more corners moved the same way twice in a row', () => {
    const moved = shift(A, 80, 30)
    const once = run([{ corners: moved, t: 1000 }], held)
    expect(once.decisions).toEqual(['moving'])
    expect(once.state.held).toEqual(A)

    const twice = run(
      [
        { corners: moved, t: 1000 },
        { corners: shift(moved, 2, 0), t: 1100 },
      ],
      held
    )
    expect(twice.decisions).toEqual(['moving', 'move'])
    expect(twice.state.held).toEqual(shift(moved, 2, 0))

    // three corners moved, the fourth hidden and wrong: still a move
    const hiddenCorner = shift(moved, -50, 70, ['bottomLeft'])
    expect(
      run(
        [
          { corners: moved, t: 1000 },
          { corners: hiddenCorner, t: 1100 },
        ],
        held
      ).decisions
    ).toEqual(['moving', 'move'])
  })

  it('two moved results that disagree with each other do not move it', () => {
    const { state, decisions } = run(
      [
        { corners: shift(A, 80, 30), t: 1000 },
        { corners: shift(A, -80, -30), t: 1100 },
        { corners: A, here: 0.1, t: 1200 },
        { corners: shift(A, -80, -30), t: 1300 },
      ],
      held
    )
    expect(decisions).toEqual(['moving', 'moving', 'unsure', 'moving'])
    expect(state.held).toEqual(A)
  })

  it('drops the hold after 3 s without support', () => {
    expect(expireHold(held, 100 + HOLD_FOR_MS).dropped).toBe(false)
    const gone = expireHold(held, 101 + HOLD_FOR_MS)
    expect(gone.dropped).toBe(true)
    expect(gone.state).toEqual(NO_HOLD)
    // a result arriving after that starts from nothing
    const { state, decisions } = run([{ corners: A, t: 5000 }], held)
    expect(decisions).toEqual(['drop+wait'])
    expect(state.held).toBeNull()
  })

  it('unsure results never support it', () => {
    const { decisions, state } = run(
      [
        { corners: A, here: 0.4, t: 1000 },
        { corners: A, here: 0.4, t: 3000 },
        { corners: A, here: 0.4, t: 3200 },
      ],
      held
    )
    expect(decisions).toEqual(['unsure', 'unsure', 'drop+unsure'])
    expect(state.held).toBeNull()
  })

  it('never takes, refreshes or moves to corners that are not finite numbers', () => {
    const bad = shift(A, Number.NaN, 0, ['topLeft'])
    expect(cornersOff(A, bad)).toBe(1)
    // a reference with a non-finite corner has no width to measure against: every corner is off
    expect(cornersOff(bad, bad)).toBe(4)
    // a confident non-finite reading is unsure: it neither starts nor supports a hold
    expect(
      run([
        { corners: bad, t: 0 },
        { corners: bad, t: 100 },
      ]).decisions
    ).toEqual(['unsure', 'unsure'])
    const held = run([
      { corners: A, t: 0 },
      { corners: A, t: 100 },
    ])
    expect(held.decisions).toEqual(['wait', 'take'])
    const after = run([{ corners: shift(A, Number.POSITIVE_INFINITY, 0), t: 200 }], held.state)
    expect(after.decisions).toEqual(['unsure'])
    expect(after.state.held).toEqual(A)
  })
})
