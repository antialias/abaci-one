/**
 * The person's cancel of one print job, from the click to the job reading over.
 * Pure: a reducer over what the person did, what the job reads now and what the
 * service answered. The hook (`useJobCancel`) runs the timer and the requests.
 *
 * What a cancel does depends on where the job is (`control.cancel`):
 *
 * - `deferred`: nothing can start the print in the next seconds, so the cancel
 *   is held `undoS` seconds behind an Undo, then sent.
 * - `immediate`: the start is close. Sent at once; a held cancel could lose
 *   the race with the start.
 * - `wait`: the start command is out and its answer pending, and the service
 *   refuses a cancel (409 `start_sent`) until the job moves. The intent is kept:
 *   when the job reads `printing` the print is stopped (`stopPrint: true`); if
 *   it ended meanwhile there is nothing left to do. The person can withdraw it.
 * - `stop`: it is printing; ending it is stopping the print.
 *
 * And what the service can answer back:
 *
 * - 409 `start_sent`: as `wait` above.
 * - 409 `job_printing`: it started before the cancel landed. The person asked
 *   to cancel, so the cancel goes again as a stop.
 * - 502 `stop_unconfirmed` / `stop_not_sent`: the stop did not reach the
 *   printer. Said plainly: stop it at the printer.
 */
import type { CancelMode } from './job-stages'
import type { SubmitFailure } from './print-submit-failure'

/** The slice of a job the cancel decides on. */
export type CancelJobView = {
  /** `control.cancel`, or what the phase implies for an older service. */
  mode: CancelMode | null
  /** The job reads `printing`. */
  printing: boolean
  /** The job is over (completed, failed or cancelled). */
  over: boolean
  /** How long a deferred cancel is held. */
  undoS: number
}

export type CancelIntent =
  | { kind: 'idle' }
  /** Held behind an Undo until `deadlineMs` (browser clock). */
  | { kind: 'holding'; deadlineMs: number }
  /** A request is going out. Each send is its own object, so an answer is
   *  matched to the send it answers by identity. */
  | { kind: 'sending'; stopPrint: boolean }
  /** The start is out; waiting for the job to read printing, then stop it. */
  | { kind: 'awaiting-start' }
  /** The service took the cancel; waiting for the job to read over. */
  | { kind: 'sent'; stopPrint: boolean }
  /** The stop did not reach the printer. */
  | { kind: 'stop-unreached'; message: string | null }
  /** Any other refusal, in the service's own words. */
  | { kind: 'refused'; failure: SubmitFailure }

export type CancelEvent =
  /** The person pressed Cancel (or confirmed Stop print). */
  | { type: 'cancel'; job: CancelJobView; nowMs: number }
  /** Undo a held cancel, or withdraw one waiting on the start. */
  | { type: 'undo' }
  /** The hold ran out. */
  | { type: 'deadline'; job: CancelJobView; nowMs: number }
  /** A fresh read of the job arrived. */
  | { type: 'job'; job: CancelJobView }
  /** The request made in the `sending` state `request` was answered. */
  | { type: 'answered'; request: CancelIntent; outcome: CancelOutcome }
  /** Put a shown refusal away. */
  | { type: 'dismiss' }

export type CancelOutcome =
  | { ok: true }
  | { ok: false; status: number; code: string; message: string | null; failure: SubmitFailure }

export const IDLE: CancelIntent = { kind: 'idle' }

function send(stopPrint: boolean): CancelIntent {
  return { kind: 'sending', stopPrint }
}

/** Act on a cancel now, by what the job reads. */
function actNow(job: CancelJobView): CancelIntent {
  if (job.over) return IDLE
  if (job.printing || job.mode === 'stop') return send(true)
  if (job.mode === 'wait') return { kind: 'awaiting-start' }
  return send(false)
}

/** The cancel is the person's; is there one in hand (held, waiting or going)? */
export function cancelInHand(intent: CancelIntent): boolean {
  return (
    intent.kind === 'holding' ||
    intent.kind === 'sending' ||
    intent.kind === 'awaiting-start' ||
    intent.kind === 'sent'
  )
}

export function cancelReducer(state: CancelIntent, event: CancelEvent): CancelIntent {
  switch (event.type) {
    case 'cancel': {
      if (cancelInHand(state)) return state
      const { job } = event
      if (job.over || job.mode === null) return IDLE
      if (job.mode === 'deferred' && !job.printing) {
        return { kind: 'holding', deadlineMs: event.nowMs + job.undoS * 1000 }
      }
      return actNow(job)
    }

    case 'undo':
      return state.kind === 'holding' || state.kind === 'awaiting-start' ? IDLE : state

    case 'deadline':
      return state.kind === 'holding' && event.nowMs >= state.deadlineMs ? actNow(event.job) : state

    case 'job': {
      const { job } = event
      switch (state.kind) {
        case 'holding':
          if (job.over) return IDLE
          // The job moved somewhere a held cancel could lose the race with the
          // start: send it now rather than at the end of the hold.
          return job.mode === 'deferred' && !job.printing ? state : actNow(job)
        case 'awaiting-start':
          if (job.over) return IDLE
          if (job.mode === 'wait') return state
          return actNow(job)
        case 'sent':
          return job.over ? IDLE : state
        case 'refused':
        case 'stop-unreached':
          // A job that ended has nothing left to cancel or to warn about.
          return job.over ? IDLE : state
        default:
          return state
      }
    }

    case 'answered': {
      if (state.kind !== 'sending' || state !== event.request) return state
      const { outcome } = event
      if (outcome.ok) return { kind: 'sent', stopPrint: state.stopPrint }
      if (outcome.code === 'start_sent') return { kind: 'awaiting-start' }
      if (outcome.code === 'job_printing' && !state.stopPrint) return send(true)
      if (outcome.code === 'stop_unconfirmed' || outcome.code === 'stop_not_sent') {
        return { kind: 'stop-unreached', message: outcome.message }
      }
      return { kind: 'refused', failure: outcome.failure }
    }

    case 'dismiss':
      return state.kind === 'refused' || state.kind === 'stop-unreached' ? IDLE : state

    default:
      return state
  }
}

/** The sentence the row shows for a cancel in hand, or null when there is none. */
export function cancelStatusLine(intent: CancelIntent, nowMs: number): string | null {
  switch (intent.kind) {
    case 'holding': {
      const left = Math.max(0, Math.ceil((intent.deadlineMs - nowMs) / 1000))
      return `Cancelling in ${left} s.`
    }
    case 'sending':
      return intent.stopPrint ? 'Stopping the print…' : 'Cancelling…'
    case 'awaiting-start':
      return 'Cancelling: waiting for the printer to answer the start.'
    case 'sent':
      return intent.stopPrint ? 'Stopping the print…' : 'Cancelling…'
    case 'stop-unreached':
      return 'The stop did not reach the printer. Stop the print at the printer.'
    default:
      return null
  }
}
