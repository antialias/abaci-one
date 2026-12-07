/**
 * The kinds that run the conformance suite (practice-kinds §4 K4): arithmetic,
 * as its parts are stored; the stub `read_abacus` kind
 * (`parts/__tests__/fixtures/read-abacus-kind.ts`), which is written against
 * the contract alone and has its own cursor (no retry rounds); and the real
 * Read the abacus (K7, `parts/read-abacus/`); Friends of 5 and 10 (K9,
 * `parts/friends/`); Counting by (`parts/counting-by/`); Times tables
 * (`parts/times-tables/`); Multiply (`parts/multiply/`); and Divide
 * (`parts/divide/`).
 */

import type { ProblemSlot, SessionPart, SlotResult } from '@/db/schema/session-plans'
import type {
  ReadAbacusItem,
  ReadAbacusPart,
} from '@/lib/curriculum/parts/__tests__/fixtures/read-abacus-kind'
import type { ArithmeticItem } from '@/lib/curriculum/parts/arithmetic/state'
import type { CountingItem, CountingPart } from '@/lib/curriculum/parts/counting-by/content'
import {
  type DivideItem,
  type DividePart,
  divideAnswerOf,
} from '@/lib/curriculum/parts/divide/content'
import {
  type FriendsItem,
  type FriendsPart,
  friendsAnswerOf,
} from '@/lib/curriculum/parts/friends/content'
import type { MultiplyItem, MultiplyPart } from '@/lib/curriculum/parts/multiply/content'
import type {
  ReadAbacusItem as RealReadAbacusItem,
  ReadAbacusPart as RealReadAbacusPart,
} from '@/lib/curriculum/parts/read-abacus/content'
import { readAbacusItemOf } from '@/lib/curriculum/parts/read-abacus/plan'
import {
  type TimesTablesItem,
  type TimesTablesPart,
  timesTablesAnswerOf,
} from '@/lib/curriculum/parts/times-tables/content'
import type { KindFixtures } from './suite'

const SKILLS = ['basic.directAddition']

/** Arithmetic: an abacus part of slots with fixed problems (`p<part>s<slot>`). */
export const arithmeticFixtures: KindFixtures = {
  part(items, partNumber) {
    const part: SessionPart = {
      kind: 'arithmetic',
      partNumber: partNumber as SessionPart['partNumber'],
      type: 'abacus',
      format: 'vertical',
      useAbacus: true,
      slots: Array.from({ length: items }, (_, s): ProblemSlot => {
        const terms = [10 * partNumber + s + 1, s + 2]
        return {
          slotId: `p${partNumber}s${s}`,
          index: s,
          purpose: 'focus',
          constraints: {},
          problem: { terms, answer: terms[0] + terms[1], skillsRequired: SKILLS },
        }
      }),
      estimatedMinutes: 2,
    }
    return part
  },
  answer(item, correct) {
    const answer = (item as ArithmeticItem).problem!.answer
    return correct ? answer : answer + 1
  },
  payload: () => ({ kind: 'arithmetic', usedOnScreenAbacus: false }),
  skillsOf: (item) => (item as ArithmeticItem).problem?.skillsRequired ?? [],
  retryRounds: 2,
  doOverAfterDivulged: 'refused',
  // A row as every recorder wrote it before the envelope (K1): no tryId, no
  // try record, no envelope; the normalizer derives them
  legacyRow(part) {
    const slot = (part as SessionPart).slots[0]
    const problem = slot.problem!
    const row = {
      slotId: slot.slotId,
      partNumber: part.partNumber,
      slotIndex: 0,
      problem,
      studentAnswer: problem.answer,
      isCorrect: true,
      responseTimeMs: 4000,
      skillsExercised: problem.skillsRequired,
      usedOnScreenAbacus: false,
      timestamp: new Date('2025-06-01T00:00:00.000Z'),
      hadHelp: false,
      incorrectAttempts: 0,
    } satisfies SlotResult
    return {
      row,
      expected: {
        itemId: slot.slotId,
        outcome: 'answered',
        answer: problem.answer,
        isCorrect: true,
        evidence: { skills: problem.skillsRequired, presentation: 'abacus' },
      },
    }
  },
}

/**
 * Arithmetic's Flash (K8): a flash_anzan part of slots with fixed problems
 * (`p<part>s<slot>`), level 3. Its tries are recorded and not counted
 * (evidence null), so no try bumps a skill; the server builds the payload's
 * level and pacing from the part; no retry rounds (A50: a miss shows its
 * total and is not asked again); no legacy rows.
 */
export const flashFixtures: KindFixtures = {
  part(items, partNumber) {
    const part = {
      ...arithmeticFixtures.part(items, partNumber),
      type: 'flash_anzan',
      presentation: 'flash_anzan',
      useAbacus: false,
      level: 3,
      pacing: { perTermMs: 1000 },
    } as SessionPart
    return part
  },
  answer: arithmeticFixtures.answer,
  payload: () => ({ kind: 'arithmetic', termsRevealedAtMs: [700, 1700, 2700], replays: 0 }),
  skillsOf: () => [],
  retryRounds: 0,
  doOverAfterDivulged: 'refused',
  legacyRow: null,
}

/**
 * Arithmetic's Flash on the dials (A47): the same part with a run (finding,
 * from the easiest) and every slot at its dials. Each try says the dials of
 * the slot it showed, as the screen does (review F2), so after each counted
 * first try the server moves the run and may make the next slot's problem
 * anew, and the suite reads each item from the plan as it stands.
 */
export const flashDialsFixtures: KindFixtures = {
  ...flashFixtures,
  part(items, partNumber) {
    const easiest = { numbers: 2, perTermMs: 2000, sums: 1 }
    const base = flashFixtures.part(items, partNumber) as SessionPart
    const { level: _level, ...part } = base as SessionPart & { level?: number }
    return {
      ...part,
      pacing: { perTermMs: 2000 },
      slots: part.slots.map((slot) => ({ ...slot, flash: easiest })),
      flash: {
        mode: 'finding',
        reason: 'first',
        dials: easiest,
        found: { numbers: false, perTermMs: false, sums: false },
        foothold: true,
        footholdNext: 'numbers',
        lastRight: null,
        bounds: { numbersMaxAtSums: [5, 7, 7, 7], sums: [1, 3] },
      },
    } as SessionPart
  },
  payload: (item, part) => ({
    ...flashFixtures.payload(item, part),
    dialsShown: part.slots[(item as { originalSlotIndex: number }).originalSlotIndex]?.flash,
  }),
}

/**
 * Arithmetic's Listening (K10): a listening part of slots with fixed
 * problems, level 4 (3 numbers, quickly). Recorded, not counted, as Flash's;
 * the server builds level and pacing from the part and keeps the screen's
 * `replays` and `spoke`; no legacy rows.
 */
export const listeningFixtures: KindFixtures = {
  part(items, partNumber) {
    const part = {
      ...arithmeticFixtures.part(items, partNumber),
      type: 'listening',
      presentation: 'listening',
      useAbacus: false,
      level: 4,
      pacing: { gapMs: 500, perTermMs: 1400 },
    } as SessionPart
    return part
  },
  answer: arithmeticFixtures.answer,
  payload: () => ({ kind: 'arithmetic', replays: 0, spoke: 'clips' }),
  skillsOf: () => [],
  retryRounds: 2,
  doOverAfterDivulged: 'refused',
  legacyRow: null,
}

/** The stub `read_abacus` kind: bead pictures to read (`p<part>i<item>`). */
export const readAbacusFixtures: KindFixtures = {
  part(items, partNumber) {
    const part: ReadAbacusPart = {
      kind: 'read_abacus',
      partNumber,
      content: {
        items: Array.from(
          { length: items },
          (_, i): ReadAbacusItem => ({
            itemId: `p${partNumber}i${i}`,
            beadState: [i % 5, (i + 1) % 5],
            expectedValue: 10 * (i % 5) + ((i + 1) % 5),
            skillsRequired: ['read.tens'],
          })
        ),
      },
    }
    return part
  },
  answer(item, correct) {
    const value = (item as ReadAbacusItem).expectedValue
    return correct ? value : value + 1
  },
  // Its snapshot lives in the payload once (§3.1); its evidence reads it there
  payload: (item) => ({ kind: 'read_abacus', item }),
  skillsOf: (item) => (item as ReadAbacusItem).skillsRequired,
  retryRounds: 0,
  // The stub shows the answer after every wrong try and still takes a
  // do-over of it (the shared cursor refuses one): practice-only (A17)
  doOverAfterDivulged: 'practice_only',
  legacyRow: null,
}

/**
 * The real Read the abacus (K7): numbers on the abacus to type back
 * (`p<part>i<item>`). Its tries are recorded and not counted (evidence null,
 * plan of record A32), so no try bumps a skill; no legacy rows.
 */
export const realReadAbacusFixtures: KindFixtures = {
  part(items, partNumber) {
    const part: RealReadAbacusPart = {
      kind: 'read_abacus',
      presentation: 'static',
      partNumber,
      content: {
        level: 3,
        items: Array.from({ length: items }, (_, i) =>
          readAbacusItemOf(`p${partNumber}i${i}`, 100 + 37 * i, 3)
        ),
      },
    }
    return part
  },
  answer(item, correct) {
    const value = (item as RealReadAbacusItem).value
    return correct ? value : value + 1
  },
  // The server builds the payload from its content (`snapshotOf`)
  payload: () => ({ kind: 'read_abacus' }),
  skillsOf: () => [],
  retryRounds: 2,
  doOverAfterDivulged: 'refused',
  legacyRow: null,
}

/**
 * Friends of 5 and 10 (K9): sentences with a gap to fill with one digit
 * (`p<part>i<item>`). Recorded and not counted (evidence null), so no try
 * bumps a skill; no legacy rows. A wrong answer is still a digit, as the
 * server refuses anything else.
 */
export const friendsFixtures: KindFixtures = {
  part(items, partNumber) {
    const part: FriendsPart = {
      kind: 'friends',
      presentation: 'quickfire',
      partNumber,
      content: {
        level: 2,
        targets: [5, 10],
        items: Array.from({ length: items }, (_, i) => {
          const target = i % 2 === 0 ? 5 : 10
          return { itemId: `p${partNumber}i${i}`, target, shown: 1 + (i % (target - 1)) }
        }),
      },
    }
    return part
  },
  answer(item, correct) {
    const answer = friendsAnswerOf(item as FriendsItem)
    return correct ? answer : (answer % 9) + 1
  },
  // The server builds the payload from its content (`snapshotOf`)
  payload: () => ({ kind: 'friends', presentation: 'quickfire' }),
  skillsOf: () => [],
  retryRounds: 2,
  doOverAfterDivulged: 'refused',
  legacyRow: null,
}

/**
 * Counting by: one chain by 2 from 3, three additions a stretch, each cue
 * the value one addition short of the check-in (`p<part>i<item>`). No retry
 * rounds (a wrong check-in shows the value), recorded and not counted, no
 * legacy rows. A wrong answer is still a whole number, as the server
 * refuses anything else.
 */
/** The starts of the Counting by fixture's runs */
const COUNTING_STARTS: readonly number[] = [3, 40]

export const countingFixtures: KindFixtures = {
  part(items, partNumber) {
    // Two runs when there are two items or more, by 2 from 3 and by 2 from
    // 40: the second half of the items is the second run, from its own start
    const firstRun = items > 1 ? Math.ceil(items / 2) : items
    const runs = items > 1 ? COUNTING_STARTS : COUNTING_STARTS.slice(0, 1)
    const part: CountingPart = {
      kind: 'counting_by',
      presentation: 'chain',
      partNumber,
      content: {
        level: 1,
        runs: runs.map((start) => ({
          chain: { shape: 'same' as const, step: 2 },
          direction: 'up' as const,
          start,
          skills: [],
        })),
        secondsPerAddition: 6,
        items: Array.from({ length: items }, (_, i) => {
          const run = i < firstRun ? 0 : 1
          const k = run === 0 ? i : i - firstRun
          return {
            itemId: `p${partNumber}i${i}`,
            run,
            from: 3 * k,
            count: 3 * k + 3,
            // valueAt(count − 1) = start + 2 × (3k + 2): passed at the next addition
            cue: { cue: 'pass' as const, target: COUNTING_STARTS[run] + 2 * (3 * k + 2) },
          }
        }),
      },
    }
    return part
  },
  answer(item, correct) {
    const { run, count } = item as CountingItem
    const expected = COUNTING_STARTS[run] + 2 * count
    return correct ? expected : expected + 1
  },
  // The server builds the payload from its content (`snapshotOf`)
  payload: () => ({ kind: 'counting_by', presentation: 'chain' }),
  skillsOf: () => [],
  retryRounds: 0,
  doOverAfterDivulged: 'refused',
  legacyRow: null,
}

/**
 * Times tables (multiply-divide T13): kuku lines 2×2 … 9×9 answered with the
 * product (`p<part>i<item>`), level 6 (a clock). Recorded and not counted
 * (evidence null), so no try bumps a skill; no legacy rows. A wrong answer is
 * still a number of one or two digits, as the server refuses anything else.
 */
export const timesTablesFixtures: KindFixtures = {
  part(items, partNumber) {
    const part: TimesTablesPart = {
      kind: 'times_tables',
      presentation: 'tables',
      partNumber,
      content: {
        level: 6,
        items: Array.from({ length: items }, (_, i) => ({
          itemId: `p${partNumber}i${i}`,
          a: 2 + (i % 8),
          b: 2 + (Math.floor(i / 8) % 8),
        })),
      },
    }
    return part
  },
  answer(item, correct) {
    const answer = timesTablesAnswerOf(item as TimesTablesItem)
    return correct ? answer : answer + 1
  },
  // The server builds the payload from its content (`snapshotOf`)
  payload: () => ({ kind: 'times_tables', presentation: 'tables' }),
  skillsOf: () => [],
  retryRounds: 2,
  doOverAfterDivulged: 'refused',
  legacyRow: null,
}

/**
 * Multiply (multiply-divide PR 3): two-digit-by-one products on 4 rods
 * (`p<part>i<item>`). Two retry rounds, recorded and not counted, no legacy
 * rows. A wrong answer is still a whole number (the product plus one), as
 * the server refuses anything else.
 */
export const multiplyFixtures: KindFixtures = {
  part(items, partNumber) {
    const part: MultiplyPart = {
      kind: 'multiply',
      presentation: 'multiply',
      partNumber,
      content: {
        level: 5,
        rods: 4,
        items: Array.from({ length: items }, (_, i) => ({
          itemId: `p${partNumber}i${i}`,
          a: 12 + (i % 80),
          b: 2 + (i % 8),
        })),
      },
    }
    return part
  },
  answer(item, correct) {
    const { a, b } = item as MultiplyItem
    return correct ? a * b : a * b + 1
  },
  // The server builds the payload from its content (`snapshotOf`)
  payload: () => ({ kind: 'multiply', presentation: 'multiply' }),
  skillsOf: () => [],
  retryRounds: 2,
  doOverAfterDivulged: 'refused',
  legacyRow: null,
}

/**
 * Divide (multiply-divide T13): divisions with a remainder at level 5
 * (`p<part>i<item>`). Recorded and not counted (evidence null), so no try
 * bumps a skill; no legacy rows. A wrong answer is still a well-formed
 * `{ quotient, remainder }`, as the server refuses anything else.
 */
export const divideFixtures: KindFixtures = {
  part(items, partNumber) {
    const part: DividePart = {
      kind: 'divide',
      presentation: 'divide',
      partNumber,
      content: {
        level: 5,
        rods: 4,
        showRemainder: true,
        items: Array.from({ length: items }, (_, i) => ({
          itemId: `p${partNumber}i${i}`,
          dividend: 41 + 3 * (i % 19),
          divisor: 2 + (i % 4),
        })),
      },
    }
    return part
  },
  answer(item, correct) {
    const right = divideAnswerOf(item as DivideItem)
    return correct ? right : { quotient: right.quotient + 1, remainder: right.remainder }
  },
  // The server builds the payload from its content (`snapshotOf`)
  payload: () => ({ kind: 'divide', presentation: 'divide' }),
  skillsOf: () => [],
  retryRounds: 2,
  doOverAfterDivulged: 'refused',
  legacyRow: null,
}
