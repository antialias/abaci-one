/**
 * Whether a try was already on screen before this page load (A51): such a
 * try's record of its digits started again with the page, so it would read
 * as clean when it was not. It sends no record.
 *
 * One small `sessionStorage` marker per item on screen (the session, the
 * part, the slot, the round, a do-over or not), holding this page load's id:
 * set at the try's first key or erasure, cleared when the try is sent. An
 * attempt that finds its item's marker from another page load was
 * interrupted. `sessionStorage` lives with the tab (as the outbox's mirror,
 * `abaci.outbox.<planId>`): a reload, or a tab the browser drops and restores,
 * keeps it; a new tab starts without.
 *
 * Storage that throws or is missing never breaks the pad: every call then
 * answers as if there were no marker (the record is sent, as before A51's
 * fix). No timers.
 */

/** This page load's id: a marker holding another was set before the load */
const PAGE_LOAD = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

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

/** Whether this item's try was touched in an earlier page load and not sent */
export function entryMarkedBefore(key: string): boolean {
  try {
    const value = storage()?.getItem(key)
    return typeof value === 'string' && value !== PAGE_LOAD
  } catch {
    return false
  }
}

/** The try was touched (a key, an erasure) in this page load */
export function markEntry(key: string): void {
  try {
    storage()?.setItem(key, PAGE_LOAD)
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
