// printer-status — the words on the print rail's two one-line slots.
//
// The rail says what the printer is doing in ONE line that is always there (the
// head's status line), and whether you can print in another (the dock's
// readiness line). Both are picked here, as plain data, so the choice of words
// has a test and the two lines can never disagree about the same state.
//
// Every line is short enough for a narrow rail; the full sentence, where there
// is one, rides along as `title` (the slot cuts with an ellipsis, never wraps).

import type { PrintUnavailableReason } from '@/lib/abacus/print/filament-wire'
import type { StatusTone } from '@/components/studio/StatusLine'
import { rosterReadLabel } from './printer-not-answering'

/** The print section's own sentence for each reason the service has no answer. */
export const UNAVAILABLE_COPY: Record<PrintUnavailableReason, string> = {
  'not-configured': 'No print service paired — download the 3MF instead.',
  unreachable: 'Print service unreachable right now.',
  unauthorized: 'The print service rejected our credentials — re-pair to reconnect.',
  'no-printer': 'The print service has no printers.',
  refused:
    'The print service read this design and refused to plan it — its answer is below. This isn’t a hiccup: the same design gets the same answer, so change the design or the loaded filament and it will be asked again.',
  error:
    'The print service hit an unexpected error reading your filaments — retry, or check the connection in Settings.',
}

/** The same reasons, cut to one line. */
const UNAVAILABLE_LINE: Record<PrintUnavailableReason, string> = {
  'not-configured': 'No print service paired',
  unreachable: 'Print service unreachable right now',
  unauthorized: 'Print service rejected our credentials',
  'no-printer': 'The print service has no printers',
  refused: 'Print service refused to plan this design',
  error: 'Print service hit an unexpected error',
}

export interface StatusWords {
  tone: StatusTone
  text: string
  /** the full sentence behind `text`, when `text` is a cut of one */
  title?: string
}

export interface PrinterStatus extends StatusWords {
  /** offer "Try again": asking again can change the answer */
  retry: boolean
}

export interface PrinterStatusInput {
  /** the reason the service has no answer at all (nothing held on screen) */
  unavailable: PrintUnavailableReason | null
  /** the first filament read is in flight */
  rosterLoading: boolean
  /** the filament mapping for the design as it stands is being asked for */
  planPending: boolean
  /** the printer's last answer is held on screen because it stopped answering */
  notAnswering: boolean
  /** …and what is held includes the filament list itself, not just the mapping */
  rosterNotAnswering: boolean
  /** when the filament list on screen was read (epoch ms) */
  rosterReadAt: number | null
  /** the printer answered, and has no filament the studio can print with */
  rosterEmpty: boolean
  /** …because the one loaded spool's material is unidentified */
  externalUnprintable: boolean
  now?: number
}

/** One line for a reason the service has no answer — the head's line and the
 *  print section's line say it the same way. */
export function unavailableStatus(unavailable: PrintUnavailableReason): PrinterStatus {
  return {
    tone:
      unavailable === 'not-configured' ? 'quiet' : unavailable === 'refused' ? 'danger' : 'warn',
    text: UNAVAILABLE_LINE[unavailable],
    title: UNAVAILABLE_COPY[unavailable],
    // a refusal is an answer: the same design gets it again. Missing
    // credentials and a missing printer are fixed elsewhere, not by asking.
    retry: unavailable === 'unreachable' || unavailable === 'error',
  }
}

/** The head's status line: what the printer is doing right now. */
export function printerStatus(input: PrinterStatusInput): PrinterStatus {
  const { unavailable, rosterReadAt, now } = input
  if (unavailable !== null) return unavailableStatus(unavailable)
  if (input.notAnswering) {
    // One wording for both ways of standing on an earlier answer: the filament
    // list itself is held, or the list is current and only the mapping is. What
    // differs is in the full sentence.
    const at = rosterReadAt !== null ? rosterReadLabel(rosterReadAt, now) : null
    return {
      tone: 'warn',
      text: at
        ? `Printer isn’t answering · showing filaments from ${at}`
        : 'Printer isn’t answering',
      title:
        input.rosterNotAnswering && at
          ? `Your printer isn’t answering right now. Still showing the filaments last read from your AMS (${at}). Changes you make now get checked when it answers.`
          : 'Your printer isn’t answering right now. Still showing the filament mapping it last gave. Changes you make now get checked when it answers.',
      retry: true,
    }
  }
  if (input.rosterLoading || input.planPending) {
    return { tone: 'busy', text: 'Asking your printer…', retry: false }
  }
  if (input.rosterEmpty || input.externalUnprintable) {
    return {
      tone: 'warn',
      text: input.externalUnprintable
        ? 'Loaded filament not recognized'
        : 'No loaded filament to print with',
      retry: true,
    }
  }
  return {
    tone: 'ok',
    text:
      rosterReadAt !== null
        ? `Printer answering · filaments read ${rosterReadLabel(rosterReadAt, now)}`
        : 'Printer answering',
    retry: false,
  }
}

/** How many things, in words: "1 thing", "2 things". */
function things(n: number): string {
  return `${n} ${n === 1 ? 'thing' : 'things'}`
}

export interface PrintReadinessInput {
  /** the print section has no printable roster to offer a print from */
  unavailable: PrintUnavailableReason | null
  rosterLoading: boolean
  /** the printer answered with nothing the studio can print with */
  rosterUnprintable: 'none' | 'empty' | 'unrecognized'
  /** a submit is in flight */
  submitting: boolean
  /** the last submit failed, and the print it was for has not been changed since */
  submitFailed: boolean
  /** the last submit went through, and the print it was for has not been changed since */
  submitted: boolean
  /** reasons listed in the "Before you can print" layer that hold the print */
  blocking: number
  /** things listed there that only advise */
  advisory: number
  /** there are steps to do at the printer before pressing Print (the feed swap
   *  before a two-stage Stage A). They hold nothing, so the line has to say them:
   *  a step nobody is told about is a step nobody does. */
  prep: boolean
  /** the mapping for the design as it stands is still being asked for */
  planPending: boolean
  /** the print button is held for any reason at all */
  blocked: boolean
  /** the design itself cannot print on this printer profile */
  exportBlocked: boolean
}

/** The dock's readiness line. Whether there is more behind it (the "Show"
 *  layer) is the caller's to know: it holds the layer's items. */
export type PrintReadiness = StatusWords

/** The dock's readiness line: can you print, and if not, how much stands in the way. */
export function printReadiness(input: PrintReadinessInput): PrintReadiness {
  if (input.unavailable !== null) {
    const waiting = input.unavailable === 'unreachable' || input.unavailable === 'error'
    return waiting
      ? { tone: 'wait', text: 'Waiting for your printer' }
      : {
          tone: input.unavailable === 'refused' ? 'danger' : 'warn',
          text: UNAVAILABLE_LINE[input.unavailable],
          title: UNAVAILABLE_COPY[input.unavailable],
        }
  }
  if (input.rosterLoading) return { tone: 'wait', text: 'Waiting for your printer' }
  if (input.rosterUnprintable !== 'none') {
    return {
      tone: 'warn',
      text:
        input.rosterUnprintable === 'unrecognized'
          ? 'Loaded filament not recognized'
          : 'No loaded filament to print with',
    }
  }
  if (input.submitting) return { tone: 'busy', text: 'Rendering & submitting…' }
  // A failed submit is the freshest news there is, and the caller drops it the
  // moment the print it was for changes — so it may outrank what holds the
  // print now without ever naming a stale reason.
  if (input.submitFailed) return { tone: 'danger', text: 'That print didn’t go through' }
  // the design itself not printing outranks the list: nothing on the list can
  // be settled until it does (the list is still one "Show" away)
  if (input.exportBlocked) return { tone: 'danger', text: 'Fix the printability errors first' }
  if (input.blocking > 0) {
    return { tone: 'warn', text: `${things(input.blocking)} before you can print` }
  }
  if (input.planPending || input.blocked) return { tone: 'wait', text: 'Waiting for your printer' }
  if (input.submitted) return { tone: 'ok', text: 'Job submitted' }
  if (input.prep) return { tone: 'warn', text: 'Swap the feed at the printer first' }
  return {
    tone: 'ok',
    text:
      input.advisory > 0 ? `Ready to print · ${things(input.advisory)} to know` : 'Ready to print',
  }
}
