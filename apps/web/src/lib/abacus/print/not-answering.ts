/**
 * "The printer did not answer" — told apart from "the printer answered no".
 *
 * A print-service read can fail two ways. An ANSWER (not paired, bad token, a
 * refusal) is a fact about the printer, and it replaces whatever the studio knew.
 * NO ANSWER (the proxy could not reach the service, the service faulted, the
 * request never left the browser) is a fact about the wire only: whatever was
 * last read from the AMS is still the best description of what is loaded.
 *
 * The studio used to treat both the same, so one read that timed out while the
 * print service was slow wiped a working filament list and mapping. The reads
 * (`useThhFilamentCatalog`, `useFilamentPlan`) now keep the last answer on
 * screen when a read goes unanswered, say so, and ask again on this cadence
 * until the printer answers.
 */
import type { PrintUnavailableReason } from './filament-wire'

/** How often an unanswered read is asked again while the panel is open. The
 *  same rhythm the support recommendation already re-reads on. React Query
 *  pauses it while the tab is hidden. */
export const NOT_ANSWERING_RECHECK_MS = 30_000

/** The reasons that mean "no answer" rather than "the answer is no". */
export type NotAnsweringReason = Extract<PrintUnavailableReason, 'unreachable' | 'error'>

/** Thrown by a read that went unanswered while an earlier answer is in hand, so
 *  React Query keeps that answer as `data` and records this as the `error`. */
export class PrintNotAnswering extends Error {
  readonly reason: NotAnsweringReason

  constructor(reason: NotAnsweringReason) {
    super(`print service did not answer (${reason})`)
    this.name = 'PrintNotAnswering'
    this.reason = reason
  }
}

/** Is this HTTP status "no answer"? Every 5xx: the proxy's 502 (could not reach
 *  the service, or it timed out) and the service's own faults. A 4xx is an
 *  answer. */
export function statusIsNotAnswering(status: number): boolean {
  return status >= 500
}

/** The reason an unanswered read carries: the proxy's 502 is `unreachable`,
 *  everything else is the generic `error`. */
export function notAnsweringReason(status: number): NotAnsweringReason {
  return status === 502 ? 'unreachable' : 'error'
}

/** The reason behind a query's thrown error — `error` for anything that is not
 *  ours (a bug in a queryFn must still surface as a failure, never as a loader). */
export function reasonOfError(error: unknown): NotAnsweringReason {
  return error instanceof PrintNotAnswering ? error.reason : 'error'
}

/**
 * `refetchInterval` for a read of something that CHANGES (the printer list, the
 * AMS roster): ask again while the last read went unanswered, and not otherwise.
 *
 * Two shapes count as unanswered. A thrown read (an earlier answer is still in
 * `data`) leaves the query in `error`. A read with nothing earlier to keep
 * stores the failure as data, flagged `notAnswered`.
 */
export function recheckWhileNotAnswering(query: {
  state: { status: string; data: unknown }
}): number | false {
  if (query.state.status === 'error') return NOT_ANSWERING_RECHECK_MS
  const data = query.state.data as { ok?: boolean; notAnswered?: boolean } | undefined
  return data?.ok === false && data.notAnswered === true ? NOT_ANSWERING_RECHECK_MS : false
}

/**
 * `refetchInterval` for a read whose stored answer is FINAL (the filament plan:
 * its key names every input, so an answer under it can never go out of date).
 *
 * Only a question with no answer at all is asked again. A refetch that fails
 * over an answer already stored — a "Try again" pressed while the service is
 * down reaches every print query — leaves the query in `error` WITH data, and
 * that is not unanswered: the answer is right there, and still right.
 */
export function recheckWhileUnanswered(query: {
  state: { status: string; data: unknown }
}): number | false {
  return query.state.status === 'error' && query.state.data === undefined
    ? NOT_ANSWERING_RECHECK_MS
    : false
}
