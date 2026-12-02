import { describe, expect, it } from 'vitest'
import type { SlotResult } from '@/db/schema/session-plans'
import { MalformedTrySubmissionError } from '@/lib/curriculum/record-try-errors'
import type { ReadAbacusPart } from '../content'
import { readAbacusItemOf, readAbacusItems } from '../plan'
import { parseReadAbacusSettings } from '../presentations'
import { readAbacusKind } from '../server'

const part: ReadAbacusPart = {
  kind: 'read_abacus',
  presentation: 'static',
  partNumber: 2,
  content: { level: 4, items: [readAbacusItemOf('a', 1247, 4), readAbacusItemOf('b', 305, 4)] },
}
const content = readAbacusKind.contentOf(part)

describe('Read the abacus, the server kind (§5.2)', () => {
  it('an item is its value, its columns, its digits and its place tags', () => {
    expect(readAbacusItemOf('a', 305, 4)).toEqual({
      itemId: 'a',
      columns: 4,
      beads: [0, 3, 0, 5],
      value: 305,
      skills: ['place.ones', 'place.tens', 'place.hundreds', 'place.thousands'],
    })
  })

  it('items have exactly the level’s columns, none twice in a row', () => {
    for (const level of [1, 2, 3, 4, 5, 6]) {
      const items = readAbacusItems(level, 40)
      const columns = Math.min(level, 4)
      for (const [i, item] of items.entries()) {
        expect(String(item.value)).toHaveLength(columns)
        if (i > 0 && columns > 1) expect(item.value).not.toBe(items[i - 1].value)
      }
    }
  })

  it('judges the typed number against the value', () => {
    expect(readAbacusKind.judge(content, 'a', 1247)).toBe(true)
    expect(readAbacusKind.judge(content, 'a', 1274)).toBe(false)
    expect(readAbacusKind.judge(content, 'nope', 1247)).toBe(false)
  })

  it('every try’s payload is the server’s: the item as shown and the level', () => {
    const snap = readAbacusKind.snapshotOf?.(content, 'a', {
      outcome: 'answered',
      answer: 1274,
      payload: { kind: 'arithmetic', level: 1 },
    })
    expect(snap?.payload).toEqual({
      kind: 'read_abacus',
      item: {
        columns: 4,
        beads: [1, 2, 4, 7],
        value: 1247,
        skills: ['place.ones', 'place.tens', 'place.hundreds', 'place.thousands'],
      },
      level: 4,
    })
    expect(snap?.fields).toMatchObject({ slotId: 'a', slotIndex: 0, studentAnswer: 1274 })
    const skip = readAbacusKind.snapshotOf?.(content, 'b', {
      outcome: 'skipped',
      answer: null,
      payload: { kind: 'read_abacus' },
    })
    expect(skip?.fields).toMatchObject({ studentAnswer: 305, hadHelp: true })
  })

  it('refuses an answered try whose answer is not a finite number (E3)', () => {
    for (const answer of ['1247', null, Number.NaN, Number.POSITIVE_INFINITY, { value: 1247 }]) {
      expect(() =>
        readAbacusKind.snapshotOf?.(content, 'a', {
          outcome: 'answered',
          answer,
          payload: { kind: 'read_abacus' },
        })
      ).toThrow(MalformedTrySubmissionError)
    }
    // a skip carries no answer and is still recorded
    expect(
      readAbacusKind.snapshotOf?.(content, 'a', {
        outcome: 'skipped',
        answer: null,
        payload: { kind: 'read_abacus' },
      })?.fields.studentAnswer
    ).toBe(1247)
  })

  it('records and does not count: no evidence', () => {
    const payload = readAbacusKind.snapshotOf!(content, 'a', {
      outcome: 'answered',
      answer: 1247,
      payload: { kind: 'read_abacus' },
    })!.payload
    const result = { studentAnswer: 1247, isCorrect: true } as SlotResult
    expect(readAbacusKind.evidenceOf(part, { result, outcome: 'answered', payload })).toBeNull()
  })

  it('describes a try: read 1,247 as 1,274', () => {
    const payload = readAbacusKind.snapshotOf!(content, 'a', {
      outcome: 'answered',
      answer: 1274,
      payload: { kind: 'read_abacus' },
    })!.payload
    const row = (studentAnswer: number) => ({ studentAnswer }) as SlotResult
    expect(readAbacusKind.describe(part, { result: row(1274), outcome: 'answered', payload })).toBe(
      'read 1,247 as 1,274'
    )
    expect(readAbacusKind.describe(part, { result: row(1247), outcome: 'answered', payload })).toBe(
      'read 1,247'
    )
    expect(readAbacusKind.describe(part, { result: row(1247), outcome: 'skipped', payload })).toBe(
      'skipped 1,247'
    )
  })

  it('keeps the screen’s count of looks again, held to 99 (A38)', () => {
    const againOf = (again: unknown) =>
      (
        readAbacusKind.snapshotOf!(content, 'a', {
          outcome: 'answered',
          answer: 1247,
          payload: { kind: 'read_abacus', again },
        })!.payload as { again?: number }
      ).again
    expect(againOf(1)).toBe(1)
    expect(againOf(99)).toBe(99)
    // More is held to the most, never dropped: a dropped count would be full credit
    expect(againOf(100)).toBe(99)
    expect(againOf(5000)).toBe(99)
    for (const bad of [0, -1, 1.5, '2', null, undefined, Number.NaN, { n: 1 }]) {
      expect(againOf(bad)).toBeUndefined()
    }
    // Dropped, not refused, and absent from the payload altogether
    const none = readAbacusKind.snapshotOf!(content, 'a', {
      outcome: 'answered',
      answer: 1247,
      payload: { kind: 'read_abacus', again: 'lots' },
    })!.payload
    expect(none).not.toHaveProperty('again')
    // An old bundle sends no payload at all
    expect(
      readAbacusKind.snapshotOf!(content, 'a', { outcome: 'answered', answer: 1247 } as never)!
        .payload
    ).not.toHaveProperty('again')
  })

  it('describes a try that looked again (A38)', () => {
    const payload = readAbacusKind.snapshotOf!(content, 'a', {
      outcome: 'answered',
      answer: 1247,
      payload: { kind: 'read_abacus', again: 2 },
    })!.payload
    const row = (studentAnswer: number) => ({ studentAnswer }) as SlotResult
    expect(readAbacusKind.describe(part, { result: row(1247), outcome: 'answered', payload })).toBe(
      'read 1,247 after looking again'
    )
    expect(readAbacusKind.describe(part, { result: row(1274), outcome: 'answered', payload })).toBe(
      'read 1,247 as 1,274 after looking again'
    )
  })

  it('takes a nudge as its only setting', () => {
    expect(parseReadAbacusSettings({})).toEqual({})
    expect(
      parseReadAbacusSettings({ level: { level: 3, at: '2026-11-28T00:00:00.000Z' } })
    ).toEqual({ level: { level: 3, at: '2026-11-28T00:00:00.000Z' } })
    expect(
      parseReadAbacusSettings({ level: { level: 9, at: '2026-11-28T00:00:00.000Z' } })
    ).toEqual({ level: { level: 9, at: '2026-11-28T00:00:00.000Z' } })
    expect(parseReadAbacusSettings({ level: { level: 10, at: '2026-11-28T00:00:00.000Z' } })).toBe(
      null
    )
    expect(parseReadAbacusSettings({ level: { level: 2 } })).toBe(null)
    expect(parseReadAbacusSettings('x')).toBe(null)
  })
})
