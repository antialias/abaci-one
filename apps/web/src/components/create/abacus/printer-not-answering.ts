// The "printer isn't answering" note's one computed piece: WHEN the filament
// list on screen was read from the AMS.
//
// A time of day rather than "12 min ago": an age needs a ticking clock to stay
// true, and the note's whole point is that nothing is updating. The date joins
// it only when the read was not today.

/** "7:52 PM" for a read earlier today, "Dec 19, 7:52 PM" for an older one. */
export function rosterReadLabel(readAt: number, now: number = Date.now()): string {
  const read = new Date(readAt)
  const today = new Date(now)
  const sameDay =
    read.getFullYear() === today.getFullYear() &&
    read.getMonth() === today.getMonth() &&
    read.getDate() === today.getDate()
  return sameDay
    ? read.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : read.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
}
