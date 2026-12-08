/**
 * The report page's words (A58): the headline in its four states, "Practise
 * it", the ten-complement family's heading, the page's pieces, what a
 * "Make it the focus" session held, and the start screen's day. Made-up
 * kids and names only.
 */

import { describe, expect, it } from 'vitest'
import { MOVE_CARDS } from '../cards'
import { kidReportAsOf } from '../reading'
import {
  askedDayWords,
  focusRequestWords,
  focusWords,
  headlineWords,
  leanWords,
  reportPageWords,
} from '../words'
import { DAY, KIDS } from './made-up-kids'

function reportAtEnd(sessions: ReturnType<typeof KIDS.steadyAccurate>) {
  const last = Math.max(...sessions.map((s) => s.completedAt ?? 0))
  return kidReportAsOf(sessions, last)
}

describe('the headline', () => {
  it('a move stands out: "<Name> is stuck on one move."', () => {
    const r = reportAtEnd(KIDS.stuckOnOneMove())
    expect(r.focus.kind).toBe('move')
    expect(headlineWords(r, 'Pip')).toBe('Pip is stuck on one move.')
  })

  it('a line leads: "<Name>: one thing to watch, <phrase>."', () => {
    const slow = reportAtEnd(KIDS.slow())
    expect(headlineWords(slow, 'Pip')).toBe('Pip: one thing to watch, answering quickly.')
    const offDays = reportAtEnd(KIDS.offDays())
    expect(headlineWords(offDays, 'Pip')).toBe('Pip: one thing to watch, having steady days.')
    const right = {
      ...slow,
      focus: { kind: 'line', line: 'getsItRight', mark: 'not-yet' } as const,
    }
    expect(headlineWords(right, 'Pip')).toBe('Pip: one thing to watch, getting sums right.')
    const holds = {
      ...slow,
      focus: { kind: 'line', line: 'holdsNumbers', mark: 'not-yet' } as const,
    }
    expect(headlineWords(holds, 'Pip')).toBe(
      'Pip: one thing to watch, holding numbers in the head.'
    )
  })

  it('nothing to change: "<Name> is on track. Nothing to change."', () => {
    const r = reportAtEnd(KIDS.steadyAccurate())
    expect(r.focus.kind).toBe('nothing-to-fix')
    expect(headlineWords(r, 'Pip')).toBe('Pip is on track. Nothing to change.')
  })

  it('too soon: says how many times the kid has practised', () => {
    const r = reportAtEnd(KIDS.brandNew())
    expect(r.focus.kind).toBe('not-enough-yet')
    expect(r.sessionsEver).toBe(2)
    expect(headlineWords(r, 'Pip')).toBe('Too soon to say. Pip has practised twice.')
    expect(headlineWords({ ...r, sessionsEver: 1 }, 'Pip')).toBe(
      'Too soon to say. Pip has practised once.'
    )
    expect(headlineWords({ ...r, sessionsEver: 4 }, 'Pip')).toBe(
      'Too soon to say. Pip has practised 4 times.'
    )
    expect(headlineWords({ ...r, sessionsEver: 0 }, 'Pip')).toBe(
      'Too soon to say. Pip has not practised yet.'
    )
  })
})

describe("the owner's word choices", () => {
  it('"Practise it:" on the Next session card, never "Teach it:"', () => {
    const r = reportAtEnd(KIDS.stuckOnOneMove())
    expect(focusWords(r.focus)).toMatch(/^Practise it: Adding 7 when there's no room\. 3 \+ 7:/)
    const page = reportPageWords(r, 'Pip')
    expect(page.next.title).toBe("Practise it: Adding 7 when there's no room")
    expect(JSON.stringify(page)).not.toContain('Teach it')
  })

  it('the ten-complement family is "Adding when there\'s no room"', () => {
    expect(MOVE_CARDS['tenComplements.6=10-4'].family).toBe(
      "Adding when there's no room: ten on, some off"
    )
    expect(JSON.stringify(MOVE_CARDS)).not.toContain('rod is full:')
  })
})

describe('the page', () => {
  it("the five lines in the marks' order, with short names", () => {
    const page = reportPageWords(reportAtEnd(KIDS.stuckOnOneMove()), 'Pip')
    expect(page.lines.map((l) => l.short)).toEqual(['Moves', 'Right', 'Steady', 'Quick', 'Memory'])
    expect(page.lines[0].name).toBe('Knows the moves')
    expect(page.about).toMatch(/^Read from this kid's last 20 sessions/)
  })

  it("the moves line's gaps name the move that stands out; only counted numbers", () => {
    const r = reportAtEnd(KIDS.stuckOnOneMove())
    const moves = reportPageWords(r, 'Pip').lines[0]
    const out = moves.gaps.find((g) => g.standsOut)
    expect(out?.name).toBe("Adding 7 when there's no room")
    const m = r.knowsTheMoves.standingOut[0]
    expect(out?.with).toEqual(m.with)
    expect(out?.without).toEqual(m.without)
    expect(moves.halves.map((h) => h.label)).toEqual(['Newer 10 sessions', 'Older 10 sessions'])
    expect(moves.from).not.toContain('The biggest gaps')
  })

  it('Steady names its off days on their own', () => {
    const steady = reportPageWords(reportAtEnd(KIDS.offDays()), 'Pip').lines[2]
    expect(steady.offDays).toHaveLength(5)
    expect(steady.offDays[0]).toMatch(/^\d+ \w{3} \d{4} \(finished \d+:\d\d (am|pm)\)$/)
    expect(steady.from).not.toContain('The off days')
  })

  it("a line with no advice has no why; a line's advice keeps its why", () => {
    expect(reportPageWords(reportAtEnd(KIDS.stuckOnOneMove()), 'Pip').why).toBeNull()
    expect(reportPageWords(reportAtEnd(KIDS.slow()), 'Pip').why).toMatch(/^Asking a kid to hurry/)
  })
})

describe('what a "Make it the focus" session held', () => {
  const move = 'tenComplements.6=10-4'

  it('leaned: counts in the leaning parts, and the part that could not', () => {
    const w = leanWords({
      skillId: move,
      leaned: true,
      parts: [
        { type: 'abacus', leaned: true },
        { type: 'visualization', leaned: false, reason: 'not-open' },
        { type: 'linear', leaned: false, reason: 'not-open' },
        { type: 'flash_anzan', leaned: false, reason: 'kind-cannot-lean' },
      ],
      tries: { answered: 10, neededMove: 6, neededMoveRight: 4 },
    })
    expect(w.heading).toBe('Last session leaned on it')
    expect(w.moveName).toBe("Adding 6 when there's no room")
    expect(w.lines).toEqual([
      '6 of 10 Abacus sums needed the move. 4 of those 6 came out right.',
      'Visualize and Linear did not lean: this move is not open there yet.',
    ])
  })

  it('could not lean: its reason in plain words', () => {
    const w = leanWords({
      skillId: move,
      leaned: false,
      parts: [
        { type: 'visualization', leaned: false, reason: 'not-open' },
        { type: 'linear', leaned: false, reason: 'not-open' },
      ],
      tries: { answered: 0, neededMove: 0, neededMoveRight: 0 },
    })
    expect(w.heading).toBe('Last session could not lean on it')
    expect(w.lines).toEqual(['This move is not open in Visualize or Linear yet.'])
    expect(
      leanWords({
        skillId: move,
        leaned: false,
        parts: [{ type: 'flash_anzan', leaned: false, reason: 'kind-cannot-lean' }],
        tries: null,
      }).lines
    ).toEqual(['The session had no Abacus, Visualize or Linear sums.'])
  })
})

describe("the start screen's line", () => {
  const now = Date.UTC(2026, 11, 7, 18) / 1000 // a Monday

  it('the day it was asked for: today, yesterday, a weekday, a date', () => {
    expect(askedDayWords(now - 3600, now)).toBe('today')
    expect(askedDayWords(now - DAY, now)).toBe('yesterday')
    expect(askedDayWords(now - 3 * DAY, now)).toBe('Friday')
    expect(askedDayWords(now - 9 * DAY, now)).toBe('28 Nov 2026')
  })

  it("in the reader's time zone", () => {
    // 02:00 UTC on Monday is Sunday evening in Chicago
    const at = Date.UTC(2026, 11, 7, 2) / 1000
    expect(askedDayWords(at, now, { timeZone: 'UTC' })).toBe('today')
    expect(askedDayWords(at, now, { timeZone: 'America/Chicago' })).toBe('yesterday')
  })

  it('names the move and the day', () => {
    const w = focusRequestWords(
      { skillId: 'tenComplements.6=10-4', requestedAt: new Date((now - DAY) * 1000).toISOString() },
      now
    )
    expect(`${w.leansOn} ${w.moveName}. ${w.asked}`).toBe(
      "This session leans on Adding 6 when there's no room. Asked for on the report, yesterday."
    )
  })
})
