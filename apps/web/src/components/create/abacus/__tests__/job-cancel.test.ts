/**
 * job-cancel — the cancel-intent state machine. Pins what each `control.cancel`
 * does with a click (hold behind Undo / send at once / keep the intent until the
 * start answers / stop), and what each refusal from the service turns into.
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
} from '../job-cancel'
import { describeSubmitFailure } from '../print-submit-failure'

const view = (over: Partial<CancelJobView> = {}): CancelJobView => ({
  mode: 'deferred',
  printing: false,
  over: false,
  undoS: 8,
  ...over,
})

function refused(status: number, code: string, message: string | null = null): CancelOutcome {
  return {
    ok: false,
    status,
    code,
    message,
    failure: describeSubmitFailure(status, { detail: { code, message } }),
  }
}

function answer(state: CancelIntent, outcome: CancelOutcome): CancelIntent {
  return cancelReducer(state, { type: 'answered', request: state, outcome })
}

describe('a click on Cancel', () => {
  it('deferred: held behind an Undo for undoS seconds', () => {
    const s = cancelReducer(IDLE, { type: 'cancel', job: view(), nowMs: 1000 })
    expect(s).toEqual({ kind: 'holding', deadlineMs: 9000 })
    expect(cancelStatusLine(s, 3000)).toBe('Cancelling in 6 s.')
  })

  it('deferred: Undo drops it and nothing is sent', () => {
    const s = cancelReducer(IDLE, { type: 'cancel', job: view(), nowMs: 0 })
    expect(cancelReducer(s, { type: 'undo' })).toEqual(IDLE)
  })

  it('deferred: sent when the hold runs out, not before', () => {
    const s = cancelReducer(IDLE, { type: 'cancel', job: view(), nowMs: 0 })
    expect(cancelReducer(s, { type: 'deadline', job: view(), nowMs: 7999 })).toBe(s)
    expect(cancelReducer(s, { type: 'deadline', job: view(), nowMs: 8000 })).toEqual({
      kind: 'sending',
      stopPrint: false,
    })
  })

  it('deferred: sent at once if the job moves close to its start during the hold', () => {
    const s = cancelReducer(IDLE, { type: 'cancel', job: view(), nowMs: 0 })
    expect(cancelReducer(s, { type: 'job', job: view({ mode: 'immediate' }) })).toEqual({
      kind: 'sending',
      stopPrint: false,
    })
  })

  it('deferred: a job that ended during the hold has nothing to cancel', () => {
    const s = cancelReducer(IDLE, { type: 'cancel', job: view(), nowMs: 0 })
    expect(cancelReducer(s, { type: 'job', job: view({ mode: null, over: true }) })).toEqual(IDLE)
  })

  it('immediate: sent at once, no hold', () => {
    expect(
      cancelReducer(IDLE, { type: 'cancel', job: view({ mode: 'immediate' }), nowMs: 0 })
    ).toEqual({ kind: 'sending', stopPrint: false })
  })

  it('stop: a printing job is stopped', () => {
    expect(
      cancelReducer(IDLE, {
        type: 'cancel',
        job: view({ mode: 'stop', printing: true }),
        nowMs: 0,
      })
    ).toEqual({ kind: 'sending', stopPrint: true })
  })

  it('over: nothing to do', () => {
    expect(
      cancelReducer(IDLE, { type: 'cancel', job: view({ mode: null, over: true }), nowMs: 0 })
    ).toEqual(IDLE)
  })

  it('a second click while one is in hand changes nothing', () => {
    const s = cancelReducer(IDLE, { type: 'cancel', job: view(), nowMs: 0 })
    expect(cancelReducer(s, { type: 'cancel', job: view(), nowMs: 500 })).toBe(s)
  })
})

describe('waiting for the start to answer', () => {
  const waiting = cancelReducer(IDLE, { type: 'cancel', job: view({ mode: 'wait' }), nowMs: 0 })

  it('wait: keeps the intent and says why', () => {
    expect(waiting).toEqual({ kind: 'awaiting-start' })
    expect(cancelStatusLine(waiting, 0)).toBe(
      'Cancelling: waiting for the printer to answer the start.'
    )
  })

  it('stays put while the job still reads wait', () => {
    expect(cancelReducer(waiting, { type: 'job', job: view({ mode: 'wait' }) })).toBe(waiting)
  })

  it('stops the print as soon as the job reads printing', () => {
    expect(
      cancelReducer(waiting, { type: 'job', job: view({ mode: 'stop', printing: true }) })
    ).toEqual({ kind: 'sending', stopPrint: true })
  })

  it('is done if the job ended meanwhile', () => {
    expect(cancelReducer(waiting, { type: 'job', job: view({ mode: null, over: true }) })).toEqual(
      IDLE
    )
  })

  it('can be withdrawn', () => {
    expect(cancelReducer(waiting, { type: 'undo' })).toEqual(IDLE)
  })

  it('a 409 start_sent reply turns a sent cancel into the same wait', () => {
    const sending = cancelReducer(IDLE, {
      type: 'cancel',
      job: view({ mode: 'immediate' }),
      nowMs: 0,
    })
    expect(answer(sending, refused(409, 'start_sent'))).toEqual({ kind: 'awaiting-start' })
  })
})

describe("the service's answers", () => {
  const sending = cancelReducer(IDLE, {
    type: 'cancel',
    job: view({ mode: 'immediate' }),
    nowMs: 0,
  })

  it('ok: waits for the job to read over', () => {
    const sent = answer(sending, { ok: true })
    expect(sent).toEqual({ kind: 'sent', stopPrint: false })
    expect(cancelInHand(sent)).toBe(true)
    expect(cancelReducer(sent, { type: 'job', job: view({ mode: null, over: true }) })).toEqual(
      IDLE
    )
  })

  it('409 job_printing: it started first, so the cancel goes again as a stop', () => {
    expect(answer(sending, refused(409, 'job_printing'))).toEqual({
      kind: 'sending',
      stopPrint: true,
    })
  })

  it('502 stop_unconfirmed / stop_not_sent: says the stop did not reach the printer', () => {
    const stop = cancelReducer(IDLE, {
      type: 'cancel',
      job: view({ mode: 'stop', printing: true }),
      nowMs: 0,
    })
    for (const code of ['stop_unconfirmed', 'stop_not_sent']) {
      const s = answer(stop, refused(502, code, 'no confirmation from the printer'))
      expect(s).toEqual({ kind: 'stop-unreached', message: 'no confirmation from the printer' })
      expect(cancelStatusLine(s, 0)).toBe(
        'The stop did not reach the printer. Stop the print at the printer.'
      )
    }
  })

  it('any other refusal is kept in the service words, and can be tried again', () => {
    const s = answer(sending, refused(409, 'job_finished', 'the job is already over'))
    expect(s.kind).toBe('refused')
    expect(s.kind === 'refused' && s.failure.headline).toBe('the job is already over')
    expect(
      cancelReducer(s, { type: 'cancel', job: view({ mode: 'immediate' }), nowMs: 0 })
    ).toEqual({ kind: 'sending', stopPrint: false })
  })

  it('an answer to an earlier request changes nothing', () => {
    const earlier: CancelIntent = { kind: 'sending', stopPrint: false }
    expect(
      cancelReducer(sending, { type: 'answered', request: earlier, outcome: { ok: true } })
    ).toBe(sending)
  })
})
