/**
 * The shared ladder (practice-kinds plan of record A28.8): one rule for every
 * kind that has levels. Pure and shared; a kind's planner feeds it the kid's
 * sessions of one plan key, newest first, and reads the level back.
 *
 * The level moves only between sessions: it is worked out when a session is
 * built, and the session's part and each of its tries record it. A history
 * cut short gives the same answer, because the level comes from the newest
 * session, not from a fold from the start.
 */

/** One rule for every kind: the window of first tries, and the marks that move it */
export const LADDER = { window: 10, up: 9, down: 5 } as const

export interface LadderRule {
  window: number
  up: number
  down: number
}

/**
 * A first try's credit toward the ladder: right (`true`, 1) or wrong
 * (`false`, 0), or a part of a right try, a number from 0 to 1 (Read the
 * abacus's right try that looked again is 0.5, A38).
 */
export type FirstTryCredit = boolean | number

/**
 * One completed session that ran the plan key, newest first. `firstTries` are
 * its counted first tries (A5), in the order they were made, each with its
 * credit.
 */
export interface LevelSession {
  sessionId: string
  completedAt: string
  level: number
  firstTries: FirstTryCredit[]
}

/** A try's credit as a number: a boolean is 1 or 0, a number is held to 0 to 1 */
export function creditOf(t: FirstTryCredit): number {
  if (typeof t === 'boolean') return t ? 1 : 0
  return Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0
}

/** A grown-up's Easier or Harder, stored with the plan part (`settings.level`) */
export interface Nudge {
  level: number
  at: string
}

function clamp(level: number, steps: number): number {
  return Math.min(steps, Math.max(1, Math.round(level)))
}

/**
 * The level the next session runs at. Only the sessions completed after the
 * nudge count (all of them without one); with none, the nudge's level, else
 * `start`. Otherwise the newest session's level, moved up one when the credit
 * of the newest `window` first tries at that level sums to at least `up`,
 * down one when it sums to at most `down`; a window not yet full never moves.
 */
export function nextLevel(
  history: readonly LevelSession[],
  start: number,
  steps: number,
  nudge?: Nudge,
  rule: LadderRule = LADDER
): number {
  const since = nudge
    ? history.filter((s) => Date.parse(s.completedAt) > Date.parse(nudge.at))
    : history
  if (since.length === 0) return clamp(nudge?.level ?? start, steps)
  const level = clamp(since[0].level, steps)
  const window: FirstTryCredit[] = []
  for (const session of since) {
    if (session.level !== since[0].level) continue
    // Newest first across sessions; within a session, its last tries first
    for (let i = session.firstTries.length - 1; i >= 0 && window.length < rule.window; i--) {
      window.push(session.firstTries[i])
    }
    if (window.length >= rule.window) break
  }
  if (window.length < rule.window) return level
  const right = window.reduce<number>((sum, t) => sum + creditOf(t), 0)
  if (right >= rule.up) return Math.min(steps, level + 1)
  if (right <= rule.down) return Math.max(1, level - 1)
  return level
}

/** Whether the newest three sessions all ran at the top level (`looks-mastered`) */
export function heldTop(history: readonly LevelSession[], steps: number): boolean {
  return history.length >= 3 && history.slice(0, 3).every((s) => s.level === steps)
}
