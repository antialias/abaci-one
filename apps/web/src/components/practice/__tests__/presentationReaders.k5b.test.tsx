/**
 * Practice-kinds K5b: the plan overview, the pause and continue screens, the
 * summary hero's chips, the timing HUD and the part colors name a part by its
 * presentation through the registry (`partPresentationLabelOf` /
 * `presentationLabelOf`), no longer by a switch on arithmetic's three ids.
 * Arithmetic's names are unchanged; a presentation no registry knows is its
 * id with ⭐, and nothing crashes.
 */

import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SessionPart, SessionPlan } from '@/db/schema/session-plans'
import type { SessionReport } from '@/lib/curriculum/session-report'
import { summarizeSessionReport } from '@/lib/curriculum/session-report'
import {
  pausedTenProblemSession,
  pausedTenProblemSessionReport,
  tenProblemSessionReport,
} from '@/test/fixtures/session-report'
import { ContinueSessionCard } from '../ContinueSessionCard'
import { SessionHero } from '../SessionHero'
import { SessionPausedModal } from '../SessionPausedModal'
import { SessionPlanOverview } from '../SessionPlanOverview'
import { getPartTypeColors } from '../styles/practiceTheme'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: vi.fn() }),
}))
vi.mock('../../../../styled-system/css', () => ({ css: vi.fn(() => 'mocked-css-class') }))

const hooks = vi.hoisted(() => ({ report: undefined as SessionReport | undefined }))
vi.mock('@/hooks/useUserId', () => ({ useUserId: () => ({ data: 'viewer-1' }) }))
vi.mock('@/hooks/useSessionReport', () => ({
  useSessionReport: () => ({ data: hooks.report }),
}))

function arithmeticPart(partNumber: number, type: string, count: number): SessionPart {
  return {
    partNumber,
    type,
    format: 'vertical',
    useAbacus: type === 'abacus',
    slots: Array.from({ length: count }, (_, i) => ({
      slotId: `p${partNumber}s${i}`,
      index: i,
      purpose: 'focus' as const,
      constraints: {},
    })),
    estimatedMinutes: 0,
  }
}

const unknownPart = {
  partNumber: 4,
  kind: 'read-abacus',
  presentation: 'read_beads',
  estimatedMinutes: 0,
} as unknown as SessionPart

const plainText = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

describe('SessionPlanOverview names parts by presentation', () => {
  it('shows the compact names of arithmetic, and an unknown kind as its id with ⭐', () => {
    const parts = [
      arithmeticPart(1, 'abacus', 2),
      arithmeticPart(2, 'visualization', 3),
      arithmeticPart(3, 'linear', 1),
      unknownPart,
    ]
    const { container } = render(<SessionPlanOverview parts={parts} isDark={false} />)
    expect(plainText(container.querySelector('[data-action="toggle-session-plan"]'))).toBe(
      '📋Session Plan: 🧮 Abacus (2) → 🧠 Visual (3) → 📝 Mental (1) → ⭐ read_beads (0) — 6 problems▼'
    )
  })
})

describe('the pause screens name the part in the `pause` style', () => {
  const cases: Array<[string, string]> = [
    ['abacus', '🧮 Use Abacus'],
    ['visualization', '🧠 Mental Math (Visualization)'],
    ['linear', '📝 Linear Math'],
    ['flash', '⭐ flash'],
  ]

  function withType(plan: SessionPlan, type: string): SessionPlan {
    return { ...plan, parts: plan.parts.map((p) => ({ ...p, type })) }
  }

  for (const [type, shown] of cases) {
    it(`ContinueSessionCard: ${type} → "${shown}"`, () => {
      const plan = withType(pausedTenProblemSession().plan, type)
      const { container } = render(
        <ContinueSessionCard
          studentName="Fern"
          studentEmoji="🦊"
          studentColor="#fff"
          session={plan}
          report={summarizeSessionReport(pausedTenProblemSessionReport())}
          onContinue={vi.fn()}
          onStartFresh={vi.fn()}
        />
      )
      expect(container.textContent).toContain(`${shown.split(' ')[0]} Part `)
      expect(container.textContent).toContain(`: ${shown.slice(shown.indexOf(' ') + 1)}`)
    })

    it(`SessionPausedModal: ${type} → "${shown}"`, () => {
      hooks.report = pausedTenProblemSessionReport()
      const plan = withType(pausedTenProblemSession().plan, type)
      const { getByText } = render(
        <SessionPausedModal
          isOpen
          student={{ name: 'Fern', emoji: '🦊', color: '#fff' }}
          session={plan}
          onResume={vi.fn()}
          onEndSession={vi.fn()}
        />
      )
      expect(getByText(shown)).toBeInTheDocument()
    })
  }
})

describe('SessionHero chips', () => {
  it('keep the practice-type copy and order for arithmetic, and name an unknown kind by id', () => {
    const report = tenProblemSessionReport()
    const strange: SessionReport = {
      ...report,
      parts: [
        ...report.parts,
        {
          ...report.parts[0],
          partNumber: 9,
          kind: 'read-abacus',
          type: null,
          presentation: 'read_beads',
        },
      ],
    }
    const chipsOf = (r: SessionReport) => {
      const { container, unmount } = render(
        <SessionHero report={r} studentName="Fern" previousAccuracy={null} isDark={false} />
      )
      const chips = [...container.querySelectorAll('[data-element="practice-types"] > span')].map(
        (el) => plainText(el)
      )
      unmount()
      return chips
    }
    const arithmeticChips = chipsOf(report)
    expect(arithmeticChips.length).toBeGreaterThan(0)
    for (const chip of arithmeticChips) {
      expect(['🧮Use Abacus', '🧠Visualize', '📝Linear']).toContain(chip)
    }
    expect(chipsOf(strange)).toEqual([...arithmeticChips, '⭐read_beads'])
  })
})

describe('getPartTypeColors', () => {
  it('keys colors by presentation id, with a default for any other', () => {
    expect(getPartTypeColors('abacus', false)).not.toEqual(getPartTypeColors('linear', false))
    expect(getPartTypeColors('read_beads', false)).toEqual(getPartTypeColors('flash', false))
  })
})
