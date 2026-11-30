/**
 * @vitest-environment node
 *
 * Multiply, the server's kind (multiply-divide T12): the judge, the
 * payload built from the part whatever the client sends, a malformed answer
 * refused, the slip the server names, Show me kept only as true, the
 * snapshot's fields, describe and the story.
 */

import { describe, expect, it } from 'vitest'
import { MalformedTrySubmissionError } from '@/lib/curriculum/malformed-try-error'
import { type MultiplyPart, slipLineOfTry } from '../content'
import { multiplyKind } from '../server'

const part: MultiplyPart = {
  kind: 'multiply',
  presentation: 'multiply',
  partNumber: 1,
  content: {
    level: 5,
    rods: 4,
    items: [
      { itemId: 'a', a: 23, b: 4 },
      { itemId: 'b', a: 7, b: 8 },
    ],
  },
}
const content = multiplyKind.contentOf(part)
const snap = (
  itemId: string,
  answer: unknown,
  payload?: unknown,
  outcome = 'answered',
  tryKind: 'first' | 'retry' | 'do_over' = 'retry'
) =>
  (multiplyKind.snapshotOf as NonNullable<typeof multiplyKind.snapshotOf>)(content, itemId, {
    outcome: outcome as 'answered',
    answer: answer as number,
    payload: payload as never,
    tryKind,
  })

describe('Multiply: the server kind (T12)', () => {
  it('judges the product; an unknown item is wrong', () => {
    expect(multiplyKind.judge(content, 'a', 92)).toBe(true)
    expect(multiplyKind.judge(content, 'a', 920)).toBe(false)
    expect(multiplyKind.judge(content, 'zz', 92)).toBe(false)
  })

  it('builds the payload from the part, not the client', () => {
    const s = snap('a', 92, { kind: 'multiply', item: { a: 1, b: 1 }, level: 99 })
    expect(s?.payload).toMatchObject({
      kind: 'multiply',
      presentation: 'multiply',
      level: 5,
      rods: 4,
      item: { a: 23, b: 4 },
    })
    expect(
      (s?.payload as unknown as { item: { skills: string[] } }).item.skills.length
    ).toBeGreaterThan(0)
    expect(s?.payload).not.toHaveProperty('slip')
    expect(s?.payload).not.toHaveProperty('help')
    expect(s?.fields).toMatchObject({ slotId: 'a', slotIndex: 0, studentAnswer: 92 })
  })

  it('names the slip of a wrong answer: ×10 is rod-off', () => {
    expect(snap('a', 920)?.payload).toMatchObject({ slip: 'rod-off' })
    expect(snap('a', 91)?.payload).not.toHaveProperty('slip')
  })

  it('keeps Show me only as true, and marks the try as helped', () => {
    expect(snap('a', 92, { kind: 'multiply', help: true })).toMatchObject({
      payload: { help: true },
      fields: { hadHelp: true, helpTrigger: 'manual' },
    })
    expect(snap('a', 92, { kind: 'multiply', help: 'yes' })?.payload).not.toHaveProperty('help')
  })

  it('drops help on a first try: Show me opens only on an item that came back', () => {
    const first = snap('a', 92, { kind: 'multiply', help: true }, 'answered', 'first')
    expect(first?.payload).not.toHaveProperty('help')
    expect(first?.fields).not.toHaveProperty('hadHelp')
    expect(
      snap('a', 92, { kind: 'multiply', help: true }, 'answered', 'do_over')?.payload
    ).toMatchObject({ help: true })
  })

  it('refuses a non-whole answer as malformed', () => {
    for (const bad of [9.5, -1, '92', null, Number.NaN])
      expect(() => snap('a', bad)).toThrow(MalformedTrySubmissionError)
  })

  it('a skip records the answer shown, helped', () => {
    expect(snap('b', undefined, undefined, 'skipped')?.fields).toMatchObject({
      studentAnswer: 56,
      hadHelp: true,
    })
  })

  it('describes and tells the story of a stored try', () => {
    const payload = snap('a', 920)?.payload
    const t = { outcome: 'answered', payload, result: { studentAnswer: 920 } } as never
    expect(multiplyKind.describe(part, t)).toBe('23 × 4 as 920')
    expect(
      multiplyKind.describe(part, {
        outcome: 'answered',
        payload,
        result: { studentAnswer: 92 },
      } as never)
    ).toBe('23 × 4 = 92')
    const story = multiplyKind.storyOf?.(part, t)
    expect(story).toMatchObject({ answer: 92, kidAnswer: 920, helpTags: [] })
    expect(story?.strategySteps?.length).toBeGreaterThan(0)
  })

  it('MU-E2 words the table line as the help does (amended 2026-11-30)', () => {
    expect(slipLineOfTry({ a: 23, b: 4 }, 812)).toBe(
      "2 fours are 8 — that's 08: nothing on the first rod, 8 on the next."
    )
    expect(slipLineOfTry({ a: 21, b: 3 }, 90)).toBe(
      "1 three is 3 — that's 03: nothing on the first rod, 3 on the next."
    )
  })

  it('item facts carry the operator', () => {
    expect(multiplyKind.itemFacts?.(content)).toEqual([
      { operands: [23, 4], answer: 92, operator: '×' },
      { operands: [7, 8], answer: 56, operator: '×' },
    ])
  })
})
