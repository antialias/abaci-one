/**
 * The monthly worksheet-parsing allowance (`maxOfflineParsingPerMonth`).
 *
 * Only parses that did not fail use it up: scanning is often wrong and needs
 * retries, so a parse that errored or was cancelled is free. One that is
 * still pending or running counts, so a burst cannot run past the cap.
 * Re-parsing selected problems (`worksheet-reparse`) does not count.
 */

import type { TaskAllowance, TaskStatus } from '../task-manager'

/** The statuses of a parse that uses up the allowance. */
export const COUNTED_PARSE_STATUSES: readonly TaskStatus[] = ['pending', 'running', 'completed']

/** The first moment of `now`'s month (server time). */
export function monthStartOf(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1)
}

/** A user's allowance of `max` worksheet parses this month. */
export function worksheetParseAllowance(max: number, now = new Date()): TaskAllowance {
  return { max, since: monthStartOf(now), statuses: COUNTED_PARSE_STATUSES }
}
