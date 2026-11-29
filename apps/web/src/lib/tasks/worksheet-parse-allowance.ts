/**
 * The monthly worksheet-parsing allowance (`maxOfflineParsingPerMonth`).
 *
 * It is the student's: every parse of that student's sheets counts,
 * whichever adult scans. Its size is the better of the best plan among the
 * student's parents (`getEffectiveTierForStudent`) and the scanner's own plan
 * (`getTierForUser`, which also sees a household owner's plan), so nobody
 * gets fewer scans than their own plan gives them. A scanner who is not the student's
 * parent (a teacher of a present student) is also held to their own plan's
 * number across every student they scan for, so a class of family-plan
 * students does not lend the teacher thirty scans each.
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

/**
 * This month's parsing allowance: `studentMax` per student, and, for a
 * scanner who is not the student's parent, `scannerMax` per scanner too.
 */
export function worksheetParseAllowance(
  { studentMax, scannerMax }: { studentMax: number; scannerMax?: number },
  now = new Date()
): TaskAllowance {
  return {
    since: monthStartOf(now),
    statuses: COUNTED_PARSE_STATUSES,
    caps: [
      { scope: 'player', max: studentMax },
      ...(scannerMax === undefined ? [] : [{ scope: 'user' as const, max: scannerMax }]),
    ],
  }
}
