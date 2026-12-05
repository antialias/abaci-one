import { describe, expect, it } from 'vitest'
import {
  FINISH_TIME,
  finishTimeOf,
  formatFinishTime,
  nextShownFinish,
  perProblemMsOf,
  roundToMinute,
} from '../finishTime'
import type { LightTry } from '../lightOf'

const t = (presentation: string, responseTimeMs: number): LightTry => ({
  isCorrect: true,
  responseTimeMs,
  hadHelp: false,
  presentation,
})

const anchor = new Date(2026, 11, 5, 16, 0, 0).getTime()
const gap = FINISH_TIME.betweenProblemsMs

describe('perProblemMsOf — each part at its own pace', () => {
  it("the session's mean for the presentation once it has three tries", () => {
    const tries = [t('abacus', 4000), t('abacus', 6000), t('abacus', 5000), t('linear', 20_000)]
    expect(perProblemMsOf('abacus', tries, 30)).toBe(5000)
  })
  it("fewer than three tries: the plan's figure, else 10 s", () => {
    const tries = [t('linear', 20_000), t('linear', 20_000)]
    expect(perProblemMsOf('linear', tries, 12)).toBe(12_000)
    expect(perProblemMsOf('linear', tries, null)).toBe(FINISH_TIME.defaultPerProblemMs)
    expect(perProblemMsOf('linear', [], 0)).toBe(10_000)
  })
})

describe('finishTimeOf', () => {
  it('sums each part at its own time per problem, plus the breaks ahead', () => {
    const tries = [t('abacus', 4000), t('abacus', 4000), t('abacus', 4000)]
    const at = finishTimeOf({
      anchorMs: anchor,
      partsLeft: [
        { presentation: 'abacus', remaining: 3 },
        { presentation: 'linear', remaining: 2 },
      ],
      tries,
      planSecondsPerProblem: 8,
      breaksAheadMs: 5 * 60_000,
    })
    expect(at).toBe(anchor + 3 * (4000 + gap) + 2 * (8000 + gap) + 5 * 60_000)
  })

  it('stays put on pace: a problem done at the mean moves the estimate by nothing', () => {
    const tries = [t('abacus', 6000), t('abacus', 6000), t('abacus', 6000)]
    const before = finishTimeOf({
      anchorMs: anchor,
      partsLeft: [{ presentation: 'abacus', remaining: 5 }],
      tries,
      breaksAheadMs: 0,
    })
    const after = finishTimeOf({
      anchorMs: anchor + 6000 + gap,
      partsLeft: [{ presentation: 'abacus', remaining: 4 }],
      tries: [...tries, t('abacus', 6000)],
      breaksAheadMs: 0,
    })
    expect(after).toBe(before)
  })
})

describe('the shown time', () => {
  it('rounds to the minute', () => {
    expect(roundToMinute(anchor + 29_000)).toBe(anchor)
    expect(roundToMinute(anchor + 31_000)).toBe(anchor + 60_000)
  })
  it('moves only for a change of a minute or more', () => {
    const shown = nextShownFinish(null, anchor + 10 * 60_000)
    expect(shown).toBe(anchor + 10 * 60_000)
    expect(nextShownFinish(shown, anchor + 10 * 60_000 + 29_000)).toBe(shown)
    expect(nextShownFinish(shown, anchor + 10 * 60_000 - 29_000)).toBe(shown)
    expect(nextShownFinish(shown, anchor + 11 * 60_000)).toBe(anchor + 11 * 60_000)
  })
  it('is hour and minutes, without AM/PM', () => {
    const text = formatFinishTime(new Date(2026, 11, 5, 16, 35).getTime(), 'en-US')
    expect(text).toBe('4:35')
    expect(formatFinishTime(new Date(2026, 11, 5, 16, 35).getTime(), 'de-DE')).toBe('16:35')
  })
})
