/**
 * Every string the glitch notes show, verbatim from the copy lock
 * (practice-kinds plan of record §8 A23.9). `glitchCopy.test.ts` holds each to
 * the lock; change the lock first, then here. Kind-blind.
 */

/** The link that opens the Why panel, after every note but the hold line */
export const WHY_LINK = 'Why?'

/** The lines under the problem (`under`) or at the top of the session area (`top`) */
export const NOTE_COPY = {
  /** G1, image 1: shown right, stored wrong */
  N1: "Our mistake: that one isn't right after all.",
  /** G2, image 2: shown wrong, stored right */
  N2: 'You were right! Our screen slipped up.',
  /** G5, image 5: the top line */
  N3: 'Caught up: this screen was a step behind.',
  /** G6: a do-over the server refused */
  N4: "That one can't be redone: its answer was already shown.",
  /** G7: a save the server refused */
  N5: "That one couldn't be saved.",
} as const

export type NoteCopyId = keyof typeof NOTE_COPY

/**
 * N1L, N2L: a correction that lands after the screen has moved on names the
 * problem it corrects (owner, 2026-11-28); `n` is the problem's number in the
 * dots. On time, N1 and N2 stand as they are.
 */
export const LATE_NOTE_COPY = {
  N1L: (n: number) => `Our mistake: problem ${n} isn't right after all.`,
  N2L: (n: number) => `You were right on problem ${n}! Our screen slipped up.`,
} as const

/** A note's line: the late form when it names a problem, else the lock's own. */
export function noteText(copy: NoteCopyId, itemNumber?: number | null): string {
  if (itemNumber != null && copy === 'N1') return LATE_NOTE_COPY.N1L(itemNumber)
  if (itemNumber != null && copy === 'N2') return LATE_NOTE_COPY.N2L(itemNumber)
  return NOTE_COPY[copy]
}

/** G4: the hold line under the feedback; no Why */
export const HOLD_LINE = 'Saving that one before the next step…'

/** P1: the save pill in the student row */
export function pillText(count: number): string {
  return count === 1 ? '1 answer not saved yet' : `${count} answers not saved yet`
}
export const PILL_SEND_NOW = 'Send now'
export const PILL_SENDING = 'Sending…'

/** W0: the Why panel's title */
export const WHY_TITLE = 'What happened'

/** W1–W5: the Why panel's body, by the note it explains */
export const WHY_BODY: Record<NoteCopyId, string> = {
  N1: "The screen's quick check marked this answer right before the server checked it. The server's check is the one that counts.",
  N2: "The screen's quick check marked this answer wrong before the server checked it. The server's check is the one that counts.",
  N3: "This screen was showing a step the session had already moved past, so that answer couldn't be taken. It has caught up to where the session is now.",
  N4: "A redo of a problem whose answer was already shown doesn't count, so the server didn't take it. The screen shouldn't have offered it.",
  N5: "The server didn't accept how this answer was sent, so it isn't recorded.",
}

/** W6: the reference row (`Ref ` + the reference, monospace) and its button */
export const REF_PREFIX = 'Ref '
export const COPY_BUTTON = 'Copy'
export const COPIED_BUTTON = 'Copied'
/** How long the button reads `Copied` after a tap */
export const COPIED_MS = 2000

/** W7: the Why panel's footer, three states */
export type GlitchSaveState = 'saving' | 'saved' | 'failed'
export const WHY_FOOTER: Record<GlitchSaveState, string> = {
  saving: "Saving with this session's report…",
  saved: "Saved with this session's report.",
  failed: "Couldn't be saved. Copy the reference.",
}

/** E1: ending early with answers pending */
export function endEarlyText(count: number): string {
  return count === 1 ? "1 answer isn't saved yet." : `${count} answers aren't saved yet.`
}
export const END_EARLY_WAIT = 'Wait'
export const END_EARLY_END_ANYWAY = 'End anyway'

/** R1: the summary page's line for the grown-up */
export function summaryLine(count: number, refs: readonly string[]): string {
  const noun = count === 1 ? 'glitch' : 'glitches'
  return `Our side had ${count} ${noun} this session: ${refs.join(', ')}`
}

/** M1: the 403, unchanged */
export const NOT_AUTHORIZED_TITLE = 'Not authorized'
export const NOT_AUTHORIZED_BODY =
  'Only parents or teachers with the student present in their classroom can record answers.'
