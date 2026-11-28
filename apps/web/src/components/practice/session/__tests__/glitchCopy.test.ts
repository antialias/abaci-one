/**
 * Every visible string of the glitch notes is the copy lock's, verbatim
 * (practice-kinds plan of record §8 A23.9). The lock's table is read from the
 * plan itself, so a change to either side without the other fails here.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  COPIED_BUTTON,
  COPIED_MS,
  COPY_BUTTON,
  END_EARLY_END_ANYWAY,
  END_EARLY_WAIT,
  endEarlyText,
  HOLD_LINE,
  LATE_NOTE_COPY,
  NOT_AUTHORIZED_BODY,
  NOT_AUTHORIZED_TITLE,
  NOTE_COPY,
  noteText,
  PILL_SEND_NOW,
  PILL_SENDING,
  pillText,
  REF_PREFIX,
  summaryLine,
  WHY_BODY,
  WHY_FOOTER,
  WHY_LINK,
  WHY_TITLE,
} from '../glitchCopy'

const PLAN = path.resolve(__dirname, '../../../../../docs/practice-kinds/plan-of-record.md')

/** The lock's rows: id → the backticked strings of its Text cell, in order */
function lockRows(): Record<string, string[]> {
  const doc = readFileSync(PLAN, 'utf8')
  const start = doc.indexOf('##### A23.9 Copy lock')
  const end = doc.indexOf('#####', start + 1)
  expect(start).toBeGreaterThan(-1)
  const rows: Record<string, string[]> = {}
  for (const line of doc.slice(start, end).split('\n')) {
    const cells = line.split('|').map((c) => c.trim())
    if (cells.length < 4 || !/^[A-Z]\d[A-Z]?$/.test(cells[1])) continue
    rows[cells[1]] = [
      ...cells
        .slice(3)
        .join('|')
        .matchAll(/`([^`]*)`/g),
    ].map((m) => m[1])
  }
  return rows
}

const lock = lockRows()

describe('glitch copy = the A23.9 lock', () => {
  it('reads every row of the lock', () => {
    expect(Object.keys(lock).sort()).toEqual(
      [
        'E1',
        'M1',
        'N1',
        'N1L',
        'N2',
        'N2L',
        'N3',
        'N4',
        'N5',
        'N6',
        'P1',
        'R1',
        'W0',
        'W1',
        'W2',
        'W3',
        'W4',
        'W5',
        'W6',
        'W7',
      ].sort()
    )
  })

  it('N1–N5: the note, then its Why link', () => {
    for (const id of ['N1', 'N2', 'N3', 'N4', 'N5'] as const) {
      expect([NOTE_COPY[id], WHY_LINK]).toEqual(lock[id])
    }
  })

  it('N1L, N2L: a late correction names its problem, then its Why link', () => {
    const [n1l, why1] = lock.N1L
    const [n2l, why2] = lock.N2L
    expect([LATE_NOTE_COPY.N1L(7), why1]).toEqual([n1l.replace('{n}', '7'), WHY_LINK])
    expect([LATE_NOTE_COPY.N2L(7), why2]).toEqual([n2l.replace('{n}', '7'), WHY_LINK])
    expect(noteText('N1', 3)).toBe("Our mistake: problem 3 isn't right after all.")
    expect(noteText('N2', 3)).toBe('You were right on problem 3! Our screen slipped up.')
    // On time (no number) the lock's own lines stand
    expect(noteText('N1')).toBe(NOTE_COPY.N1)
    expect(noteText('N2', null)).toBe(NOTE_COPY.N2)
  })

  it('N6: the hold line, no link', () => {
    expect(lock.N6).toEqual([HOLD_LINE])
  })

  it('P1: the pill, singular and plural, and its link', () => {
    const [one, sendNow, many, sending] = lock.P1
    expect(pillText(1)).toBe(one)
    expect(PILL_SEND_NOW).toBe(sendNow)
    expect(pillText(3)).toBe(many.replace('{n}', '3'))
    expect(PILL_SENDING).toBe(sending)
  })

  it('W0–W5: the Why panel title and bodies', () => {
    expect(lock.W0).toEqual([WHY_TITLE])
    expect(lock.W1).toEqual([WHY_BODY.N1])
    expect(lock.W2).toEqual([WHY_BODY.N2])
    expect(lock.W3).toEqual([WHY_BODY.N3])
    expect(lock.W4).toEqual([WHY_BODY.N4])
    expect(lock.W5).toEqual([WHY_BODY.N5])
  })

  it('W6: the reference row and its button, Copied for 2 s', () => {
    const [refRow, refPrefix, copy, copied] = lock.W6
    expect(refRow.startsWith(REF_PREFIX)).toBe(true)
    expect(refPrefix).toBe(REF_PREFIX)
    expect(COPY_BUTTON).toBe(copy)
    expect(COPIED_BUTTON).toBe(copied)
    expect(COPIED_MS).toBe(2000)
  })

  it('W7: the footer, three states', () => {
    expect(lock.W7).toEqual([WHY_FOOTER.saving, WHY_FOOTER.saved, WHY_FOOTER.failed])
  })

  it('E1: end early with answers pending', () => {
    const [one, many, wait, endAnyway] = lock.E1
    expect(endEarlyText(1)).toBe(one)
    expect(endEarlyText(4)).toBe(many.replace('{n}', '4'))
    expect(END_EARLY_WAIT).toBe(wait)
    expect(END_EARLY_END_ANYWAY).toBe(endAnyway)
  })

  it('R1: the summary line, singular and plural', () => {
    const [one, many] = lock.R1
    expect(summaryLine(1, ['GL-7K2Q'])).toBe(one)
    expect(summaryLine(2, ['GL-7K2Q', 'GL-M4XA']).endsWith(many.replace('… {n}', ''))).toBe(true)
    expect(summaryLine(2, ['GL-7K2Q', 'GL-M4XA'])).toBe(
      'Our side had 2 glitches this session: GL-7K2Q, GL-M4XA'
    )
  })

  it('M1: the 403, unchanged', () => {
    expect(lock.M1).toEqual([NOT_AUTHORIZED_TITLE, NOT_AUTHORIZED_BODY])
  })

  it('the retired modal is gone from the practice page', () => {
    const page = readFileSync(
      path.resolve(__dirname, '../../../../app/practice/[studentId]/PracticeClient.tsx'),
      'utf8'
    )
    expect(page).not.toContain("That one didn't save")
    expect(page).not.toContain("No problem, let's keep going!")
  })
})
