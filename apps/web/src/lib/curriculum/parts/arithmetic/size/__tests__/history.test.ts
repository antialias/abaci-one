/**
 * Number size's history (N2), its levels and notes per presentation (N1,
 * N3, N5) on planted histories, and the recorder's payload (N7): pure.
 */

import { describe, expect, it, vi } from 'vitest'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({ db: {}, schema: {} }))

const { sizeLevelSessionsOf } = await import('../history')
const { sizeContextOf, sizePlanOf, partSizeRequestOf, partSizeOf } = await import('../planner')
const { DEFAULT_SIZE_CONFIG } = await import('../entry')
const { arithmeticKind } = await import('../../server')

const SOLID = ['basic.directAddition', 'basic.heavenBead']

function day(n: number) {
  return new Date(Date.UTC(2026, 9, n)).toISOString()
}

/** One completed session with an arithmetic part of `presentation` and its tries */
function session(
  id: string,
  completedAt: string,
  presentation: string,
  tries: { right: boolean; level?: number; kind?: string }[]
) {
  return {
    id,
    completedAt,
    parts: [
      { kind: 'arithmetic', partNumber: 1, type: presentation, presentation },
    ] as unknown as SessionPart[],
    results: tries.map((t, i) => ({
      slotId: `${id}-slot-${i}`,
      partNumber: 1,
      slotIndex: i,
      isCorrect: t.right,
      kind: t.kind ?? 'first',
      round: 0,
      practiceOnly: false,
      timestamp: new Date(completedAt),
      payload:
        t.level === undefined
          ? { kind: 'arithmetic' }
          : { kind: 'arithmetic', size: { level: t.level, digits: 3 } },
    })) as unknown as SlotResult[],
  }
}

const stretch = (right: number, of: number, level = 1) =>
  Array.from({ length: of }, (_, i) => ({ right: i < right, level }))

describe('the history (N2)', () => {
  it('a session with no stretch try is skipped; the level is the first stretch try’s', () => {
    const sessions = sizeLevelSessionsOf(
      [
        session('new', day(3), 'abacus', [{ right: true }, { right: false }]),
        session('mid', day(2), 'abacus', [
          { right: true },
          { right: true, level: 1 },
          { right: false, level: 2 },
          { right: true, level: 1, kind: 'retry' },
        ]),
        session('viz', day(1), 'visualization', stretch(3, 3)),
      ],
      'abacus'
    )
    expect(sessions).toEqual([
      { sessionId: 'mid', completedAt: day(2), level: 1, firstTries: [true, false] },
    ])
  })
  it('an older tab’s session still counts: the server wrote the payload', () => {
    // The tab sent no size; the stored payload is the server's (see the recorder below)
    const sessions = sizeLevelSessionsOf([session('s', day(1), 'linear', stretch(2, 2))], 'linear')
    expect(sessions).toHaveLength(1)
  })
})

function ctx(rows: ReturnType<typeof session>[], opts: { rods?: number; ready?: boolean } = {}) {
  const history =
    opts.ready === false
      ? []
      : Array.from({ length: 10 }, () => ({
          presentation: 'abacus',
          isCorrect: true,
          kind: 'first',
          problem: { terms: [1, 2, 3, 4, 5], answer: 15, skillsRequired: [] },
        }))
  const all = ['abacus', 'visualization', 'linear'].flatMap((p) =>
    history.map((h) => ({ ...h, presentation: p }))
  )
  return sizeContextOf({
    config: DEFAULT_SIZE_CONFIG,
    rods: opts.rods ?? 4,
    rows,
    explanation: { readyBeforeVetoSkillIds: new Set(SOLID), frontier: null },
    activeSkills: SOLID.map((skillId) => ({ skillId })),
    history: all as never,
  })
}

const AT = day(20)

describe('levels, caps and notes (N1, N3, N5)', () => {
  it('Abacus at level 1, ready: stretches into 3-digit numbers (C86)', () => {
    const plan = sizePlanOf(ctx([]), 'abacus', undefined)
    expect(plan).toMatchObject({ level: 1, cap: 2, stretchDigits: 3 })
    expect(plan.info).toEqual({
      level: 1,
      of: 2,
      label: '2-digit numbers',
      labels: ['2-digit numbers', '3-digit numbers'],
      note: 'Every fifth problem or so reaches into 3-digit numbers. Nine right out of ten makes that the usual size.',
    })
  })
  it('9 of 10 stretch right: level 2, the top, no stretch (C89)', () => {
    const plan = sizePlanOf(ctx([session('s', day(1), 'abacus', stretch(9, 10))]), 'abacus', {})
    expect(plan).toMatchObject({ level: 2, stretchDigits: null })
    expect(plan.info.note).toBe('The widest numbers this practice has.')
    expect(plan.info).not.toHaveProperty('max')
  })
  it('5 of 10: stays at 1 (the floor)', () => {
    const plan = sizePlanOf(ctx([session('s', day(1), 'abacus', stretch(5, 10))]), 'abacus', {})
    expect(plan.level).toBe(1)
  })
  it('not ready: no stretch, the entry’s reason', () => {
    const plan = sizePlanOf(ctx([], { ready: false }), 'abacus', undefined)
    expect(plan.stretchDigits).toBeNull()
    expect(plan.info.note).toMatch(/^Wider numbers open once problems of five/)
  })
  it('3 rods: capped at level 1, no stretch, C90, max 1', () => {
    const plan = sizePlanOf(ctx([], { rods: 3 }), 'abacus', { level: { level: 2, at: AT } })
    expect(plan).toMatchObject({ level: 1, cap: 1, stretchDigits: null })
    expect(plan.info.max).toBe(1)
    expect(plan.info.note).toMatch(/^Numbers wider than 2 digits need an abacus with more than 3/)
  })
  it('Visualize at 1 with Abacus at 1: max 1, no stretch, C91', () => {
    const plan = sizePlanOf(ctx([]), 'visualization', undefined)
    expect(plan).toMatchObject({ level: 1, cap: 1, stretchDigits: null })
    expect(plan.info).toMatchObject({ max: 1, note: 'Visualize goes wider once Abacus has.' })
    expect(sizePlanOf(ctx([]), 'linear', undefined).info.note).toBe(
      'Linear goes wider once Abacus has.'
    )
  })
  it('Abacus moved to 2 by its history: Visualize stretches', () => {
    const plan = sizePlanOf(
      ctx([session('s', day(1), 'abacus', stretch(10, 10))]),
      'visualization',
      undefined
    )
    expect(plan).toMatchObject({ level: 1, cap: 2, stretchDigits: 3 })
  })
  it('Abacus nudged to 2 with no session since: Visualize does not', () => {
    const size = ctx([])
    expect(sizePlanOf(size, 'abacus', { level: { level: 2, at: AT } }).level).toBe(2)
    expect(sizePlanOf(size, 'visualization', undefined).cap).toBe(1)
  })
  it('a nudge restarts the window', () => {
    const size = ctx([session('s', day(1), 'abacus', stretch(10, 10))])
    expect(sizePlanOf(size, 'abacus', undefined).level).toBe(2)
    // Easier after that session: the nudge's level, until a session since says otherwise
    expect(sizePlanOf(size, 'abacus', { level: { level: 1, at: AT } }).level).toBe(1)
  })
  it('the request and the stored size: today’s part at level 1 without stretch', () => {
    const notReady = ctx([], { ready: false })
    const plan = sizePlanOf(notReady, 'abacus', undefined)
    expect(
      partSizeRequestOf(plan, notReady, { basic: { directAddition: true } } as never)
    ).toBeUndefined()
    expect(partSizeOf(plan, undefined, [{}, {}])).toBeUndefined()
  })
  it('stretch skills stay within the part’s own allowed skills', () => {
    const size = ctx([])
    const plan = sizePlanOf(size, 'abacus', undefined)
    const request = partSizeRequestOf(plan, size, {
      basic: { directAddition: true, heavenBead: true, simpleCombinations: true },
    } as never)
    expect(request).toEqual({
      digits: 2,
      stretch: {
        digits: 3,
        share: 0.2,
        allowedSkills: { basic: { directAddition: true, heavenBead: true } },
      },
    })
    expect(
      partSizeRequestOf(plan, size, { fiveComplements: { '4=5-1': true } } as never)
    ).toBeUndefined()
    expect(partSizeOf(plan, request, [{ stretch: { digits: 3 } }, {}])).toEqual({
      level: 1,
      digits: 2,
      stretch: { digits: 3, count: 1 },
    })
    // Every stretch slot fell back at level 1: no size
    expect(partSizeOf(plan, request, [{}, {}])).toBeUndefined()
  })
})

describe('the recorder (N7)', () => {
  const problem = { terms: [123, 4], answer: 127, skillsRequired: ['basic.directAddition'] }
  const part = {
    kind: 'arithmetic',
    partNumber: 1,
    type: 'abacus',
    presentation: 'abacus',
    format: 'vertical',
    useAbacus: true,
    estimatedMinutes: 5,
    size: { level: 1, digits: 2, stretch: { digits: 3, count: 1 } },
    slots: [
      {
        slotId: 'a',
        index: 0,
        purpose: 'challenge',
        constraints: {},
        problem,
        stretch: { digits: 3 },
      },
      { slotId: 'b', index: 1, purpose: 'focus', constraints: {}, problem },
    ],
  } as unknown as SessionPart
  const t = (payload: Record<string, unknown>) =>
    ({ outcome: 'answered', answer: 127, payload }) as never
  it('a stretch try’s payload is the server’s, whatever the client sent', () => {
    const sent = { kind: 'arithmetic', size: { level: 9, digits: 9 } }
    expect(arithmeticKind.snapshotOf!(part.slots, 'a', t(sent), part)?.payload).toEqual({
      kind: 'arithmetic',
      size: { level: 1, digits: 3 },
    })
    expect(arithmeticKind.snapshotOf!(part.slots, 'a', t({}), part)?.payload).toEqual({
      kind: 'arithmetic',
      size: { level: 1, digits: 3 },
    })
  })
  it('an ordinary try’s payload stays { kind: arithmetic }', () => {
    const sent = { kind: 'arithmetic', size: { level: 2, digits: 3 } }
    expect(arithmeticKind.snapshotOf!(part.slots, 'b', t(sent), part)?.payload).toEqual({
      kind: 'arithmetic',
    })
  })
})
