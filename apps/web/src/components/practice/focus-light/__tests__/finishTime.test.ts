import { describe, expect, it } from 'vitest'
import {
  afterAnswerMsOf,
  FINISH_TIME,
  finishTimeOf,
  formatFinishTime,
  nextShownFinish,
  partsLeftOf,
  perProblemMsOf,
  roundToMinute,
} from '../finishTime'
import { retriesOwedOf } from '@/lib/curriculum/parts/cursor/retry-rounds'
import type { LightTry } from '../lightOf'

const t = (presentation: string, responseTimeMs: number): LightTry => ({
  isCorrect: true,
  responseTimeMs,
  hadHelp: false,
  presentation,
})

const anchor = new Date(2026, 11, 5, 16, 0, 0).getTime()
const gap = FINISH_TIME.afterRightMs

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
  it('an estimate wobbling about the half minute never flips the minute', () => {
    const shown = anchor // 4:00 shown
    expect(nextShownFinish(shown, anchor + 31_000)).toBe(shown)
    expect(nextShownFinish(shown, anchor + 29_000)).toBe(shown)
    expect(nextShownFinish(shown, anchor + 59_000)).toBe(shown)
    expect(nextShownFinish(shown, anchor + 60_000)).toBe(anchor + 60_000)
    expect(nextShownFinish(shown, anchor - 61_000)).toBe(anchor - 60_000)
  })
})

describe('the work left', () => {
  const q = (i: number) => ({ slotId: `s${i}`, originalSlotIndex: i, epochNumber: 1 })
  it('a first pass owes its wrong tries queued for the retry round', () => {
    expect(retriesOwedOf({ slotIndex: 4, retry: undefined })).toBe(0)
    expect(
      retriesOwedOf({
        slotIndex: 4,
        retry: {
          currentEpoch: 0,
          pendingRetries: [q(1), q(3)],
          currentEpochItems: [],
          currentRetryIndex: 0,
        },
      })
    ).toBe(2)
    expect(retriesOwedOf(undefined)).toBe(0)
  })
  it("a retry round owes its items left, the one on screen included, skipping redeemed ones", () => {
    expect(
      retriesOwedOf({
        slotIndex: 6,
        retry: {
          currentEpoch: 1,
          pendingRetries: [{ ...q(0), epochNumber: 2 }],
          currentEpochItems: [q(0), q(2), q(4), q(5)],
          currentRetryIndex: 1,
          redeemedSlots: [4],
        },
      })
    ).toBe(3)
  })
  it("adds a part's owed retries to its untried problems", () => {
    const report = {
      position: { segment: { kind: 'part' as const, partIndex: 0 } },
      parts: [
        { partIndex: 0, plannedProblems: 6, problems: 6 },
        { partIndex: 1, plannedProblems: 5, problems: 0 },
      ],
    }
    const left = partsLeftOf([], report as never, 0, (i) => (i === 0 ? 2 : 0))
    expect(left.map((p) => p.remaining)).toEqual([2, 5])
  })
  it("the pause after an answer is weighted by the session's right and wrong", () => {
    expect(afterAnswerMsOf([])).toBe(500)
    const r = { isCorrect: true }
    const w = { isCorrect: false }
    expect(afterAnswerMsOf([r, r, r, w])).toBe(750)
  })
  it("adds the part change's screen before each part ahead", () => {
    const at = finishTimeOf({
      anchorMs: anchor,
      partsLeft: [
        { presentation: 'abacus', remaining: 1 },
        { presentation: 'linear', remaining: 1 },
        { presentation: 'linear', remaining: 0 },
      ],
      tries: [],
      planSecondsPerProblem: 10,
      breaksAheadMs: 0,
      partChangeMs: 7000,
    })
    expect(at).toBe(anchor + 2 * (10_000 + gap) + 7000)
  })
  it('is hour and minutes, without AM/PM', () => {
    const text = formatFinishTime(new Date(2026, 11, 5, 16, 35).getTime(), 'en-US')
    expect(text).toBe('4:35')
    expect(formatFinishTime(new Date(2026, 11, 5, 16, 35).getTime(), 'de-DE')).toBe('16:35')
  })
})
