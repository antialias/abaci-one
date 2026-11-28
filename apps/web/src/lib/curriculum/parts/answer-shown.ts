/**
 * The do-over affordance's reading of a kind (A23.1 G6), through the registry:
 * its own module, since the normalizer it reads imports the registry.
 */

import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { findPartKind } from './registry'

/**
 * Whether the kid has been shown the answer of item `itemId` in part
 * `partIndex`, by the part's kind's reading of the session's tries
 * (`PartKind.answerShown`, as `recordTry` reads them for a do-over): the
 * dots stop offering a do-over the server would refuse (A23.1 G6). False for
 * a part of a kind this image does not know.
 */
export function answerShownIn(
  parts: readonly SessionPart[],
  results: readonly SlotResult[],
  partIndex: number,
  itemId: string
): boolean {
  const part = parts[partIndex]
  const kind = part ? findPartKind(part) : undefined
  if (!kind) return false
  return kind.answerShown(normalizeTries('', parts, results), itemId)
}
