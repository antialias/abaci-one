/**
 * A level made of several dials on the start screen (A47): the switch with
 * its box or line, `LEVEL` and one stepper row per dial, the why-line while
 * a stepper is stopped; a tap writes every dial (or the switch) on the plan
 * part and is echoed at once, whatever is stored, until the server's level
 * answers it; a level without dials keeps the old panel.
 */
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { fillName, whyLinesOf } from '../DialsPanel'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import type { LevelFinding, LevelInfo } from '@/lib/curriculum/parts/kind'
import type { KindOffer } from '@/lib/curriculum/plan/offers'
import { PartPanel } from '../PartPanel'
import type { PartView } from '../plan-view'
import type { PlanDraft } from '../usePlanDraft'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
// The kind's own panel is not this test's (it needs the start dialog's context)
vi.mock('@/lib/curriculum/parts/browser-registry', () => ({ settingsPanelOf: () => null }))

const HEADING = 'On for the next session'
const TEXTS = {
  never: "<Name> hasn't done Flash yet. Flash will start easy and climb until it finds the level.",
  byHand:
    'The level was changed by hand. Flash will start there and move after every answer until it fits <Name>.',
  byGrownUp:
    'You turned this on. Flash will start at the level below and move after every answer until it fits <Name>.',
  off: 'Off. Flash will run at the level below and move only a step at a time.',
  found: 'Found on <Day:2026-12-05T10:00:00.000Z>. It moves a step at a time by itself.',
}
const WHY_NUMBERS = 'More than 5 numbers need harder sums.'
const WHY_CARRYING = 'Sums with carrying need a friend of 10 ready.'

const after: LevelFinding['after'] = {
  change: { on: true, heading: HEADING, text: TEXTS.byHand },
  switchOn: { on: true, heading: HEADING, text: TEXTS.byGrownUp },
  switchOff: { on: false, text: TEXTS.off },
}

const opts = (
  labels: string[],
  values: number[],
  offered = labels.map(() => true),
  why: (string | undefined)[] = []
) =>
  labels.map((label, i) => ({
    value: values[i],
    label,
    offered: offered[i],
    ...(why[i] ? { why: why[i] } : {}),
  }))

function info(over: Partial<LevelInfo> = {}): LevelInfo {
  return {
    level: 4,
    of: 9,
    label: '4 numbers, 1.5 s',
    dials: [
      {
        id: 'numbers',
        label: 'NUMBERS',
        value: 4,
        options: opts(
          ['2', '3', '4', '5', '6', '7'],
          [2, 3, 4, 5, 6, 7],
          [true, true, true, true, false, false],
          [undefined, undefined, undefined, undefined, WHY_NUMBERS, WHY_NUMBERS]
        ),
      },
      {
        id: 'perTermMs',
        label: 'SECONDS EACH',
        value: 1500,
        options: opts(['2', '1.5', '1', '0.7'], [2000, 1500, 1000, 700]),
      },
      {
        id: 'sums',
        label: 'SUMS LIKE',
        value: 2,
        options: opts(['3 + 5', '7 + 8', '23 + 50', '67 + 14'], [1, 2, 3, 4]),
      },
    ],
    finding: { on: false, text: TEXTS.found, after },
    ...over,
  }
}

function viewOf(level: LevelInfo, settings?: unknown): PartView {
  const key = 'arithmetic:flash'
  return {
    key,
    part: {
      kind: 'arithmetic',
      presentation: 'flash',
      share: 1,
      gameAfter: true,
      ...(settings === undefined ? {} : { settings }),
    },
    offer: { key, sentence: 'Numbers flash one at a time.', level } as unknown as KindOffer,
    name: 'Flash',
    emoji: '⚡',
    minutes: 3,
    sitsOut: null,
  } as PartView
}

const T1 = '2026-12-06T10:00:00.000Z'
const T2 = '2026-12-06T10:00:05.000Z'

function draw(
  view: PartView,
  initialPlan: PracticePlan = { parts: [] },
  at = T1,
  kid: { id: string; name?: string } = { id: 'kid-1', name: 'Robin' }
) {
  const plan = {
    draft: { parts: [view.part] },
    setSettings: vi.fn(),
    moveMinute: vi.fn(),
  } as unknown as PlanDraft
  const r = render(
    <PartPanel
      view={view}
      plan={plan}
      initialPlan={initialPlan}
      durationMinutes={10}
      wide={false}
      kid={kid as { id: string; name: string }}
      now={() => new Date(at)}
    />
  )
  const q = <T extends HTMLElement = HTMLElement>(selector: string) =>
    r.container.querySelector<T>(selector)
  return {
    ...r,
    plan,
    q,
    button: (action: string, dial: string) =>
      q<HTMLButtonElement>(`[data-action="${action}"][data-dial="${dial}"]`)!,
    switchEl: () => q<HTMLButtonElement>('[data-action="finding-switch"]')!,
    values: () =>
      [...r.container.querySelectorAll('[data-element="dial-value"]')].map((e) => e.textContent),
    box: () =>
      q('[data-element="finding-box"]')
        ? {
            heading: q('[data-element="finding-heading"]')?.textContent,
            text: q('[data-element="finding-text"]')?.textContent,
          }
        : null,
    line: () => q('[data-element="finding-line"]')?.textContent ?? null,
  }
}

/** The level's dials at other values (the options as `info()` has them) */
function dialsAt(over: { numbers?: number; perTermMs?: number; sums?: number }) {
  return info().dials!.map((d) => {
    const value = over[d.id as keyof typeof over]
    return value === undefined ? d : { ...d, value }
  })
}

/** The panel as `draw` renders it, for a rerender with the server's next answer */
function panelOf(plan: PlanDraft, view: PartView, initialPlan: PracticePlan = { parts: [] }) {
  return (
    <PartPanel
      view={view}
      plan={plan}
      initialPlan={initialPlan}
      durationMinutes={10}
      wide={false}
      kid={{ id: 'kid-1', name: 'Robin' }}
      now={() => new Date(T1)}
    />
  )
}

/** The panel's rows, in document order */
const rows = (container: HTMLElement) =>
  [
    ...container.querySelectorAll(
      '[data-element="part-time"], [data-element="finding-row"], [data-element="finding-box"], [data-element="finding-line"], [data-element="dials-panel"] > [data-element="panel-label"], [data-element="dial-row"], [data-element="dials-why"]'
    ),
  ].map((e) =>
    e.getAttribute('data-element') === 'dial-row'
      ? `dial:${e.getAttribute('data-dial')}`
      : e.getAttribute('data-element') === 'panel-label'
        ? `label:${e.textContent}`
        : e.getAttribute('data-element')
  )

describe('the dials panel (A47)', () => {
  it('draws TIME, FIND THE LEVEL, the line, LEVEL and one row per dial, in that order', () => {
    const p = draw(viewOf(info({ dials: dialsAt({ numbers: 5, sums: 1 }) })))
    expect(rows(p.container)).toEqual([
      'part-time',
      'finding-row',
      'finding-line',
      'label:Level',
      'dial:numbers',
      'dial:perTermMs',
      'dial:sums',
      'dials-why',
    ])
    expect(p.q('[data-element="finding-row"]')!.textContent).toBe('Find the level')
    expect(
      [
        ...p.container.querySelectorAll('[data-element="dial-row"] [data-element="panel-label"]'),
      ].map((e) => e.textContent)
    ).toEqual(['NUMBERS', 'SECONDS EACH', 'SUMS LIKE'])
    expect(p.values()).toEqual(['5', '1.5', '3 + 5'])
    expect(p.q('[data-element="dials-why"]')!.textContent).toBe(WHY_NUMBERS)
    // No ladder: no "Level n of m", no Easier or Harder, no fixed note
    expect(p.q('[data-element="level-panel"]')).toBeNull()
    expect(p.container.textContent).not.toContain('Level 4 of 9')
    expect(p.container.textContent).not.toContain('Moves up by itself')
  })

  describe('the why-line: only while a stepper is stopped by a step not offered (F6)', () => {
    const lines = (level: LevelInfo) =>
      [...draw(viewOf(level)).container.querySelectorAll('[data-element="dials-why"]')].map(
        (e) => e.textContent
      )
    // Sums 7 + 8 and 67 + 14 need a friend of 10 this kid has not
    const noTens = (over: { numbers?: number; sums?: number }) =>
      info({
        dials: dialsAt(over).map((d) =>
          d.id === 'sums'
            ? {
                ...d,
                options: opts(
                  ['3 + 5', '7 + 8', '23 + 50', '67 + 14'],
                  [1, 2, 3, 4],
                  [true, false, true, false],
                  [undefined, WHY_CARRYING, undefined, WHY_CARRYING]
                ),
              }
            : d
        ),
      })

    it('2 numbers with 3 + 5: no line (6 and 7 are not offered, but plus still steps)', () => {
      expect(lines(info({ dials: dialsAt({ numbers: 2, sums: 1 }) }))).toEqual([])
    })

    it('5 numbers with 3 + 5: the numbers line', () => {
      expect(lines(info({ dials: dialsAt({ numbers: 5, sums: 1 }) }))).toEqual([WHY_NUMBERS])
    })

    it('no friend of 10 at 23 + 50: the carrying line', () => {
      expect(lines(noTens({ numbers: 4, sums: 3 }))).toEqual([WHY_CARRYING])
    })

    it('one line each, no repeats', () => {
      const twice = dialsAt({ numbers: 5, sums: 1 }).map((d) =>
        d.id === 'perTermMs'
          ? {
              ...d,
              value: 1000,
              options: opts(['0.7', '1'], [700, 1000], [false, true], [WHY_NUMBERS]),
            }
          : d
      )
      expect(whyLinesOf(twice)).toEqual([WHY_NUMBERS])
      // Two steppers stopped for two reasons: a line each
      expect(whyLinesOf(noTens({ numbers: 5, sums: 3 }).dials!)).toEqual([
        WHY_NUMBERS,
        WHY_CARRYING,
      ])
    })
  })

  it('disables a button where no offered option lies that way', () => {
    const p = draw(
      viewOf(
        info({
          dials: info().dials!.map((d) =>
            d.id === 'numbers' ? { ...d, value: 5 } : d.id === 'sums' ? { ...d, value: 1 } : d
          ),
        })
      )
    )
    // 6 and 7 are not offered: plus stops at 5
    expect(p.button('dial-plus', 'numbers').disabled).toBe(true)
    expect(p.button('dial-minus', 'numbers').disabled).toBe(false)
    // The first and last options
    expect(p.button('dial-minus', 'sums').disabled).toBe(true)
    expect(p.button('dial-plus', 'sums').disabled).toBe(false)
    const last = draw(
      viewOf(
        info({
          dials: info().dials!.map((d) => (d.id === 'perTermMs' ? { ...d, value: 700 } : d)),
        })
      )
    )
    expect(last.button('dial-plus', 'perTermMs').disabled).toBe(true)
  })

  describe('the switch', () => {
    it('on by the app: checked, the box with its heading, the name filled', () => {
      const p = draw(
        viewOf(info({ finding: { on: true, heading: HEADING, text: TEXTS.never, after } }))
      )
      const sw = p.switchEl()
      expect(sw.getAttribute('role')).toBe('switch')
      expect(sw.getAttribute('aria-checked')).toBe('true')
      expect(sw.getAttribute('aria-labelledby')).toBeTruthy()
      expect(p.box()).toEqual({
        heading: HEADING,
        text: "Robin hasn't done Flash yet. Flash will start easy and climb until it finds the level.",
      })
      expect(p.line()).toBeNull()
      expect(p.container.textContent).not.toContain('<Name>')
    })

    it('on by hand: the box says so', () => {
      const p = draw(
        viewOf(info({ finding: { on: true, heading: HEADING, text: TEXTS.byGrownUp, after } }))
      )
      expect(p.box()).toEqual({
        heading: HEADING,
        text: 'You turned this on. Flash will start at the level below and move after every answer until it fits Robin.',
      })
    })

    it('off by hand: one grey line', () => {
      const p = draw(viewOf(info({ finding: { on: false, text: TEXTS.off, after } })))
      expect(p.switchEl().getAttribute('aria-checked')).toBe('false')
      expect(p.box()).toBeNull()
      expect(p.line()).toBe(TEXTS.off)
    })

    it('off and found: the found line, the day written by the panel', () => {
      const p = draw(viewOf(info()))
      expect(p.switchEl().getAttribute('aria-checked')).toBe('false')
      expect(p.line()).toMatch(/^Found on \d{1,2} December\. It moves a step at a time by itself\.$/)
    })

    it('no name: "Your child" at a sentence start, "your child" inside one (F8)', () => {
      const p = draw(
        viewOf(info({ finding: { on: true, heading: HEADING, text: TEXTS.never, after } })),
        { parts: [] },
        T1,
        { id: 'kid-1' }
      )
      expect(p.box()?.text).toBe(
        "Your child hasn't done Flash yet. Flash will start easy and climb until it finds the level."
      )
      expect(fillName(TEXTS.byHand, undefined)).toBe(
        'The level was changed by hand. Flash will start there and move after every answer until it fits your child.'
      )
      expect(fillName('Off. <Name> chose.', undefined)).toBe('Off. Your child chose.')
    })

    it('without finding, no switch row', () => {
      const p = draw(viewOf(info({ finding: undefined })))
      expect(p.q('[data-element="finding-row"]')).toBeNull()
      expect(rows(p.container)[1]).toBe('label:Level')
    })
  })

  describe('a tap', () => {
    it('writes every dial under settings.dials', () => {
      const p = draw(viewOf(info()))
      fireEvent.click(p.button('dial-plus', 'numbers'))
      expect(p.plan.setSettings).toHaveBeenCalledWith('arithmetic:flash', {
        dials: { numbers: 5, perTermMs: 1500, sums: 2, at: T1 },
      })
    })

    it('on SECONDS EACH, minus is the shorter time', () => {
      const p = draw(viewOf(info()))
      fireEvent.click(p.button('dial-minus', 'perTermMs'))
      expect(p.plan.setSettings).toHaveBeenCalledWith('arithmetic:flash', {
        dials: { numbers: 4, perTermMs: 2000, sums: 2, at: T1 },
      })
    })

    it('is echoed at once: the tapped values and after.change', () => {
      const p = draw(viewOf(info(), { dials: { numbers: 5, perTermMs: 1500, sums: 2, at: T1 } }))
      expect(p.values()).toEqual(['5', '1.5', '7 + 8'])
      expect(p.switchEl().getAttribute('aria-checked')).toBe('true')
      expect(p.box()).toEqual({
        heading: HEADING,
        text: 'The level was changed by hand. Flash will start there and move after every answer until it fits Robin.',
      })
    })

    it('the next tap starts from the echoed values', () => {
      const p = draw(
        viewOf(info(), { dials: { numbers: 5, perTermMs: 1500, sums: 2, at: T1 } }),
        {
          parts: [],
        },
        T2
      )
      fireEvent.click(p.button('dial-plus', 'sums'))
      expect(p.plan.setSettings).toHaveBeenCalledWith('arithmetic:flash', {
        dials: { numbers: 5, perTermMs: 1500, sums: 3, at: T2 },
      })
    })

    it("returns to the server's level once the save's refetch answers the tap", () => {
      const tapped = { dials: { numbers: 5, perTermMs: 1500, sums: 2, at: T1 } }
      // Before the save: the server's level still the old one, the tap echoed
      const p = draw(viewOf(info(), tapped))
      expect(p.values()).toEqual(['5', '1.5', '7 + 8'])
      expect(p.box()?.text).toContain('changed by hand')
      // The refetch answers: the tapped dials, finding on for the hand change
      const answered = info({
        dials: dialsAt({ numbers: 5 }),
        finding: { ...after.change, after },
      })
      p.rerender(panelOf(p.plan, viewOf(answered, tapped)))
      expect(p.values()).toEqual(['5', '1.5', '7 + 8'])
      // From then on the server's level is shown, whatever it says
      const later = info({ finding: { on: true, heading: HEADING, text: 'From the server.', after } })
      p.rerender(panelOf(p.plan, viewOf(later, tapped)))
      expect(p.values()).toEqual(['4', '1.5', '7 + 8'])
      expect(p.box()?.text).toBe('From the server.')
    })

    describe('a tap repeating what is stored is echoed all the same (F1)', () => {
      const LONG_AGO = '2026-10-01T09:00:00.000Z'
      const opened = (settings: object): PracticePlan =>
        ({
          parts: [{ kind: 'arithmetic', presentation: 'flash', share: 1, gameAfter: true, settings }],
        }) as PracticePlan

      it('the switch stored on long ago, the level found since: turned on again', () => {
        const p = draw(
          viewOf(info(), { finding: { on: true, at: T1 } }),
          opened({ finding: { on: true, at: LONG_AGO } })
        )
        expect(p.switchEl().getAttribute('aria-checked')).toBe('true')
        expect(p.box()?.text).toContain('You turned this on.')
      })

      it('the switch stored off, a gap turned finding on: turned off again', () => {
        const gap = info({
          finding: { on: true, heading: HEADING, text: 'It has been 3 weeks.', after },
        })
        const p = draw(
          viewOf(gap, { finding: { on: false, at: T1 } }),
          opened({ finding: { on: false, at: LONG_AGO } })
        )
        expect(p.switchEl().getAttribute('aria-checked')).toBe('false')
        expect(p.line()).toBe(TEXTS.off)
      })

      it('the dials stepped back to an old hand-set level', () => {
        const OLD = { numbers: 5, perTermMs: 1500, sums: 2 }
        const p = draw(
          viewOf(info(), { dials: { ...OLD, at: T1 } }),
          opened({ dials: { ...OLD, at: LONG_AGO } })
        )
        expect(p.values()).toEqual(['5', '1.5', '7 + 8'])
        expect(p.box()?.text).toContain('changed by hand')
      })

      it('the settings the visit opened with, untouched: the server’s level', () => {
        const OLD = { numbers: 5, perTermMs: 1500, sums: 2 }
        const p = draw(
          viewOf(info(), { dials: { ...OLD, at: LONG_AGO } }),
          opened({ dials: { ...OLD, at: LONG_AGO } })
        )
        expect(p.values()).toEqual(['4', '1.5', '7 + 8'])
        expect(p.line()).toMatch(/^Found on/)
      })
    })
  })

  describe('the switch, tapped', () => {
    it('writes settings.finding', () => {
      const p = draw(viewOf(info()))
      fireEvent.click(p.switchEl())
      expect(p.plan.setSettings).toHaveBeenCalledWith('arithmetic:flash', {
        finding: { on: true, at: T1 },
      })
    })

    it('echoes after.switchOn and after.switchOff', () => {
      const on = draw(viewOf(info(), { finding: { on: true, at: T1 } }))
      expect(on.switchEl().getAttribute('aria-checked')).toBe('true')
      expect(on.box()?.text).toBe(
        'You turned this on. Flash will start at the level below and move after every answer until it fits Robin.'
      )
      const off = draw(
        viewOf(info({ finding: { on: true, heading: HEADING, text: TEXTS.never, after } }), {
          finding: { on: false, at: T1 },
        })
      )
      expect(off.switchEl().getAttribute('aria-checked')).toBe('false')
      expect(off.line()).toBe(TEXTS.off)
    })

    it('the later of a dial tap and a switch tap decides the words', () => {
      const dials = { numbers: 5, perTermMs: 1500, sums: 2 }
      const switchLast = draw(
        viewOf(info(), { dials: { ...dials, at: T1 }, finding: { on: false, at: T2 } })
      )
      expect(switchLast.line()).toBe(TEXTS.off)
      expect(switchLast.values()).toEqual(['5', '1.5', '7 + 8'])
      const dialLast = draw(
        viewOf(info(), { dials: { ...dials, at: T2 }, finding: { on: false, at: T1 } })
      )
      expect(dialLast.box()?.text).toContain('changed by hand')
    })
  })

  it('a level without dials draws the old panel', () => {
    const p = draw(viewOf({ level: 2, of: 6, label: '2 columns' }))
    expect(p.q('[data-element="dials-panel"]')).toBeNull()
    expect(p.q('[data-element="level-panel"]')).not.toBeNull()
    expect(p.q('[data-action="level-harder"]')).not.toBeNull()
  })
})

describe('the day in a text is the viewer’s (F5)', () => {
  // 7:30 in the evening of 6 December in Chicago is 7 December in UTC
  const text = 'Found on <Day:2026-12-07T01:30:00.000Z>. It moves a step at a time by itself.'

  it('in UTC: 7 December', () => {
    expect(fillName(text, 'Robin', 'UTC')).toBe(
      'Found on 7 December. It moves a step at a time by itself.'
    )
  })

  it('in America/Chicago: 6 December', () => {
    expect(fillName(text, 'Robin', 'America/Chicago')).toBe(
      'Found on 6 December. It moves a step at a time by itself.'
    )
  })

  it('in the viewer’s own zone when none is named: no token left', () => {
    expect(fillName(text, 'Robin')).toMatch(/^Found on [67] December\./)
  })
})
