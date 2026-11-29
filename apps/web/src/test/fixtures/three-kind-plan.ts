/**
 * A plan of three kinds of part, as every real plan orders them (K7):
 * Abacus 10 → Read the abacus 8 → Visualize 5. Its dots number 1–10, 11–18
 * and 19–23. Rows are written as each kind's recorder stamps them.
 */

import type {
  GeneratedProblem,
  ProblemSlot,
  SessionPart,
  SessionPlan,
  SlotResult,
} from '@/db/schema/session-plans'
import { readAbacusItemOf } from '@/lib/curriculum/parts/read-abacus/plan'
import { T0, tenProblemSession } from './session-report'

const S = 1000

function problemOf(partIndex: number, slotIndex: number): GeneratedProblem {
  const a = 10 * (partIndex + 1) + slotIndex
  return {
    terms: [a, 3],
    answer: a + 3,
    skillsRequired: ['basic.directAddition'],
  } as GeneratedProblem
}

function arithmeticPart(
  partIndex: number,
  type: 'abacus' | 'visualization',
  count: number
): SessionPart {
  return {
    kind: 'arithmetic',
    partNumber: (partIndex + 1) as 1 | 2 | 3,
    type,
    format: 'vertical',
    useAbacus: type === 'abacus',
    estimatedMinutes: 3,
    slots: Array.from(
      { length: count },
      (_, slotIndex): ProblemSlot => ({
        slotId: `tk-p${partIndex}s${slotIndex}`,
        index: slotIndex,
        purpose: 'focus',
        constraints: {},
        problem: problemOf(partIndex, slotIndex),
      })
    ),
  } as SessionPart
}

/** The read part's values, one per item `tk-r0` … `tk-r7` */
export const READ_VALUES = [3, 7, 12, 45, 68, 90, 31, 57]

export function threeKindParts(): SessionPart[] {
  const read = {
    kind: 'read_abacus',
    presentation: 'static',
    partNumber: 2,
    type: 'read_abacus',
    estimatedMinutes: 2,
    content: {
      level: 2,
      items: READ_VALUES.map((v, i) => readAbacusItemOf(`tk-r${i}`, v, 2)),
    },
  } as unknown as SessionPart
  return [arithmeticPart(0, 'abacus', 10), read, arithmeticPart(2, 'visualization', 5)]
}

let n = 0
function tryIdOf(): string {
  n++
  return `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`
}

/** An arithmetic try of slot `slotIndex` of part `partIndex`, as its recorder stamps it */
export function arithmeticRowOf(
  parts: SessionPart[],
  partIndex: number,
  slotIndex: number,
  correct: boolean,
  at: number,
  round = 0,
  ms = 4 * S
): SlotResult {
  const part = parts[partIndex]
  const slot = part.slots[slotIndex]
  const problem = slot.problem as GeneratedProblem
  const studentAnswer = correct ? problem.answer : problem.answer + 1
  return {
    slotId: slot.slotId,
    partNumber: part.partNumber,
    slotIndex,
    problem,
    studentAnswer,
    isCorrect: correct,
    responseTimeMs: ms,
    skillsExercised: problem.skillsRequired,
    usedOnScreenAbacus: false,
    timestamp: new Date(T0 + at * S),
    hadHelp: false,
    incorrectAttempts: correct ? 0 : 1,
    isRetry: round > 0,
    epochNumber: round,
    ...(round > 0 ? { originalSlotIndex: slotIndex } : {}),
    tryId: tryIdOf(),
    kind: round > 0 ? 'retry' : 'first',
    round,
    practiceOnly: false,
    partIndex,
    itemId: slot.slotId,
    outcome: 'answered',
    answer: studentAnswer,
    evidence: { skills: problem.skillsRequired, presentation: part.type },
    payload: { kind: 'arithmetic' },
  } as SlotResult
}

/** A read try of item `itemIndex` (part index 1), as the read kind's recorder stamps it */
export function readRowOf(
  itemIndex: number,
  answer: number,
  at: number,
  round = 0,
  ms = 3 * S
): SlotResult {
  const { itemId, ...item } = readAbacusItemOf(`tk-r${itemIndex}`, READ_VALUES[itemIndex], 2)
  const isCorrect = answer === item.value
  return {
    slotId: itemId,
    partNumber: 2,
    slotIndex: itemIndex,
    studentAnswer: answer,
    isCorrect,
    responseTimeMs: ms,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: new Date(T0 + at * S),
    hadHelp: false,
    incorrectAttempts: isCorrect ? 0 : 1,
    isRetry: round > 0,
    epochNumber: round,
    tryId: tryIdOf(),
    kind: round > 0 ? 'retry' : 'first',
    round,
    practiceOnly: false,
    partIndex: 1,
    itemId,
    outcome: 'answered',
    answer,
    evidence: null,
    payload: { kind: 'read_abacus', item, level: 2 },
  } as unknown as SlotResult
}

/** The plan, with `overrides` (its results, cursor and part states) */
export function threeKindPlan(overrides: Partial<SessionPlan> = {}): SessionPlan {
  return {
    ...tenProblemSession().plan,
    id: 'tk-plan',
    parts: threeKindParts(),
    results: [],
    partStates: {},
    ...overrides,
  }
}
