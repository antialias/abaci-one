/**
 * @vitest-environment node
 *
 * The two readers that state an item as a sum honour `ItemFacts.operator`
 * and `remainder` (multiply-divide §11, T18): the share card's
 * `formatProblem` writes `23 × 4 = 92` and `86 ÷ 4 = 21 r 2`, the observer's
 * list carries the operator; with neither field, both read exactly as before.
 *
 * No registered kind publishes an operator yet, so a stand-in kind (`times`)
 * is added to the registry's lookups for these tests.
 */
import { describe, expect, it, vi } from 'vitest'
import type { SessionPart } from '@/db/schema/session-plans'
import type { ItemFacts } from '@/lib/curriculum/parts/kind'
import type { SessionReport, TryRow } from '@/lib/curriculum/session-report'

const facts = vi.hoisted(() => ({ list: [] as ItemFacts[] }))

vi.mock('@/lib/curriculum/parts/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/curriculum/parts/registry')>()
  const times = {
    id: 'times',
    contentOf: (part: { content: unknown }) => part.content,
    items: () => facts.list.map((_, i) => ({ itemId: `t${i}` })),
    itemFacts: () => facts.list,
  }
  const isTimes = (part: { kind?: unknown }) => part.kind === 'times'
  return {
    ...actual,
    findPartKind: (part: { kind?: unknown }) =>
      isTimes(part)
        ? times
        : actual.findPartKind(part as Parameters<typeof actual.findPartKind>[0]),
    partItemsOf: (part: { kind?: unknown }) =>
      isTimes(part)
        ? times.items()
        : actual.partItemsOf(part as Parameters<typeof actual.partItemsOf>[0]),
  }
})

const { extractProblems, formatProblem } = await import('../sessionFacts')
const { observedResultsFromReport } = await import('@/lib/curriculum/observer-report')

const part = { kind: 'times', content: {} } as unknown as SessionPart

const row = (itemId: string, answer: number): TryRow => ({
  tryId: `try-${itemId}`,
  itemId,
  partIndex: 0,
  kind: 'first',
  round: 0,
  isCorrect: true,
  practiceOnly: false,
  excluded: false,
  answer,
  effectiveMs: 1000,
  recordedAt: 1,
})

describe('formatProblem', () => {
  it('writes a sum as before when there is no operator', () => {
    expect(formatProblem({ terms: [13, 11, 10], answer: 34 })).toBe('13 + 11 + 10 = 34')
    expect(formatProblem({ terms: [5, -3], answer: 2 })).toBe('5 + -3 = 2')
  })

  it('writes a product and a quotient with its remainder', () => {
    expect(formatProblem({ terms: [23, 4], answer: 92, operator: '×' })).toBe('23 × 4 = 92')
    expect(formatProblem({ terms: [86, 4], answer: 21, operator: '÷', remainder: 2 })).toBe(
      '86 ÷ 4 = 21 r 2'
    )
    expect(formatProblem({ terms: [84, 4], answer: 21, operator: '÷', remainder: 0 })).toBe(
      '84 ÷ 4 = 21'
    )
  })

  it('reads the operator and remainder from the kind’s facts, and adds nothing without them', () => {
    facts.list = [
      { operands: [23, 4], answer: 92, operator: '×' },
      { operands: [86, 4], answer: 21, operator: '÷', remainder: 2 },
      { operands: [3, 4], answer: 7 },
    ]
    const problems = extractProblems([part])
    expect(problems).toEqual([
      { terms: [23, 4], answer: 92, operator: '×' },
      { terms: [86, 4], answer: 21, operator: '÷', remainder: 2 },
      { terms: [3, 4], answer: 7 },
    ])
    expect(Object.keys(problems[2])).toEqual(['terms', 'answer'])
    expect(problems.map(formatProblem)).toEqual(['23 × 4 = 92', '86 ÷ 4 = 21 r 2', '3 + 4 = 7'])
  })
})

describe('observedResultsFromReport', () => {
  it('carries the operator and remainder, and no such keys without them', () => {
    facts.list = [
      { operands: [86, 4], answer: 21, operator: '÷', remainder: 2 },
      { operands: [3, 4], answer: 7 },
    ]
    const report = { tries: [row('t0', 21), row('t1', 7)] } as unknown as SessionReport
    const [divide, sum] = observedResultsFromReport(report, [part])
    expect(divide).toMatchObject({ terms: [86, 4], operator: '÷', answer: 21, remainder: 2 })
    expect(sum).toMatchObject({ terms: [3, 4], answer: 7 })
    expect(sum).not.toHaveProperty('operator')
    expect(sum).not.toHaveProperty('remainder')
  })
})
