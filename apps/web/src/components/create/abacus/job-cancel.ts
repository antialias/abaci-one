/**
 * The person's cancel of one print job, from the click to the job reading over.
 * Pure: a reducer over what the person did, what the job reads now and what the
 * service answered. The hook (`useJobCancel`) runs the timers and the requests.
 *
 * The rule behind it: a stop (`stopPrint: true`) halts a physical print. It is
 * sent only when the person's click was about a job already marching to its
 * start on its own, and only soon after that click ({@link STOP_WINDOW_MS}). A
 * newer deliberate action by a person (pressing Start, here or at the printer)
 * always beats an older cancel that has not gone out.
 *
 * What a click on Cancel does depends on where the job is (`control.cancel`):
 *
 * - `deferred`: nothing can start the print in the next seconds, so the cancel
 *   is held `undoS` seconds behind an Undo, then sent. The hold remembers
 *   whether the job was waiting for a person (paused, or ready to start) or
 *   running on its own (the bed check):
 *   - waiting for a person: if the job stops waiting before the cancel goes
 *     out, someone started it; the hold is dropped, never sent, and the row
 *     says so. If the cancel did go out and the service answers that the start
 *     came first (409 `start_sent` / `job_printing`), the same: no stop.
 *   - running on its own: if it comes close to its start (`immediate`) the
 *     cancel goes at once; any other move inside the hold (`wait`, `stop`,
 *     printing) cannot honestly happen in a few seconds, so it is dropped with
 *     the same notice rather than turned into a stop.
 * - `immediate`: the start is close. Sent at once; a held cancel could lose the
 *   race with the start.
 * - `wait`: the start command is out and its answer pending, and the service
 *   refuses a cancel until the job moves. The intent is kept: if the job reads
 *   `printing` within {@link STOP_WINDOW_MS} of the click the print is stopped;
 *   past that it lapses into a notice and nothing is sent. If it ended
 *   meanwhile there is nothing to do. The person can withdraw it.
 * - `stop`: it is printing; ending it is stopping the print (Stop print).
 *
 * And what the service can answer a cancel sent for a job running on its own:
 *
 * - 409 `start_sent`: as `wait` above.
 * - 409 `job_printing`: it started before the cancel landed; the person asked
 *   to cancel, so the cancel goes again as a stop (inside the window).
 * - 502 `stop_not_sent`: the stop did not reach the printer.
 *   502 `stop_unconfirmed`: it was sent and the printer has not confirmed it.
 *
 * Every answer is judged against what the job reads at the moment it arrives,
 * as a fresh read would be: nothing waits on a later read to move it on.
 */
import type { CancelMode } from './job-stages'
import type { SubmitFailure } from './print-submit-failure'

/** How long after the click a cancel may still become a stop. Past it, a print
 *  that started is left to the person (a tab hidden for an hour must not stop a
 *  print on its return). */
export const STOP_WINDOW_MS = 120_000

/** A held cancel is sent at its deadline or not at all: looked at later than
 *  this past the deadline (the row was away, the tab asleep), it is dropped
 *  unsent and the person is told to press Cancel again. */
export const HOLD_GRACE_MS = 3_000

/** The slice of a job the cancel decides on. */
export type CancelJobView = {
  /** `control.cancel`, or what the phase implies for an older service. */
  mode: CancelMode | null
  /** The job reads `printing`. */
  printing: boolean
  /** The job is over (completed, failed or cancelled). */
  over: boolean
  /** The job is waiting for a person to start it (paused, or ready). */
  waiting: boolean
  /** How long a deferred cancel is held. */
  undoS: number
}

/** Why a cancel in hand was dropped without being made. */
export type OvertakenReason =
  /** Someone started the job before the cancel went out. */
  | 'started-first'
  /** The print started too long after the click to stop it on that click. */
  | 'lapsed'
  /** The printer did not answer the start in time; the job is not printing. */
  | 'start-unanswered'
  /** The hold was not sent at its deadline (the row was away). */
  | 'hold-missed'

export type CancelIntent =
  | { kind: 'idle' }
  /** Held behind an Undo until `deadlineMs` (browser clock). */
  | { kind: 'holding'; deadlineMs: number; pressedAtMs: number; fromWaiting: boolean }
  /** A request is going out. Each send is its own object, so an answer is
   *  matched to the send it answers by identity. `mayEscalate`: a refusal
   *  saying the start came first may turn this into a stop. */
  | { kind: 'sending'; stopPrint: boolean; pressedAtMs: number; mayEscalate: boolean }
  /** The start is out; waiting for the job to read printing, then stop it. */
  | { kind: 'awaiting-start'; pressedAtMs: number }
  /** The service took the cancel; waiting for the job to read over. */
  | { kind: 'sent'; stopPrint: boolean }
  /** The stop did not reach the printer, or the printer has not confirmed it. */
  | { kind: 'stop-unreached'; code: 'stop_not_sent' | 'stop_unconfirmed'; message: string | null }
  /** Any other refusal, in the service's own words. */
  | { kind: 'refused'; failure: SubmitFailure }
  /** The cancel was dropped, unsent, because the job was started first. */
  | { kind: 'overtaken'; reason: OvertakenReason }

export type CancelEvent =
  /** The person pressed Cancel (or confirmed Stop print). */
  | { type: 'cancel'; job: CancelJobView; nowMs: number }
  /** Undo a held cancel, or withdraw one waiting on the start. */
  | { type: 'undo' }
  /** Time passed: the hold or the stop window may have run out. */
  | { type: 'deadline'; job: CancelJobView; nowMs: number }
  /** A fresh read of the job arrived. */
  | { type: 'job'; job: CancelJobView; nowMs: number }
  /** The request made in the `sending` state `request` was answered; `job` is
   *  what the job reads as the answer arrives. */
  | {
      type: 'answered'
      request: CancelIntent
      outcome: CancelOutcome
      job: CancelJobView
      nowMs: number
    }
  /** Put a shown notice away. */
  | { type: 'dismiss' }

export type CancelOutcome =
  | { ok: true }
  | { ok: false; status: number; code: string; message: string | null; failure: SubmitFailure }

export const IDLE: CancelIntent = { kind: 'idle' }

function send(stopPrint: boolean, pressedAtMs: number, mayEscalate: boolean): CancelIntent {
  return { kind: 'sending', stopPrint, pressedAtMs, mayEscalate }
}

function overtaken(reason: OvertakenReason): CancelIntent {
  return { kind: 'overtaken', reason }
}

function windowOpen(pressedAtMs: number, nowMs: number): boolean {
  return nowMs - pressedAtMs <= STOP_WINDOW_MS
}

/** A cancel waiting on the start that outlived the window: say what happened. */
function lapse(job: CancelJobView): CancelIntent {
  return overtaken(job.printing || job.mode === 'stop' ? 'lapsed' : 'start-unanswered')
}

function holdMissed(state: { deadlineMs: number }, nowMs: number): boolean {
  return nowMs > state.deadlineMs + HOLD_GRACE_MS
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

/** A notice the person can put away (OK). */
function dismissable(intent: CancelIntent): boolean {
  return (
    intent.kind === 'refused' || intent.kind === 'stop-unreached' || intent.kind === 'overtaken'
  )
}

/** What a read of the job (fresh, or as an answer arrives) does to the cancel. */
function onRead(state: CancelIntent, job: CancelJobView, nowMs: number): CancelIntent {
  switch (state.kind) {
    case 'holding':
      if (job.over) return IDLE
      if (holdMissed(state, nowMs)) return overtaken('hold-missed')
      if (!job.printing && job.mode === 'deferred') return state
      // An older service without a mode: the hold decides.
      if (!job.printing && job.mode === null) return state
      // Running on its own and now close to the start: go now, not at the end.
      if (!state.fromWaiting && !job.printing && job.mode === 'immediate') {
        return send(false, state.pressedAtMs, true)
      }
      // Someone started it (or it moved further than a hold can explain):
      // the newer action wins over a cancel that never went out.
      return overtaken('started-first')
    case 'awaiting-start':
      if (job.over) return IDLE
      if (!windowOpen(state.pressedAtMs, nowMs)) return lapse(job)
      if (job.printing || job.mode === 'stop') return send(true, state.pressedAtMs, false)
      if (job.mode === 'wait') return state
      // The start did not go ahead and the job is back before it: a plain cancel.
      // Back waiting for a person, a later start is theirs: it may not escalate.
      return send(false, state.pressedAtMs, !job.waiting)
    case 'sent':
    case 'refused':
    case 'stop-unreached':
    case 'overtaken':
      // A job that ended has nothing left to cancel or to warn about.
      return job.over ? IDLE : state
    default:
      return state
  }
}

export function cancelReducer(state: CancelIntent, event: CancelEvent): CancelIntent {
  switch (event.type) {
    case 'cancel': {
      if (cancelInHand(state)) return state
      const { job, nowMs } = event
      if (job.over || job.mode === null) return IDLE
      if (job.printing || job.mode === 'stop') return send(true, nowMs, false)
      if (job.mode === 'deferred') {
        return {
          kind: 'holding',
          deadlineMs: nowMs + job.undoS * 1000,
          pressedAtMs: nowMs,
          fromWaiting: job.waiting,
        }
      }
      if (job.mode === 'wait') return { kind: 'awaiting-start', pressedAtMs: nowMs }
      return send(false, nowMs, true)
    }

    case 'undo':
      return state.kind === 'holding' || state.kind === 'awaiting-start' ? IDLE : state

    case 'deadline': {
      const { job, nowMs } = event
      if (state.kind === 'holding') {
        if (nowMs < state.deadlineMs) return state
        const next = onRead(state, job, nowMs)
        if (next !== state) return next
        // Still where the click found it: the plain cancel goes out. From a
        // job waiting for a person it may never become a stop.
        return send(false, state.pressedAtMs, !state.fromWaiting)
      }
      if (state.kind === 'awaiting-start') return onRead(state, job, nowMs)
      return state
    }

    case 'job':
      return onRead(state, event.job, event.nowMs)

    case 'answered': {
      if (state.kind !== 'sending' || state !== event.request) return state
      const { outcome, job, nowMs } = event
      if (outcome.ok) return job.over ? IDLE : { kind: 'sent', stopPrint: state.stopPrint }
      if (outcome.code === 'start_sent' || outcome.code === 'job_printing') {
        if (job.over) return IDLE
        // The start came first. From a job that was waiting for a person, that
        // start was someone's choice: leave it running.
        if (!state.mayEscalate) return overtaken('started-first')
        if (outcome.code === 'start_sent') {
          // The service says the start is out; believe it over a read from
          // before. Only a read already past it (printing) moves it on now.
          const waiting: CancelIntent = { kind: 'awaiting-start', pressedAtMs: state.pressedAtMs }
          return job.printing || job.mode === 'stop' ? onRead(waiting, job, nowMs) : waiting
        }
        if (state.stopPrint) return { kind: 'refused', failure: outcome.failure }
        if (!windowOpen(state.pressedAtMs, nowMs)) return lapse(job)
        return send(true, state.pressedAtMs, false)
      }
      if (job.over) return IDLE
      if (outcome.code === 'stop_unconfirmed' || outcome.code === 'stop_not_sent') {
        return { kind: 'stop-unreached', code: outcome.code, message: outcome.message }
      }
      return { kind: 'refused', failure: outcome.failure }
    }

    case 'dismiss':
      return dismissable(state) ? IDLE : state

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
      return intent.code === 'stop_not_sent'
        ? 'The stop did not reach the printer. Stop the print at the printer.'
        : 'The stop was sent, but the printer has not confirmed it. Check the printer.'
    case 'overtaken':
      return OVERTAKEN_LINE[intent.reason]
    default:
      return null
  }
}

const OVERTAKEN_LINE: Record<OvertakenReason, string> = {
  'started-first': 'This job was started before the cancel went out.',
  lapsed: 'The print started before the cancel could be made. Stop print ends it.',
  'start-unanswered':
    'The printer did not answer the start in time, so the cancel was not made. Press Cancel again to cancel.',
  'hold-missed': 'The cancel was not sent. Press Cancel again to cancel this job.',
}
