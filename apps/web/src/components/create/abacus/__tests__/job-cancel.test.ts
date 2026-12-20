/**
 * job-cancel — the cancel-intent state machine. Pins what each `control.cancel`
 * does with a click (hold behind Undo / send at once / keep the intent until the
 * start answers / stop), what each answer from the service turns into, and the
 * rule that a stop is only ever sent for a job that was marching to its start
 * on its own, soon after the click; a person's newer Start always wins over an
 * older cancel that never went out.
 */
import { describe, expect, it } from 'vitest'
import {
  type CancelIntent,
  type CancelJobView,
  type CancelOutcome,
  cancelInHand,
  cancelReducer,
  cancelStatusLine,
  IDLE,
  HOLD_GRACE_MS,
  STOP_WINDOW_MS,
} from '../job-cancel'
import { describeSubmitFailure } from '../print-submit-failure'

/** A job in its bed check: running on its own, cancel held. */
const view = (over: Partial<CancelJobView> = {}): CancelJobView => ({
  mode: 'deferred',
  printing: false,
  over: false,
  waiting: false,
  undoS: 8,
  ...over,
})
/** Paused, or ready: waiting for a person to start it. */
const parked = (over: Partial<CancelJobView> = {}) => view({ waiting: true, ...over })
const PRINTING = view({ mode: 'stop', printing: true })
const OVER = view({ mode: null, over: true })

function refused(status: number, code: string, message: string | null = null): CancelOutcome {
  return {
    ok: false,
    status,
    code,
    message,
    failure: describeSubmitFailure(status, { detail: { code, message } }),
  }
}

function answer(
  state: CancelIntent,
  outcome: CancelOutcome,
  job: CancelJobView = view({ mode: 'immediate' }),
  nowMs = 0
): CancelIntent {
  return cancelReducer(state, { type: 'answered', request: state, outcome, job, nowMs })
}

const read = (state: CancelIntent, job: CancelJobView, nowMs = 0) =>
  cancelReducer(state, { type: 'job', job, nowMs })
const click = (job: CancelJobView, nowMs = 0) => cancelReducer(IDLE, { type: 'cancel', job, nowMs })
const sent = (s: CancelIntent) => (s.kind === 'sending' ? { stopPrint: s.stopPrint } : null)

describe('a click on Cancel', () => {
  it('deferred: held behind an Undo for undoS seconds', () => {
    const s = click(view(), 1000)
    expect(s).toMatchObject({ kind: 'holding', deadlineMs: 9000, pressedAtMs: 1000 })
    expect(cancelStatusLine(s, 3000)).toBe('Cancelling in 6 s.')
  })

  it('deferred: Undo drops it and nothing is sent', () => {
    expect(cancelReducer(click(view()), { type: 'undo' })).toEqual(IDLE)
  })

  it('deferred: sent when the hold runs out, not before', () => {
    const s = click(view())
    expect(cancelReducer(s, { type: 'deadline', job: view(), nowMs: 7999 })).toBe(s)
    expect(sent(cancelReducer(s, { type: 'deadline', job: view(), nowMs: 8000 }))).toEqual({
      stopPrint: false,
    })
  })

  it('bed check: sent at once if the job comes close to its start during the hold', () => {
    expect(sent(read(click(view()), view({ mode: 'immediate' })))).toEqual({ stopPrint: false })
  })

  it('a job that ended during the hold has nothing to cancel', () => {
    expect(read(click(view()), OVER)).toEqual(IDLE)
  })

  it('immediate: sent at once, no hold', () => {
    expect(sent(click(view({ mode: 'immediate' })))).toEqual({ stopPrint: false })
  })

  it('stop: a printing job is stopped', () => {
    expect(sent(click(PRINTING))).toEqual({ stopPrint: true })
  })

  it('over: nothing to do', () => {
    expect(click(OVER)).toEqual(IDLE)
  })

  it('a second click while one is in hand changes nothing', () => {
    const s = click(view())
    expect(cancelReducer(s, { type: 'cancel', job: view(), nowMs: 500 })).toBe(s)
  })
})

describe('a held cancel on a job waiting for a person, and someone starts it', () => {
  const held = click(parked())

  it('remembers the job was waiting', () => {
    expect(held).toMatchObject({ kind: 'holding', fromWaiting: true })
  })

  it('a read that is no longer deferred drops it unsent, with a notice', () => {
    for (const job of [view({ mode: 'wait' }), view({ mode: 'immediate' }), PRINTING]) {
      const s = read(held, job)
      expect(s).toEqual({ kind: 'overtaken', reason: 'started-first' })
      expect(cancelInHand(s)).toBe(false)
      expect(cancelStatusLine(s, 0)).toBe('This job was started before the cancel went out.')
    }
  })

  it('reviewer probe: wait then printing never turns the hold into a stop', () => {
    const s1 = read(held, view({ mode: 'wait' }))
    const s2 = read(s1, PRINTING)
    expect(s2.kind).toBe('overtaken')
  })

  it('the notice can be put away, and Cancel / Stop print pressed again', () => {
    const s = read(held, PRINTING)
    expect(cancelReducer(s, { type: 'dismiss' })).toEqual(IDLE)
    expect(sent(cancelReducer(s, { type: 'cancel', job: PRINTING, nowMs: 1 }))).toEqual({
      stopPrint: true,
    })
  })

  it('a hold that runs out while the job still waits sends the plain cancel', () => {
    const s = cancelReducer(held, { type: 'deadline', job: parked(), nowMs: 8000 })
    expect(s).toMatchObject({ kind: 'sending', stopPrint: false, mayEscalate: false })
  })

  it('that plain cancel answered start_sent or job_printing is never resent as a stop', () => {
    const s = cancelReducer(held, { type: 'deadline', job: parked(), nowMs: 8000 })
    expect(answer(s, refused(409, 'start_sent'), view({ mode: 'wait' }), 8100)).toEqual({
      kind: 'overtaken',
      reason: 'started-first',
    })
    expect(answer(s, refused(409, 'job_printing'), PRINTING, 8100)).toEqual({
      kind: 'overtaken',
      reason: 'started-first',
    })
  })
})

describe('a held cancel on a job running on its own (the bed check)', () => {
  const held = click(view())

  it('a read showing wait, stop or printing drops it with the notice, never a stop', () => {
    for (const job of [view({ mode: 'wait' }), view({ mode: 'stop' }), PRINTING]) {
      expect(read(held, job)).toEqual({ kind: 'overtaken', reason: 'started-first' })
    }
  })

  it('sent plain at the deadline; start_sent then waits for printing and stops it', () => {
    const s = cancelReducer(held, { type: 'deadline', job: view(), nowMs: 8000 })
    expect(s).toMatchObject({ kind: 'sending', stopPrint: false, mayEscalate: true })
    const waiting = answer(s, refused(409, 'start_sent'), view({ mode: 'wait' }), 8100)
    expect(waiting).toEqual({ kind: 'awaiting-start', pressedAtMs: 0 })
    expect(sent(read(waiting, PRINTING, 20_000))).toEqual({ stopPrint: true })
  })

  it('sent plain at the deadline; job_printing resends it as a stop', () => {
    const s = cancelReducer(held, { type: 'deadline', job: view(), nowMs: 8000 })
    expect(sent(answer(s, refused(409, 'job_printing'), PRINTING, 8100))).toEqual({
      stopPrint: true,
    })
  })
})

describe('waiting for the start to answer', () => {
  const waiting = click(view({ mode: 'wait' }), 1000)

  it('wait: keeps the intent and says why', () => {
    expect(waiting).toEqual({ kind: 'awaiting-start', pressedAtMs: 1000 })
    expect(cancelStatusLine(waiting, 0)).toBe(
      'Cancelling: waiting for the printer to answer the start.'
    )
  })

  it('stays put while the job still reads wait', () => {
    expect(read(waiting, view({ mode: 'wait' }), 5000)).toBe(waiting)
  })

  it('stops the print as soon as the job reads printing', () => {
    expect(sent(read(waiting, PRINTING, 5000))).toEqual({ stopPrint: true })
  })

  it('is done if the job ended meanwhile', () => {
    expect(read(waiting, OVER, 5000)).toEqual(IDLE)
  })

  it('can be withdrawn', () => {
    expect(cancelReducer(waiting, { type: 'undo' })).toEqual(IDLE)
  })

  it('a 409 start_sent reply turns a sent cancel into the same wait', () => {
    const sending = click(view({ mode: 'immediate' }), 1000)
    expect(answer(sending, refused(409, 'start_sent'), view({ mode: 'wait' }), 1100)).toEqual({
      kind: 'awaiting-start',
      pressedAtMs: 1000,
    })
  })
})

describe('a start_sent answer while the last read is from before the start', () => {
  it('waits on the start rather than sending the plain cancel again', () => {
    const sending = click(view({ mode: 'immediate' }), 0)
    expect(answer(sending, refused(409, 'start_sent'), view({ mode: 'immediate' }), 100)).toEqual({
      kind: 'awaiting-start',
      pressedAtMs: 0,
    })
  })
})

describe('the stop window', () => {
  const waiting = click(view({ mode: 'wait' }), 0)

  it('printing read just inside the window still stops it', () => {
    expect(sent(read(waiting, PRINTING, STOP_WINDOW_MS))).toEqual({ stopPrint: true })
  })

  it('the first read after the window shows printing: lapses, nothing sent', () => {
    const s = read(waiting, PRINTING, STOP_WINDOW_MS + 1)
    expect(s).toEqual({ kind: 'overtaken', reason: 'lapsed' })
    expect(cancelStatusLine(s, 0)).toBe(
      'The print started before the cancel could be made. Stop print ends it.'
    )
  })

  it('the window runs out while still waiting: lapses on the timer', () => {
    expect(
      cancelReducer(waiting, {
        type: 'deadline',
        job: view({ mode: 'wait' }),
        nowMs: STOP_WINDOW_MS,
      })
    ).toBe(waiting)
    expect(
      cancelReducer(waiting, {
        type: 'deadline',
        job: view({ mode: 'wait' }),
        nowMs: STOP_WINDOW_MS + 1,
      })
    ).toEqual({ kind: 'overtaken', reason: 'start-unanswered' })
  })

  it('a lapse while the job still waits says the start went unanswered, not that it printed', () => {
    const s = read(waiting, view({ mode: 'wait' }), STOP_WINDOW_MS + 1)
    expect(s).toEqual({ kind: 'overtaken', reason: 'start-unanswered' })
    expect(cancelStatusLine(s, 0)).toBe(
      'The printer did not answer the start in time, so the cancel was not made. Press Cancel again to cancel.'
    )
    expect(read(waiting, parked(), STOP_WINDOW_MS + 1)).toEqual({
      kind: 'overtaken',
      reason: 'start-unanswered',
    })
  })

  it('a job_printing answer past the window lapses rather than stops', () => {
    const sending = click(view({ mode: 'immediate' }), 0)
    expect(answer(sending, refused(409, 'job_printing'), PRINTING, STOP_WINDOW_MS + 1)).toEqual({
      kind: 'overtaken',
      reason: 'lapsed',
    })
  })
})

describe("the service's answers, judged against what the job reads now", () => {
  const sending = click(view({ mode: 'immediate' }))

  it('ok: waits for the job to read over', () => {
    const s = answer(sending, { ok: true })
    expect(s).toEqual({ kind: 'sent', stopPrint: false })
    expect(cancelInHand(s)).toBe(true)
    expect(read(s, OVER)).toEqual(IDLE)
  })

  it('409 job_printing: it started first, so the cancel goes again as a stop', () => {
    expect(sent(answer(sending, refused(409, 'job_printing'), PRINTING))).toEqual({
      stopPrint: true,
    })
  })

  it('reviewer probe: start_sent arriving after the job already reads printing goes straight on to the stop', () => {
    // A poll showed printing while the POST was out (ignored while sending);
    // no later read changes the view, so the answer alone must move it on.
    expect(sent(answer(sending, refused(409, 'start_sent'), PRINTING, 2000))).toEqual({
      stopPrint: true,
    })
  })

  it('502 stop_not_sent: the stop did not reach the printer', () => {
    const s = answer(click(PRINTING), refused(502, 'stop_not_sent', 'mqtt down'), PRINTING)
    expect(s).toEqual({ kind: 'stop-unreached', code: 'stop_not_sent', message: 'mqtt down' })
    expect(cancelStatusLine(s, 0)).toBe(
      'The stop did not reach the printer. Stop the print at the printer.'
    )
  })

  it('502 stop_unconfirmed: sent, not confirmed; check the printer', () => {
    const s = answer(click(PRINTING), refused(502, 'stop_unconfirmed', 'no ack'), PRINTING)
    expect(s).toEqual({ kind: 'stop-unreached', code: 'stop_unconfirmed', message: 'no ack' })
    expect(cancelStatusLine(s, 0)).toBe(
      'The stop was sent, but the printer has not confirmed it. Check the printer.'
    )
  })

  it('a refusal or a stop notice on a job already over clears', () => {
    expect(answer(click(PRINTING), refused(502, 'stop_not_sent'), OVER)).toEqual(IDLE)
    expect(answer(sending, refused(409, 'job_finished'), OVER)).toEqual(IDLE)
  })

  it('any other refusal is kept in the service words, and can be tried again', () => {
    const s = answer(sending, refused(409, 'job_finished', 'the job is already over'))
    expect(s.kind).toBe('refused')
    expect(s.kind === 'refused' && s.failure.headline).toBe('the job is already over')
    expect(
      sent(cancelReducer(s, { type: 'cancel', job: view({ mode: 'immediate' }), nowMs: 0 }))
    ).toEqual({ stopPrint: false })
  })

  it('an answer to an earlier request changes nothing', () => {
    const earlier: CancelIntent = {
      kind: 'sending',
      stopPrint: false,
      pressedAtMs: 0,
      mayEscalate: true,
    }
    expect(
      cancelReducer(sending, {
        type: 'answered',
        request: earlier,
        outcome: { ok: true },
        job: view(),
        nowMs: 0,
      })
    ).toBe(sending)
  })
})

describe('a hold is sent at its deadline or not at all', () => {
  const held = click(view(), 0)

  it('looked at within the grace, it still goes', () => {
    expect(
      sent(cancelReducer(held, { type: 'deadline', job: view(), nowMs: 8000 + HOLD_GRACE_MS }))
    ).toEqual({ stopPrint: false })
  })

  it('looked at later (by a read or the timer), it is dropped unsent with a notice', () => {
    const late = 8000 + HOLD_GRACE_MS + 1
    const viaTimer = cancelReducer(held, { type: 'deadline', job: view(), nowMs: late })
    expect(viaTimer).toEqual({ kind: 'overtaken', reason: 'hold-missed' })
    expect(read(held, view(), late)).toEqual({ kind: 'overtaken', reason: 'hold-missed' })
    expect(cancelInHand(viaTimer)).toBe(false)
    expect(cancelStatusLine(viaTimer, 0)).toBe(
      'The cancel was not sent. Press Cancel again to cancel this job.'
    )
    expect(cancelReducer(viaTimer, { type: 'dismiss' })).toEqual(IDLE)
  })
})

describe('a waiting cancel whose job falls back to waiting for a person', () => {
  it('sends the plain cancel with no escalation, so a later start is left running', () => {
    const waiting = click(view({ mode: 'wait' }), 0)
    const s = read(waiting, parked(), 5000)
    expect(s).toMatchObject({ kind: 'sending', stopPrint: false, mayEscalate: false })
    // reviewer probe escalate2: someone starts it at the printer meanwhile
    expect(answer(s, refused(409, 'start_sent'), view({ mode: 'wait' }), 9000)).toEqual({
      kind: 'overtaken',
      reason: 'started-first',
    })
  })

  it('back to a stage running on its own, the plain cancel may still escalate', () => {
    const waiting = click(view({ mode: 'wait' }), 0)
    expect(read(waiting, view({ mode: 'immediate' }), 5000)).toMatchObject({
      kind: 'sending',
      mayEscalate: true,
    })
  })
})
