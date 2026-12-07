/**
 * Whether a try's record of its digits started again before it was sent
 * (A51): a page load, or anything that builds the attempt afresh for the same
 * item in the same page (leaving the practice page by an in-app link and
 * coming back, a do-over cancelled back to the item). Such a record would
 * read as clean when it was not, so the try sends none.
 *
 * One small `sessionStorage` marker per item on screen (the session, the
 * part, the slot, the round, a do-over or not), holding the id of the try
 * that touched it (`tryId`, made with the record, in `createAttemptInput`):
 * set at the try's first key or erasure, cleared when the try is sent. A try
 * that finds its item's marker holding another try's id was interrupted.
 * `sessionStorage` lives with the tab (as the outbox's mirror,
 * `abaci.outbox.<planId>`): a reload, or a tab the browser drops and
 * restores, keeps it; a new tab starts without.
 *
 * Storage that throws or is missing never breaks the pad: every call then
 * answers as if there were no marker (the record is sent, as before A51's
 * fix). No timers.
 */

const PREFIX = 'abaci.entry.'

/** The item on screen, as the marker names it */
export interface EntryMarkerItem {
  planId: string
  partIndex: number
  slotId: string
  round: number
  doOver: boolean
}

export function entryMarkerKey(item: EntryMarkerItem): string {
  return `${PREFIX}${item.planId}:${item.partIndex}:${item.slotId}:${item.round}:${item.doOver ? 'do-over' : 'try'}`
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null
  }
}

/** Whether another try of this item (`tryId` is this one's) was touched and not sent */
export function entryMarkedBefore(key: string, tryId: string): boolean {
  try {
    const value = storage()?.getItem(key)
    return typeof value === 'string' && value !== tryId
  } catch {
    return false
  }
}

/** The try `tryId` was touched (a key, an erasure) */
export function markEntry(key: string, tryId: string): void {
  try {
    storage()?.setItem(key, tryId)
  } catch {
    // no storage: behave as before
  }
}

/** The try was sent */
export function clearEntryMarker(key: string): void {
  try {
    storage()?.removeItem(key)
  } catch {
    // no storage: behave as before
  }
}
