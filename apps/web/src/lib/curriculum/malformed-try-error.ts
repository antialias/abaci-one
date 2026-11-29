/**
 * The recorder's refusal of a malformed `record_try` body (practice-kinds
 * K2), on its own so a kind's server may throw it (an answer of the wrong
 * type, K7) without importing the registry through `record-try-errors.ts`.
 */

/** A `record_try` body that is not a `TrySubmission`: a client bug; the route answers 400. */
export class MalformedTrySubmissionError extends Error {
  readonly code = 'MALFORMED_TRY'
  constructor(reason: string) {
    super(`Malformed try submission: ${reason}`)
    this.name = 'MalformedTrySubmissionError'
  }
}
