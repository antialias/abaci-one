/**
 * Listening's schedule (A36, A37.1): the gap between two numbers is counted
 * from the loud part of one to the loud part of the next, the whole word is
 * played (its quiet edges sit inside the gap), a number never starts before
 * the one before has ended, and the clips of one number stay 60 ms apart.
 */
import { describe, expect, it } from 'vitest'
import { INNER_GAP_MS, scheduleOf } from '../browser/schedule'
import type { WordSpan } from '../browser/trim'

/** A clip whose word starts `lead` s of quiet before its loud part and ends `tail` s after it */
function spanOf(lead: number, loud: number, tail: number, offset = 0.2): WordSpan {
  return {
    start: offset,
    end: offset + lead + loud + tail,
    coreStart: offset + lead,
    coreEnd: offset + lead + loud,
  }
}

const loudStart = (at: number, span: WordSpan) => at + (span.coreStart - span.start)
const loudEnd = (at: number, span: WordSpan) => at + (span.coreEnd - span.start)

describe('scheduleOf', () => {
  it('counts the gap from loud part to loud part, whatever the quiet edges', () => {
    const spans = new Map<string, WordSpan>([
      ['hissy', spanOf(0.2, 0.4, 0.05)], // "four": a long quiet start
      ['fading', spanOf(0.02, 0.4, 0.3)], // "three": a long quiet end
      ['crisp', spanOf(0.01, 0.3, 0.01)],
    ])
    const order = ['fading', 'hissy', 'crisp', 'fading']
    const { pieces } = scheduleOf(
      order.map((id) => [id]),
      spans,
      0.7,
      500
    )
    expect(pieces[0].at).toBe(0.7)
    for (let i = 1; i < pieces.length; i++) {
      const before = loudEnd(pieces[i - 1].at, spans.get(order[i - 1])!)
      const now = loudStart(pieces[i].at, spans.get(order[i])!)
      expect(now - before).toBeCloseTo(0.5, 9)
    }
  })

  it('plays the whole word: offset and duration are the span, quiet edges included', () => {
    const span = spanOf(0.2, 0.4, 0.3)
    const { pieces } = scheduleOf([['w']], new Map([['w', span]]), 1, 500)
    expect(pieces[0].offset).toBe(span.start)
    expect(pieces[0].duration).toBeCloseTo(0.9, 9)
  })

  it('never starts a number before the one before has ended', () => {
    // 0.3 s of fading end, then 0.3 s of quiet start: more than the 0.5 s gap
    const fading = spanOf(0.02, 0.4, 0.3)
    const hissy = spanOf(0.3, 0.4, 0.05)
    const spans = new Map<string, WordSpan>([
      ['fading', fading],
      ['hissy', hissy],
    ])
    const { pieces, starts, ends } = scheduleOf([['fading'], ['hissy']], spans, 0, 500)
    expect(pieces[1].at).toBeCloseTo(pieces[0].at + pieces[0].duration, 9)
    expect(starts[1]).toBeGreaterThanOrEqual(ends[0])
    // The beat stretches by the overlap it refused, and no more
    expect(loudStart(pieces[1].at, hissy) - loudEnd(pieces[0].at, fading)).toBeCloseTo(0.6, 9)
  })

  it('keeps the clips of one number 60 ms apart, and counts the gap from its last clip', () => {
    const twenty = spanOf(0.02, 0.3, 0.25)
    const three = spanOf(0.15, 0.3, 0.2)
    const five = spanOf(0.05, 0.3, 0.1)
    const spans = new Map<string, WordSpan>([
      ['twenty', twenty],
      ['three', three],
      ['five', five],
    ])
    const { pieces, starts, ends } = scheduleOf([['twenty', 'three'], ['five']], spans, 0.7, 1200)
    const [a, b, c] = pieces
    expect(b.at - (a.at + a.duration)).toBeCloseTo(INNER_GAP_MS / 1000, 9)
    expect(loudStart(c.at, five) - loudEnd(b.at, three)).toBeCloseTo(1.2, 9)
    expect(starts).toEqual([a.at, c.at])
    expect(ends[0]).toBeCloseTo(b.at + b.duration, 9)
    expect(ends[1]).toBeCloseTo(c.at + c.duration, 9)
  })

  it('a clip without a span is an error, not a silence', () => {
    expect(() => scheduleOf([['missing']], new Map(), 0, 500)).toThrow('no word span')
  })
})
