/**
 * The report's reading of a "Make it the focus" session (practice-kinds A57):
 * given a stored session, whether it leaned on the grown-up's move (per part,
 * with the planner's reasons), and of the answered first tries in the parts
 * that leaned, how many needed the move and how many of those came out right
 * (the report's own "right": `readSession`'s, stored correct, no help, no
 * digit refused).
 *
 * The plan's record (`composition.focusRequest`) is what the plan was made
 * with; the answers are what the kid did. A part's tries are matched to the
 * record by presentation: each running plan part has its own (one plan part
 * per `kind:presentation`, A28.2a), and Linear's half-and-half is one plan
 * part with one presentation.
 *
 * Numbers only; the words come with the report page. Pure: no database, no
 * clock.
 */

import type { FocusNoLeanReason, FocusRequestTrace } from '../plan/trace'
import { traceOf } from '../plan/trace'
import { isUnreadable, readSession, type StoredSession } from './answers'

/** A stored session with its summary, where the plan's record lives */
export type StoredSessionWithSummary = StoredSession & { summary?: unknown }

export interface LeanPart {
  /** The plan part's key (`kind:presentation`) */
  part: string
  /** Its presentation */
  type: string
  leaned: boolean
  /** Why not, as the planner said, when it did not */
  reason?: FocusNoLeanReason
}

/** What the kid did in the parts that leaned: answered first tries */
export interface LeanTries {
  /** Answered first tries in the parts that leaned */
  answered: number
  /** Of those, the ones that needed the move */
  neededMove: number
  /** Of those, the ones that came out right */
  neededMoveRight: number
}

export interface SessionLean {
  /** The request's id and move, as the plan recorded them */
  id: string
  skillId: string
  /** Whether any part leaned */
  leaned: boolean
  parts: LeanPart[]
  /**
   * The tries, when the session is finished and readable; null when it is
   * not finished (not `completed`) or cannot be read
   */
  tries: LeanTries | null
}

/** The plan's record of a request, when it has a well-formed one */
function recordOf(summary: unknown): FocusRequestTrace | null {
  const trace = traceOf(summary as Parameters<typeof traceOf>[0])
  const record = trace?.focusRequest
  if (!record || typeof record.id !== 'string' || typeof record.skillId !== 'string') return null
  return Array.isArray(record.parts) ? record : null
}

/**
 * The session's lean; null when its plan was made with no request (or before
 * A57)
 */
export function readLean(session: StoredSessionWithSummary): SessionLean | null {
  const record = recordOf(session.summary)
  if (!record) return null
  const parts: LeanPart[] = record.parts.map((p) => ({
    part: p.part,
    type: p.type,
    leaned: p.leaned === true,
    ...(p.leaned === true || p.reason === undefined ? {} : { reason: p.reason }),
  }))
  const leaningTypes = new Set(parts.filter((p) => p.leaned).map((p) => p.type))

  const read = readSession(session)
  let tries: LeanTries | null = null
  if (read && !isUnreadable(read)) {
    tries = { answered: 0, neededMove: 0, neededMoveRight: 0 }
    for (const answer of read.answers) {
      if (!leaningTypes.has(answer.presentation)) continue
      tries.answered++
      if (!answer.skills.includes(record.skillId)) continue
      tries.neededMove++
      if (answer.right) tries.neededMoveRight++
    }
  }

  return {
    id: record.id,
    skillId: record.skillId,
    leaned: leaningTypes.size > 0,
    parts,
    tries,
  }
}
