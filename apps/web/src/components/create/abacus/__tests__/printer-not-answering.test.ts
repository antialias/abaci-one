/**
 * The two pure pieces behind "your printer isn't answering": the recheck rule
 * both print-service reads share, and the "last read" label the note shows.
 */
import { describe, expect, it } from 'vitest'
import {
  NOT_ANSWERING_RECHECK_MS,
  notAnsweringReason,
  PrintNotAnswering,
  reasonOfError,
  recheckWhileNotAnswering,
  recheckWhileUnanswered,
  statusIsNotAnswering,
} from '@/lib/abacus/print/not-answering'
import { rosterReadLabel } from '../printer-not-answering'

describe('answer vs no answer', () => {
  it('every 5xx is no answer; a 4xx is an answer', () => {
    for (const status of [500, 502, 503, 504]) expect(statusIsNotAnswering(status)).toBe(true)
    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(statusIsNotAnswering(status)).toBe(false)
    }
  })

  it("the proxy's 502 is 'unreachable'; other faults are the generic 'error'", () => {
    expect(notAnsweringReason(502)).toBe('unreachable')
    expect(notAnsweringReason(500)).toBe('error')
    expect(notAnsweringReason(504)).toBe('error')
  })

  it('a thrown read carries its reason; anything else thrown is still a failure', () => {
    expect(reasonOfError(new PrintNotAnswering('unreachable'))).toBe('unreachable')
    expect(reasonOfError(new PrintNotAnswering('error'))).toBe('error')
    expect(reasonOfError(new TypeError('a bug in a queryFn'))).toBe('error')
    expect(reasonOfError(undefined)).toBe('error')
  })
})

describe('recheckWhileNotAnswering', () => {
  const state = (status: string, data: unknown) => ({ state: { status, data } })

  it('rechecks while the last read went unanswered — kept answer or not', () => {
    // an earlier answer is kept and the failure is the query's error
    expect(recheckWhileNotAnswering(state('error', { ok: true, value: {} }))).toBe(
      NOT_ANSWERING_RECHECK_MS
    )
    expect(recheckWhileNotAnswering(state('error', undefined))).toBe(NOT_ANSWERING_RECHECK_MS)
    // nothing earlier to keep: the failure is stored, flagged as no answer
    expect(
      recheckWhileNotAnswering(
        state('success', { ok: false, reason: 'unreachable', notAnswered: true })
      )
    ).toBe(NOT_ANSWERING_RECHECK_MS)
  })

  it('does not recheck an answer — a yes, or a no', () => {
    expect(recheckWhileNotAnswering(state('success', { ok: true, value: {} }))).toBe(false)
    expect(recheckWhileNotAnswering(state('success', { ok: false, reason: 'unauthorized' }))).toBe(
      false
    )
    expect(
      recheckWhileNotAnswering(state('success', { ok: false, reason: 'not-configured' }))
    ).toBe(false)
    expect(recheckWhileNotAnswering(state('pending', undefined))).toBe(false)
  })
})

describe('recheckWhileUnanswered — a read whose stored answer is final', () => {
  const state = (status: string, data: unknown) => ({ state: { status, data } })

  it('rechecks only a question with no answer at all', () => {
    expect(recheckWhileUnanswered(state('error', undefined))).toBe(NOT_ANSWERING_RECHECK_MS)
  })

  it('leaves an answered question alone, even after a refetch of it failed', () => {
    // "Try again" while the service is down: the query is in error WITH its answer
    expect(recheckWhileUnanswered(state('error', { ok: true, value: {} }))).toBe(false)
    expect(recheckWhileUnanswered(state('error', { ok: false, reason: 'refused' }))).toBe(false)
    expect(recheckWhileUnanswered(state('success', { ok: true, value: {} }))).toBe(false)
    expect(recheckWhileUnanswered(state('pending', undefined))).toBe(false)
  })
})

describe('rosterReadLabel', () => {
  const at = (y: number, m: number, d: number, h: number, min: number) =>
    new Date(y, m, d, h, min).getTime()
  const time = (ms: number) =>
    new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

  it('is the time of day for a read earlier today', () => {
    const read = at(2026, 11, 19, 19, 52)
    expect(rosterReadLabel(read, at(2026, 11, 19, 20, 30))).toBe(time(read))
  })

  it('carries the date once the read is not from today', () => {
    const read = at(2026, 11, 19, 23, 50)
    const label = rosterReadLabel(read, at(2026, 11, 20, 0, 10))
    expect(label).not.toBe(time(read))
    expect(label).toContain('19')
  })
})
