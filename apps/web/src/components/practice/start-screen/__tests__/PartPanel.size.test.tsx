/**
 * Number size on the start screen (N6, N9.3): each state the size ladder
 * answers for Abacus, Visualize and Linear reaches the part's panel. The
 * level info is the server's own (`sizePlanOf` over planted inputs, as
 * `/offers` hands it on), drawn by the real `PartPanel` and `LevelPanel`:
 * the label, the note under it, and Harder stopped at the cap. A part
 * without a note or a cap draws its panel as before.
 */
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import type { LevelInfo } from '@/lib/curriculum/parts/kind'
import type { KindOffer } from '@/lib/curriculum/plan/offers'
import type { PartView } from '../plan-view'
import type { PlanDraft } from '../usePlanDraft'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({ db: {}, schema: {} }))
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
// The kind's own settings panel is not under test here
vi.mock('@/lib/curriculum/parts/browser-registry', () => ({ settingsPanelOf: () => null }))

const { PartPanel } = await import('../PartPanel')
const { sizeContextOf, sizePlanOf } = await import('@/lib/curriculum/parts/arithmetic/size/planner')
const { DEFAULT_SIZE_CONFIG } = await import('@/lib/curriculum/parts/arithmetic/size/entry')

type Presentation = 'abacus' | 'visualization' | 'linear'

const SOLID = ['basic.directAddition', 'basic.heavenBead']
const AT = '2026-11-01T00:00:00.000Z'

/** `count` first tries of `terms` numbers in a presentation, the first `right` right */
function tries(presentation: Presentation, count: number, right: number, terms = 5) {
  return Array.from({ length: count }, (_, i) => ({
    presentation,
    isCorrect: i < right,
    kind: 'first',
    problem: {
      terms: Array.from({ length: terms }, () => 1),
      answer: terms,
      skillsRequired: [],
    },
  }))
}

const longRight = (['abacus', 'visualization', 'linear'] as const).flatMap((p) => tries(p, 10, 10))

/** The size ladder's answer for one presentation, as the server's `level()` gives it */
function infoOf(
  presentation: Presentation,
  opts: {
    solid?: string[]
    history?: ReturnType<typeof tries> | null
    rods?: number
    settings?: unknown
    abacusSettings?: unknown
  } = {}
): LevelInfo {
  const size = sizeContextOf({
    config: DEFAULT_SIZE_CONFIG,
    rods: opts.rods ?? 4,
    rows: [],
    explanation: {
      readyBeforeVetoSkillIds: new Set(opts.solid ?? SOLID),
      frontier: { name: 'Five complements', solidCount: 2, total: 8 } as never,
    },
    skillMastery: SOLID.map((skillId) => ({ skillId, practiceLevel: 'visual' as const })),
    linearReadySkillIds: null,
    history: (opts.history === undefined ? longRight : opts.history) as never,
    ...(opts.abacusSettings === undefined ? {} : { abacusSettings: opts.abacusSettings }),
  })
  return sizePlanOf(size, presentation, opts.settings).info
}

const NAMES: Record<Presentation, string> = {
  abacus: 'Abacus',
  visualization: 'Visualize',
  linear: 'Linear',
}

function viewOf(presentation: Presentation, level: LevelInfo | null, settings?: unknown): PartView {
  const key = `arithmetic:${presentation}`
  return {
    key,
    part: {
      kind: 'arithmetic',
      presentation,
      share: 1,
      gameAfter: true,
      ...(settings === undefined ? {} : { settings }),
    },
    offer: { key, sentence: '', level } as unknown as KindOffer,
    name: NAMES[presentation],
    emoji: '🧮',
    minutes: 5,
    sitsOut: null,
  }
}

function draw(view: PartView, initialPlan: PracticePlan = { parts: [] }) {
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
    />
  )
  const q = (selector: string) => r.container.querySelector<HTMLElement>(selector)
  return {
    plan,
    label: q('[data-element="level-label"]')?.textContent,
    heading: q('[data-element="level-panel"] [data-element="panel-label"]')?.textContent,
    note: q('[data-element="level-cap-note"]')?.textContent ?? null,
    fixedLine: q('[data-element="level-note"]')?.textContent ?? null,
    harder: q('[data-action="level-harder"]') as HTMLButtonElement | null,
    easier: q('[data-action="level-easier"]') as HTMLButtonElement | null,
  }
}

describe('number size on the start screen (N6)', () => {
  it('stretching (C86): level 1 of 2, the note, Harder open', () => {
    const panel = draw(viewOf('abacus', infoOf('abacus')))
    expect(panel.heading).toBe('Level 1 of 2')
    expect(panel.label).toBe('2-digit numbers')
    expect(panel.note).toBe(
      'Every fifth problem or so reaches into 3-digit numbers. Nine right out of ten makes that the usual size.'
    )
    expect(panel.harder!.disabled).toBe(false)
    expect(panel.easier!.disabled).toBe(true)
  })

  it.each([
    'abacus',
    'visualization',
    'linear',
  ] as const)('no solid skills on %s: C87 on Abacus, behind Abacus (C91) on Visualize and Linear', (presentation) => {
    const panel = draw(viewOf(presentation, infoOf(presentation, { solid: [] })))
    expect(panel.note).toBe(
      presentation === 'abacus'
        ? 'Wider numbers open when Five complements are practiced and mastered. 2 of 8 there.'
        : `${NAMES[presentation]} goes wider once Abacus has.`
    )
  })

  it('not ready by length (C88a, C88b)', () => {
    expect(draw(viewOf('abacus', infoOf('abacus', { history: tries('abacus', 6, 6) }))).note).toBe(
      'Wider numbers open once problems of five or more numbers go well. 6 of 10 so far.'
    )
    expect(draw(viewOf('abacus', infoOf('abacus', { history: tries('abacus', 10, 8) }))).note).toBe(
      'Wider numbers open once problems of five or more numbers go well. 8 of the last 10 right; 9 needed.'
    )
  })

  // The start screen never meets this state (`/offers` always reads the
  // history); it covers `sizePlanOf`'s answer for a session load's classic mode
  it("sizePlanOf's note for a history read as classic mode (C88c)", () => {
    expect(draw(viewOf('abacus', infoOf('abacus', { history: null }))).note).toBe(
      'Wider numbers come in only when practice is picked from recent answers, and this practice is not.'
    )
  })

  it('at the top (C89): level 2 of 2, Harder closed', () => {
    const nudge = { level: { level: 2, at: AT } }
    const info = infoOf('abacus', { settings: nudge })
    // The kid's own level as `/offers` read it (the nudge saved before this visit)
    const panel = draw(viewOf('abacus', info, nudge), {
      parts: [
        { kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: true, settings: nudge },
      ],
    })
    expect(panel.heading).toBe('Level 2 of 2')
    expect(panel.label).toBe('3-digit numbers')
    expect(panel.note).toBe('The widest numbers this practice has.')
    expect(panel.harder!.disabled).toBe(true)
  })

  it('rods (C90): held at level 1, Harder closed at the cap', () => {
    const panel = draw(viewOf('abacus', infoOf('abacus', { rods: 3 })))
    expect(panel.note).toMatch(
      /^Numbers wider than 2 digits need an abacus with more than 3 rods\. The abacus is set to 3 rods/
    )
    expect(panel.heading).toBe('Level 1 of 2')
    expect(panel.harder!.disabled).toBe(true)
  })

  it.each([
    'visualization',
    'linear',
  ] as const)('behind Abacus (C91) on %s: Harder closed at the cap', (presentation) => {
    const panel = draw(viewOf(presentation, infoOf(presentation)))
    expect(panel.note).toBe(`${NAMES[presentation]} goes wider once Abacus has.`)
    expect(panel.harder!.disabled).toBe(true)
  })

  it('Harder stores the next level; a level nudged in this visit shows no note', () => {
    const info = infoOf('abacus')
    const { plan, harder } = draw(viewOf('abacus', info))
    fireEvent.click(harder!)
    expect(plan.setSettings).toHaveBeenCalledWith('arithmetic:abacus', {
      level: { level: 2, at: expect.any(String) },
    })
    // The same part after the tap: its label from the kind's list, no stale line
    const nudged = draw(viewOf('abacus', info, { level: { level: 2, at: AT } }))
    expect(nudged.heading).toBe('Level 2 of 2')
    expect(nudged.label).toBe('3-digit numbers')
    expect(nudged.note).toBeNull()
  })

  it('a note replaces the fixed line; a level without one keeps it', () => {
    const noted = draw(viewOf('abacus', infoOf('abacus')))
    expect(noted.note).not.toBeNull()
    expect(noted.fixedLine).toBeNull()
    const plain = draw(viewOf('abacus', { level: 2, of: 6, label: '2 columns' }))
    expect(plain.note).toBeNull()
    expect(plain.fixedLine).toBe('Moves up by itself after 9 right out of 10.')
  })

  it('Harder on Linear stores the nudge beside its abacus choice', () => {
    const abacusAt2 = { level: { level: 2, at: AT } }
    const info = infoOf('linear', { abacusSettings: abacusAt2 })
    expect(info.max ?? info.of).toBe(2)
    const { plan, harder } = draw(viewOf('linear', info))
    fireEvent.click(harder!)
    expect(plan.setSettings).toHaveBeenCalledWith('arithmetic:linear', {
      abacus: 'automatic',
      level: { level: 2, at: expect.any(String) },
    })
  })

  it("Visualize set to 2, then Abacus eased to 1: the server's level 1 and its note, not 3-digit", () => {
    const before: PracticePlan = {
      parts: [
        {
          kind: 'arithmetic',
          presentation: 'abacus',
          share: 1,
          gameAfter: true,
          settings: { level: { level: 2, at: AT } },
        },
        { kind: 'arithmetic', presentation: 'visualization', share: 1, gameAfter: true },
      ],
    }
    // Visualize's Harder in this visit, with Abacus at 2: level 2 is open
    const vizAt2 = { level: { level: 2, at: '2026-11-30T10:00:00.000Z' } }
    const open = infoOf('visualization', {
      abacusSettings: { level: { level: 2, at: AT } },
      settings: vizAt2,
    })
    expect(open.max ?? open.of).toBe(2)
    // Then Abacus eased to 1: the refetched offer holds Visualize at 1
    const held = infoOf('visualization', {
      abacusSettings: { level: { level: 1, at: '2026-11-30T10:01:00.000Z' } },
      settings: vizAt2,
    })
    const panel = draw(viewOf('visualization', held, vizAt2), before)
    expect(panel.heading).toBe('Level 1 of 2')
    expect(panel.label).toBe('2-digit numbers')
    expect(panel.note).toBe('Visualize goes wider once Abacus has.')
    expect(panel.harder!.disabled).toBe(true)
  })

  it('flag off (no level): no level panel; a level without a note or a cap is as before', () => {
    const off = draw(viewOf('abacus', null))
    expect(off.heading).toBeUndefined()
    expect(off.harder).toBeNull()
    const plain = draw(viewOf('abacus', { level: 2, of: 6, label: '2 columns' }))
    expect(plain.heading).toBe('Level 2 of 6')
    expect(plain.note).toBeNull()
    expect(plain.harder!.disabled).toBe(false)
  })
})
