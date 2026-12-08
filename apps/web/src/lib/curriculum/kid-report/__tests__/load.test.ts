// @vitest-environment node
/**
 * The report's history read in pages. The production database refuses an
 * answer over its response limit, and one kid's whole history was over it, so
 * the report could not be read at all. The stand-in database here keeps a
 * limit too: reading a made-up kid's padded history in one answer is refused,
 * and the paged read gets every finished session of that kid, once, with no
 * answer over its page.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { kidReportAsOf } from '../reading'
import { DAY, KIDS } from './made-up-kids'

type Row = Record<string, unknown>
type Cond = { and: Cond[] } | { eq: [string, unknown] } | { in: [string, unknown[]] } | null

const store = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  /** The most stored JSON one answer may hold, in characters */
  limit: Number.POSITIVE_INFINITY,
  /** Characters of stored JSON in each row answer given */
  answers: [] as number[],
  /** Row reads in flight now, and the most at once */
  inFlight: 0,
  inFlightMost: 0,
}))

vi.mock('drizzle-orm', () => ({
  and: (...cs: unknown[]) => ({ and: cs }),
  eq: (col: string, v: unknown) => ({ eq: [col, v] }),
  inArray: (col: string, vs: unknown[]) => ({ in: [col, vs] }),
  sql: () => 'size',
}))

vi.mock('@/db', () => {
  const sizeOf = (r: Row) =>
    ['parts', 'results', 'summary'].reduce(
      (n, k) => n + (typeof r[k] === 'string' ? (r[k] as string).length : 0),
      0
    )
  const matches = (r: Row, c: Cond): boolean => {
    if (c === null) return true
    if ('and' in c) return c.and.every((x) => matches(r, x))
    if ('eq' in c) return r[c.eq[0]] === c.eq[1]
    return c.in[1].includes(r[c.in[0]])
  }
  const select = (cols: Record<string, unknown>) => ({
    from: () => ({
      where: async (c: Cond) => {
        const hit = store.rows.filter((r) => matches(r, c))
        if ('size' in cols) return hit.map((r) => ({ id: r.id, size: sizeOf(r) }))
        store.inFlight += 1
        store.inFlightMost = Math.max(store.inFlightMost, store.inFlight)
        await Promise.resolve()
        store.inFlight -= 1
        const chars = hit.reduce((n, r) => n + sizeOf(r), 0)
        if (chars > store.limit) throw new Error('RESPONSE_TOO_LARGE: Response is too large')
        store.answers.push(chars)
        return hit
      },
    }),
  })
  const columns = [
    'id',
    'playerId',
    'status',
    'createdAt',
    'startedAt',
    'completedAt',
    'parts',
    'results',
    'summary',
  ]
  return {
    db: { select },
    schema: { sessionPlans: Object.fromEntries(columns.map((c) => [c, c])) },
  }
})

vi.mock('@/lib/curriculum/plan/preferences', () => ({
  loadNextSessionFocus: vi.fn(async () => null),
}))

import { finishedSessions, pagesOf } from '../load'

const PLAYER = 'made-up-kid'
const PAD = 20_000
const PAGE = 50_000
const LIMIT = 120_000

/** The made-up kid's sessions as stored rows, each part padded so the whole history is far over the limit */
function storedRows() {
  return KIDS.stuckOnOneMove().map((s) => ({
    ...s,
    playerId: PLAYER,
    parts: JSON.stringify(
      (s.parts as Row[]).map((p, i) => (i === 0 ? { ...p, note: 'x'.repeat(PAD) } : p))
    ),
    results: JSON.stringify(s.results),
    summary: null,
  }))
}

describe('pagesOf', () => {
  it('keeps the order and fills each page up to the budget', () => {
    const rows = [
      { id: 'a', size: 4 },
      { id: 'b', size: 4 },
      { id: 'c', size: 3 },
      { id: 'd', size: 9 },
    ]
    expect(pagesOf(rows, 10)).toEqual([['a', 'b'], ['c'], ['d']])
  })

  it('puts a row larger than the budget on a page of its own', () => {
    const rows = [
      { id: 'a', size: 2 },
      { id: 'big', size: 50 },
      { id: 'b', size: 2 },
    ]
    expect(pagesOf(rows, 10)).toEqual([['a'], ['big'], ['b']])
  })

  it('fails safe on a size it cannot read: that row is a page of its own', () => {
    const rows = [
      { id: 'a', size: 1 },
      { id: 'b', size: null },
      { id: 'c', size: 'x' },
      { id: 'd', size: Number.NaN },
      { id: 'e', size: 1 },
    ]
    expect(pagesOf(rows, 10)).toEqual([['a'], ['b'], ['c'], ['d'], ['e']])
  })

  it('reads a size given as a bigint, and no rows as no pages', () => {
    const rows = [
      { id: 'a', size: BigInt(4) },
      { id: 'b', size: BigInt(4) },
      { id: 'c', size: BigInt(4) },
    ]
    expect(pagesOf(rows, 10)).toEqual([['a', 'b'], ['c']])
    expect(pagesOf([], 10)).toEqual([])
  })
})

describe('finishedSessions', () => {
  beforeEach(() => {
    store.limit = LIMIT
    store.answers = []
    store.inFlight = 0
    store.inFlightMost = 0
    const rows = storedRows()
    const last = rows[rows.length - 1]
    store.rows = [
      ...rows,
      { ...last, id: 'someone-elses', playerId: 'another-made-up-kid' },
      { ...last, id: 'still-going', status: 'in_progress' },
    ]
  })

  it('stand-in check: the whole history in one answer is over the limit', async () => {
    await expect(finishedSessions(PLAYER, Number.POSITIVE_INFINITY)).rejects.toThrow(
      'RESPONSE_TOO_LARGE'
    )
  })

  it('reads every finished session of this kid once, a page at a time, each under the limit', async () => {
    const read = await finishedSessions(PLAYER, PAGE)
    const mine = store.rows.filter((r) => r.playerId === PLAYER && r.status === 'completed')
    expect(read.map((s) => s.id).sort()).toEqual(mine.map((r) => String(r.id)).sort())
    expect(store.answers.length).toBeGreaterThan(1)
    expect(Math.max(...store.answers)).toBeLessThanOrEqual(PAGE)
    expect(store.inFlightMost).toBe(1)
  })

  it('gives the same report as the sessions read whole', async () => {
    const read = await finishedSessions(PLAYER, PAGE)
    const whole = KIDS.stuckOnOneMove()
    const asOf = Math.max(...whole.map((s) => s.completedAt ?? 0)) + DAY
    expect(kidReportAsOf(read, asOf)).toEqual(kidReportAsOf(whole, asOf))
  })
})
