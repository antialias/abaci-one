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
 * One completed session that ran the plan key, newest first. `firstTries` are
 * its counted first tries (A5), right or wrong, in the order they were made.
 */
export interface LevelSession {
  sessionId: string
  completedAt: string
  level: number
  firstTries: boolean[]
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
 * `start`. Otherwise the newest session's level, moved up one when at least
 * `up` of the newest `window` first tries at that level were right, down one
 * when at most `down` were; a window not yet full never moves.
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
  const window: boolean[] = []
  for (const session of since) {
    if (session.level !== since[0].level) continue
    // Newest first across sessions; within a session, its last tries first
    for (let i = session.firstTries.length - 1; i >= 0 && window.length < rule.window; i--) {
      window.push(session.firstTries[i])
    }
    if (window.length >= rule.window) break
  }
  if (window.length < rule.window) return level
  const right = window.filter(Boolean).length
  if (right >= rule.up) return Math.min(steps, level + 1)
  if (right <= rule.down) return Math.max(1, level - 1)
  return level
}

/** Whether the newest three sessions all ran at the top level (`looks-mastered`) */
export function heldTop(history: readonly LevelSession[], steps: number): boolean {
  return history.length >= 3 && history.slice(0, 3).every((s) => s.level === steps)
}
