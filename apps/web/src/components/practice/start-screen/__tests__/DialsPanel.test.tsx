/**
 * A level made of several dials on the start screen (A47): the switch with
 * its box or line, `LEVEL` and one stepper row per dial, the why-line; a tap
 * writes every dial (or the switch) on the plan part and is echoed at once
 * until the server's plan carries it; a level without dials keeps the old
 * panel.
 */
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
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
  found: 'Found on 5 December. It moves a step at a time by itself.',
}

const after: LevelFinding['after'] = {
  change: { on: true, heading: HEADING, text: TEXTS.byHand },
  switchOn: { on: true, heading: HEADING, text: TEXTS.byGrownUp },
  switchOff: { on: false, text: TEXTS.off },
}

const opts = (labels: string[], values: number[], offered = labels.map(() => true)) =>
  labels.map((label, i) => ({ value: values[i], label, offered: offered[i] }))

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
          [true, true, true, true, false, false]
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

function draw(view: PartView, initialPlan: PracticePlan = { parts: [] }, at = T1) {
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
      kid={{ id: 'kid-1', name: 'Robin' }}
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
    const p = draw(viewOf(info({ dialsWhy: 'More than 5 numbers need harder sums.' })))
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
    expect(p.values()).toEqual(['4', '1.5', '7 + 8'])
    expect(p.q('[data-element="dials-why"]')!.textContent).toBe(
      'More than 5 numbers need harder sums.'
    )
    // No ladder: no "Level n of m", no Easier or Harder, no fixed note
    expect(p.q('[data-element="level-panel"]')).toBeNull()
    expect(p.container.textContent).not.toContain('Level 4 of 9')
    expect(p.container.textContent).not.toContain('Moves up by itself')
  })

  it('draws no why-line without dialsWhy', () => {
    expect(draw(viewOf(info())).q('[data-element="dials-why"]')).toBeNull()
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

    it('off and found: the found line', () => {
      const p = draw(viewOf(info()))
      expect(p.switchEl().getAttribute('aria-checked')).toBe('false')
      expect(p.line()).toBe(TEXTS.found)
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

    it("gives way to the server's level once its plan carries the same dials", () => {
      const tapped = { dials: { numbers: 5, perTermMs: 1500, sums: 2, at: T1 } }
      const saved: PracticePlan = {
        parts: [
          {
            kind: 'arithmetic',
            presentation: 'flash',
            share: 1,
            gameAfter: true,
            settings: { dials: { numbers: 5, perTermMs: 1500, sums: 2, at: 'server-stamp' } },
          },
        ],
      } as PracticePlan
      const server = info({
        dials: info().dials!.map((d) => (d.id === 'numbers' ? { ...d, value: 5 } : d)),
        finding: { on: true, heading: HEADING, text: 'From the server.', after },
      })
      const p = draw(viewOf(server, tapped), saved)
      expect(p.values()).toEqual(['5', '1.5', '7 + 8'])
      expect(p.box()?.text).toBe('From the server.')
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
