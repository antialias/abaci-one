/**
 * The made-up kids of the brief: for each, the marks, the focus, and that the
 * words say only what is true. Plus the tool: its arguments, its file, its
 * output.
 */

import { describe, expect, it } from 'vitest'
import {
  endOfDay,
  kidReportText,
  parseKidReportArgs,
  sessionsFromJsonl,
} from '../../../../../scripts/kid-report'
import type { StoredSession } from '../answers'
import { type KidReport, kidReportAsOf, walkKidReport } from '../reading'
import { kidReportWords } from '../words'
import { type AnswerSpec, DAY, dayOfSeconds, KIDS, START, session } from './made-up-kids'

const lastAt = (h: StoredSession[]) => Math.max(...h.map((s) => s.completedAt as number))
const reportAtEnd = (h: StoredSession[]) => kidReportAsOf(h, lastAt(h))

const marks = (r: KidReport) => [
  r.getsItRight.state,
  r.knowsTheMoves.state,
  r.steady.state,
  r.quick.state,
  r.holdsNumbers.state,
]

/** What the words must never do, for any kid */
function expectHonestWords(text: string) {
  expect(text).not.toMatch(/%/)
  expect(text).not.toMatch(/knows \d+ of \d+/i)
  expect(text).not.toMatch(/because|due to|since he|since she/i)
  expect(text).not.toMatch(/\bNaN\b|undefined|null/)
}

describe('the made-up kids', () => {
  it('steady and accurate: yes everywhere it can speak; nothing to fix', () => {
    const r = reportAtEnd(KIDS.steadyAccurate())
    expect(marks(r)).toEqual(['yes', 'yes', 'yes', 'yes', 'not-enough-yet'])
    expect(r.focus).toEqual({ kind: 'nothing-to-fix' })
    expect(r.knowsTheMoves.judged).toHaveLength(8)
    const text = kidReportWords(r)
    expectHonestWords(text)
    expect(text).toContain('Next session: Nothing to fix')
    expect(text).toContain("Only Flash's first setting so far")
  })

  it('accurate but with real off days: Steady is the lowest line and the focus', () => {
    const r = reportAtEnd(KIDS.offDays())
    expect(r.steady.offDays).toBe(5)
    expect(r.steady.judged).toBe(20)
    expect(marks(r)).toEqual(['yes', 'yes', 'getting-there', 'yes', 'not-enough-yet'])
    expect(r.focus).toEqual({ kind: 'line', line: 'steady', mark: 'getting-there' })
    const text = kidReportWords(r)
    expectHonestWords(text)
    expect(text).toContain('5 of the 20 sessions we can judge were off days')
    expect(text).toContain('The lowest line is Steady day to day (getting there)')
  })

  it('stuck on one move: that move stands out and is the focus', () => {
    const r = reportAtEnd(KIDS.stuckOnOneMove())
    expect(r.knowsTheMoves.state).toBe('getting-there')
    expect(r.knowsTheMoves.standingOut.map((m) => m.skillId)).toEqual(['tenComplements.7=10-3'])
    expect(r.focus).toMatchObject({ kind: 'move', move: { skillId: 'tenComplements.7=10-3' } })
    const m = r.knowsTheMoves.standingOut[0]
    const text = kidReportWords(r)
    expectHonestWords(text)
    expect(text).toContain('Practise the move tenComplements.7=10-3 ("+7 = +10 - 3")')
    expect(text).toContain(
      `right ${m.with.right} of ${m.with.of} times; other sums ${m.without.right} of ${m.without.of}`
    )
  })

  it('slow: Quick says not yet and is the focus', () => {
    const r = reportAtEnd(KIDS.slow())
    expect(marks(r)).toEqual(['yes', 'yes', 'yes', 'not-yet', 'not-enough-yet'])
    expect(r.quick.secondsPerNumber).toBeGreaterThan(10)
    expect(r.focus).toEqual({ kind: 'line', line: 'quick', mark: 'not-yet' })
    const text = kidReportWords(r)
    expectHonestWords(text)
    expect(text).toMatch(/takes about 1\d seconds a number/)
  })

  it('brand new: every line says not enough yet, and so does the card', () => {
    const r = reportAtEnd(KIDS.brandNew())
    expect(marks(r)).toEqual(Array(5).fill('not-enough-yet'))
    expect(r.focus).toEqual({ kind: 'not-enough-yet' })
    const text = kidReportWords(r)
    expectHonestWords(text)
    expect(text).toContain('Next session: Not enough practice yet')
    expect(text).toContain('Only 16 sums we can check so far; this line needs 20.')
    expect(text).not.toMatch(/: (yes|getting there|not yet)\./)
  })

  it('stopped for two months: the report holds as of the last session, and the words say how long ago', () => {
    const history = KIDS.stoppedTwoMonths()
    const last = lastAt(history)
    const atLast = kidReportAsOf(history, last)
    const later = kidReportAsOf(history, last + 61 * DAY)
    expect({ ...later, asOf: 0 }).toEqual({ ...atLast, asOf: 0 })
    expect(marks(later)).toEqual(['yes', 'yes', 'yes', 'yes', 'not-enough-yet'])
    const text = kidReportWords(later)
    expectHonestWords(text)
    expect(text).toContain('the last session was 61 days before this report')
    expect(kidReportWords(atLast)).not.toContain('days before this report')
  })

  it('sitting exactly on a bar: the hold keeps the mark still until the number has clearly moved', () => {
    // Linear only (always clean): 20 sessions at 17 of 20, then 16, then 15
    const lin = (right: number): AnswerSpec[] =>
      Array.from({ length: 20 }, (_, i) => ({ pres: 'linear', right: i < right }))
    const rights = [...Array(20).fill(17), ...Array(20).fill(16), ...Array(20).fill(15)]
    const history = rights.map((r, i) => session({ at: START + i * DAY, answers: lin(r) }))
    const steps = walkKidReport(history, START + 100 * DAY)
    const right = steps.map((s) => s.report.getsItRight)
    // At session 40 the window is all 16s: 0.80, on the bar
    expect(right[39].share).toBeCloseTo(0.8)
    expect(right[39].state).toBe('yes')
    // The first 15s take it under the bar; the mark holds until 0.77
    expect(right[40].share).toBeCloseTo(0.7975)
    expect(right[50].share).toBeCloseTo(0.7725)
    expect(right.slice(40, 51).every((l) => l.state === 'yes')).toBe(true)
    expect(right[51].share).toBeCloseTo(0.77)
    expect(right[51].state).toBe('getting-there')
    // Back up: 17s again; getting there holds until 0.83
    const up = [
      ...history,
      ...Array.from({ length: 20 }, (_, i) =>
        session({ at: START + (60 + i) * DAY, answers: lin(17) })
      ),
    ]
    const upSteps = walkKidReport(up, START + 200 * DAY).map((s) => s.report.getsItRight)
    const firstYes = upSteps.findIndex((l, i) => i > 51 && l.state === 'yes')
    expect(upSteps[firstYes].share as number).toBeGreaterThanOrEqual(0.83 - 1e-9)
    expect(upSteps[firstYes - 1].share as number).toBeGreaterThanOrEqual(0.8)
    expect(upSteps[firstYes - 1].state).toBe('getting-there')
  })

  it('older rows legacy, newer rows with the pad record, with and without refusals', () => {
    const legacy = (i: number) =>
      session({
        at: START + i * DAY,
        answers: [
          ...Array.from(
            { length: 10 },
            (_, k): AnswerSpec => ({ pres: 'abacus', legacy: true, right: k < 9 })
          ),
          ...Array.from({ length: 5 }, (): AnswerSpec => ({ pres: 'visualization', legacy: true })),
          ...Array.from(
            { length: 5 },
            (_, k): AnswerSpec => ({ pres: 'linear', legacy: true, right: k < 4 })
          ),
          // a legacy retry, right: not an answer
          { pres: 'linear', legacy: true, kind: 'retry' },
        ],
      })
    const recorded = (i: number) =>
      session({
        at: START + i * DAY,
        answers: [
          ...Array.from({ length: 7 }, (): AnswerSpec => ({ pres: 'abacus', entry: 'clean' })),
          { pres: 'abacus', entry: 'refused' },
          { pres: 'abacus', entry: 'refused' },
          { pres: 'abacus', entry: 'clean', right: false },
          ...Array.from({ length: 5 }, (): AnswerSpec => ({ pres: 'linear' })),
        ],
      })
    const history = [
      ...Array.from({ length: 10 }, (_, i) => legacy(i)),
      ...Array.from({ length: 10 }, (_, i) => recorded(10 + i)),
    ]
    const r = reportAtEnd(history)
    // Linear: 10 × 4 + 10 × 5 right of 100; recorded Abacus: 10 × 7 of 100
    expect(r.getsItRight.tally).toEqual({ right: 160, of: 200 })
    expect(r.getsItRight.leftOut).toBe(150)
    expect(r.getsItRight.older).toEqual({ right: 40, of: 50 })
    expect(r.getsItRight.newer).toEqual({ right: 120, of: 150 })
    expect(r.getsItRight.state).toBe('yes')
    // Usual over every sum: legacy 9 + 5 + 4, recorded 7 + 5, per session
    expect(r.usual).toEqual({ right: 300, of: 350 })
    const text = kidReportWords(r)
    expectHonestWords(text)
    expect(text).toContain(
      '160 of 200 sums we can check came out right with no help (about 8 in 10)'
    )
    expect(text).toContain('150 Abacus and Visualize sums without that record are left out')
  })
})

describe('the tool', () => {
  it('reads its arguments', () => {
    expect(
      parseKidReportArgs(['--sessions', 'a.jsonl', '--as-of', '2026-12-07', '--trace', '5'])
    ).toEqual({
      sessions: 'a.jsonl',
      db: 'data/sqlite.db',
      asOf: '2026-12-07',
      trace: 5,
    })
    expect(() => parseKidReportArgs([])).toThrow(/--sessions or --player/)
    expect(() => parseKidReportArgs(['--sessions', 'a', '--player', 'b'])).toThrow()
    expect(() => parseKidReportArgs(['--sessions', 'a', '--as-of', '7/12/2026'])).toThrow()
  })

  it('the as-of day ends at its last second (UTC)', () => {
    expect(endOfDay('2026-12-07')).toBe(Date.UTC(2026, 11, 8) / 1000 - 1)
  })

  it('reads the JSONL rows as the database stores them, seconds and stored JSON', () => {
    const history = KIDS.offDays()
    const text = `${history.map((s) => JSON.stringify(s)).join('\n')}\n`
    const read = sessionsFromJsonl(text)
    expect(read).toHaveLength(history.length)
    expect(reportAtEnd(read)).toEqual(reportAtEnd(history))
    // parts and results as JSON text (as a raw column) read the same
    const asText = sessionsFromJsonl(
      history
        .map((s) =>
          JSON.stringify({
            ...s,
            parts: JSON.stringify(s.parts),
            results: JSON.stringify(s.results),
          })
        )
        .join('\n')
    )
    expect(reportAtEnd(asText)).toEqual(reportAtEnd(history))
  })

  it('prints the report and the trace, with no more than four characters of an id', () => {
    const history = KIDS.stuckOnOneMove()
    const day = dayOfSeconds(lastAt(history))
    const out = kidReportText(history, day, 3, 'made-up-kid-0001')
    expect(out.split('\n')[0]).toBe(`Kid made, as of ${day}`)
    expect(out).not.toContain('made-up-kid')
    expect(out).not.toContain('made-up-session')
    const trace = out.split('\n').slice(-3)
    expect(trace).toHaveLength(3)
    expect(trace[2]).toContain(`${day}  made  right yes`)
    expect(trace[2]).toContain('focus: move tenComplements.7=10-3')
  })

  it('an as-of day before any session reports nothing to say', () => {
    const out = kidReportText(KIDS.steadyAccurate(), '2025-01-01', 2, undefined)
    expect(out).toContain('No finished practice with answers up to 1 Jan 2025')
    expect(out).toContain('Next session: Not enough practice yet')
  })
})
