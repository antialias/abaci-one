/**
 * The words on the print rail's two one-line slots. Both lines are always
 * there, so every state needs words — and the two lines must agree, because
 * they describe the same printer from the top and the bottom of the rail.
 */
import { describe, expect, it } from 'vitest'
import {
  type PrinterStatusInput,
  type PrintReadinessInput,
  printerStatus,
  printReadiness,
} from '../printer-status'

const now = new Date(2026, 11, 20, 10, 0).getTime()
const readAt = new Date(2026, 11, 20, 8, 54).getTime()
const readTime = new Date(readAt).toLocaleTimeString(undefined, {
  hour: 'numeric',
  minute: '2-digit',
})

const status = (over: Partial<PrinterStatusInput> = {}) =>
  printerStatus({
    unavailable: null,
    rosterLoading: false,
    planPending: false,
    notAnswering: false,
    rosterNotAnswering: false,
    rosterReadAt: readAt,
    rosterEmpty: false,
    externalUnprintable: false,
    now,
    ...over,
  })

const readiness = (over: Partial<PrintReadinessInput> = {}) =>
  printReadiness({
    unavailable: null,
    rosterLoading: false,
    rosterUnprintable: 'none',
    submitting: false,
    submitFailed: false,
    submitted: false,
    blocking: 0,
    advisory: 0,
    prep: false,
    planPending: false,
    blocked: false,
    exportBlocked: false,
    ...over,
  })

describe('printerStatus — the head’s line', () => {
  it('says the printer is answering, with when the filaments were read', () => {
    expect(status()).toEqual({
      tone: 'ok',
      text: `Printer answering · filaments read ${readTime}`,
      retry: false,
    })
    expect(status({ rosterReadAt: null }).text).toBe('Printer answering')
  })

  it('says it is asking — for the first read and for every re-plan alike', () => {
    for (const over of [{ rosterLoading: true }, { planPending: true }]) {
      expect(status(over)).toEqual({ tone: 'busy', text: 'Asking your printer…', retry: false })
    }
  })

  it('says what is held while the printer is not answering, and offers to ask again', () => {
    const list = status({ notAnswering: true, rosterNotAnswering: true })
    expect(list.tone).toBe('warn')
    expect(list.retry).toBe(true)
    expect(list.text).toBe(`Printer isn’t answering · showing filaments from ${readTime}`)
    expect(list.title).toContain('Still showing the filaments last read from your AMS')
    expect(list.title).toContain('Changes you make now get checked when it answers.')

    // the list answered; only the mapping is held. The line keeps its one
    // wording (the filaments on screen were still read then); the full sentence
    // says which of the two is being held
    const mapping = status({ notAnswering: true, rosterNotAnswering: false })
    expect(mapping.text).toBe(list.text)
    expect(mapping.title).toContain('Still showing the filament mapping it last gave.')
    expect(mapping.title).not.toContain('last read from your AMS')

    // nothing to date it by: the line still says the one thing that matters
    expect(status({ notAnswering: true, rosterReadAt: null }).text).toBe('Printer isn’t answering')
  })

  it('does not flip to "asking" for the re-asks that run under a held mapping', () => {
    // they run every half minute; a line that changed for each one would read as
    // the rail changing its mind
    const held = status({ notAnswering: true, rosterNotAnswering: true, planPending: true })
    expect(held.tone).toBe('warn')
    expect(held.text).toContain('isn’t answering')
  })

  it('gives each reason the service has no answer its own line', () => {
    expect(status({ unavailable: 'unreachable' })).toMatchObject({
      tone: 'warn',
      text: 'Print service unreachable right now',
      retry: true,
    })
    expect(status({ unavailable: 'error' }).retry).toBe(true)
    // asking again cannot change these: a refusal is an answer, and credentials
    // and printers are fixed in Settings
    for (const reason of ['refused', 'unauthorized', 'no-printer', 'not-configured'] as const) {
      expect(status({ unavailable: reason }).retry).toBe(false)
    }
    expect(status({ unavailable: 'refused' }).tone).toBe('danger')
    expect(status({ unavailable: 'not-configured' }).tone).toBe('quiet')
    // "nothing held" outranks "holding": there is no earlier answer to describe
    expect(status({ unavailable: 'unreachable', notAnswering: true }).text).toBe(
      'Print service unreachable right now'
    )
  })

  it('says when the printer answered with nothing to print with', () => {
    expect(status({ rosterEmpty: true })).toMatchObject({
      tone: 'warn',
      text: 'No loaded filament to print with',
      retry: true,
    })
    expect(status({ externalUnprintable: true }).text).toBe('Loaded filament not recognized')
  })

  it('is one line in every state: no line break, nothing over a rail’s width in words', () => {
    const all = [
      status(),
      status({ rosterLoading: true }),
      status({ notAnswering: true, rosterNotAnswering: true }),
      status({ notAnswering: true }),
      status({ rosterEmpty: true }),
      ...(
        ['unreachable', 'error', 'refused', 'unauthorized', 'no-printer', 'not-configured'] as const
      ).map((unavailable) => status({ unavailable })),
    ]
    for (const s of all) {
      expect(s.text).not.toContain('\n')
      expect(s.text.length).toBeLessThanOrEqual(64)
    }
  })
})

describe('printReadiness — the dock’s line', () => {
  it('says ready when nothing stands in the way', () => {
    expect(readiness()).toEqual({ tone: 'ok', text: 'Ready to print' })
  })

  it('counts what must be settled first', () => {
    expect(readiness({ blocking: 2, blocked: true })).toEqual({
      tone: 'warn',
      text: '2 things before you can print',
    })
    expect(readiness({ blocking: 1, blocked: true }).text).toBe('1 thing before you can print')
  })

  it('counts only what holds the print — advice rides along without raising the number', () => {
    const r = readiness({ blocking: 1, advisory: 2, blocked: true })
    expect(r.text).toBe('1 thing before you can print')
  })

  it('stays ready with advice alone, and says there is something to read', () => {
    expect(readiness({ advisory: 1 })).toEqual({
      tone: 'ok',
      text: 'Ready to print · 1 thing to know',
    })
  })

  it('says a step at the printer on the line itself, never only behind "Show"', () => {
    // the feed swap before a two-stage Stage A holds nothing, so the button is
    // live: the line is the one place that is sure to be read before it is pressed
    expect(readiness({ prep: true })).toEqual({
      tone: 'warn',
      text: 'Swap the feed at the printer first',
    })
    expect(readiness({ prep: true, advisory: 1 }).text).toBe('Swap the feed at the printer first')
    // what holds the print still comes first: the step is for when you can press
    expect(readiness({ prep: true, blocking: 1, blocked: true }).text).toBe(
      '1 thing before you can print'
    )
    expect(readiness({ prep: true, planPending: true, blocked: true }).tone).toBe('wait')
  })

  it('waits for the printer without counting it as something for you to do', () => {
    for (const over of [
      { rosterLoading: true },
      { planPending: true, blocked: true },
      { unavailable: 'unreachable' as const },
      { unavailable: 'error' as const },
    ]) {
      expect(readiness(over)).toMatchObject({ tone: 'wait', text: 'Waiting for your printer' })
    }
  })

  it('puts a design that cannot print ahead of the list', () => {
    const r = readiness({ exportBlocked: true, blocking: 2, blocked: true })
    expect(r).toEqual({ tone: 'danger', text: 'Fix the printability errors first' })
  })

  it('follows a submit: in flight, failed, gone through', () => {
    expect(readiness({ submitting: true })).toMatchObject({
      tone: 'busy',
      text: 'Rendering & submitting…',
    })
    expect(readiness({ submitFailed: true })).toEqual({
      tone: 'danger',
      text: 'That print didn’t go through',
    })
    expect(readiness({ submitted: true })).toEqual({ tone: 'ok', text: 'Job submitted' })
  })

  it('a submit that went through gives way to whatever holds the next print', () => {
    // the printer checking the bed after the job it just took, say
    expect(readiness({ submitted: true, blocking: 1, blocked: true }).text).toBe(
      '1 thing before you can print'
    )
    expect(readiness({ submitted: true, prep: true }).text).toBe('Job submitted')
  })

  it('names the reason when no answer is coming', () => {
    expect(readiness({ unavailable: 'unauthorized' })).toMatchObject({
      tone: 'warn',
      text: 'Print service rejected our credentials',
    })
    expect(readiness({ unavailable: 'refused' }).tone).toBe('danger')
    expect(readiness({ rosterUnprintable: 'empty' }).text).toBe('No loaded filament to print with')
    expect(readiness({ rosterUnprintable: 'unrecognized' }).text).toBe(
      'Loaded filament not recognized'
    )
  })
})

describe('the two lines agree', () => {
  it('never says "ready" at the bottom while the top is asking or not answering', () => {
    // top: asking → bottom: waiting
    expect(status({ planPending: true }).tone).toBe('busy')
    expect(readiness({ planPending: true, blocked: true }).tone).toBe('wait')
    // top: unreachable → bottom: waiting
    expect(status({ unavailable: 'unreachable' }).tone).toBe('warn')
    expect(readiness({ unavailable: 'unreachable' }).tone).toBe('wait')
    // top: nothing to print with → bottom: the same words
    expect(readiness({ rosterUnprintable: 'empty' }).text).toBe(status({ rosterEmpty: true }).text)
  })
})
