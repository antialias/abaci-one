/**
 * The dots read every part through the kind registry (practice-kinds K5b):
 * one dot per item of the part's kind (`items()`, position = index), labels
 * from the presentation's `compact` names, the purpose tooltip from the
 * browser registry. An arithmetic part looks exactly as before; a part of a
 * kind this image does not know draws no dots and names itself by its id
 * with ⭐.
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { ProblemSlot, SessionPart, SlotResult } from '@/db/schema/session-plans'
import { partItemDotsOf, partOverviewOf } from '@/lib/curriculum/parts/browser-registry'
import { partItemsOf } from '@/lib/curriculum/parts/registry'
import { SessionProgressIndicator } from '../SessionProgressIndicator'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: vi.fn() }),
}))
vi.mock('../../../../styled-system/css', () => ({ css: vi.fn(() => 'mocked-css-class') }))
vi.mock('../../ui/Tooltip', () => ({
  Tooltip: ({ children, content }: { children: React.ReactNode; content: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': 'tooltip-wrapper' }, [
      React.createElement('div', { key: 'c' }, children),
      React.createElement('div', { key: 'tip', 'data-testid': 'tooltip-content' }, content),
    ]),
  TooltipProvider: ({ children }: { children: React.ReactNode }) => children,
}))

function slot(id: string, overrides: Partial<ProblemSlot> = {}): ProblemSlot {
  return { slotId: id, index: 0, purpose: 'focus', constraints: {}, ...overrides }
}

function part(
  partNumber: number,
  type: SessionPart['type'],
  slots: ProblemSlot[],
  overrides: Partial<SessionPart> = {}
): SessionPart {
  return {
    partNumber,
    type,
    format: 'vertical',
    useAbacus: type === 'abacus',
    slots,
    estimatedMinutes: 5,
    ...overrides,
  }
}

function result(partNumber: number, slotIndex: number, isCorrect: boolean): SlotResult {
  return {
    slotId: `p${partNumber}s${slotIndex}`,
    partNumber,
    slotIndex,
    problem: { terms: [1, 2], answer: 3, skillsRequired: [] },
    studentAnswer: isCorrect ? 3 : 4,
    isCorrect,
    responseTimeMs: 2000,
    skillsExercised: [],
    usedOnScreenAbacus: false,
    timestamp: new Date(0),
    hadHelp: false,
    incorrectAttempts: 0,
  }
}

const parts: SessionPart[] = [
  part(1, 'abacus', [
    slot('p1s0', {
      purpose: 'reinforce',
      constraints: {
        // a single targeted skill, as the planner writes a targeted reinforce
        targetSkills: {
          basic: { '+3': true },
        } as unknown as ProblemSlot['constraints']['targetSkills'],
        termCount: { min: 2, max: 3 },
      },
    }),
    slot('p1s1'),
  ]),
  part(2, 'visualization', [slot('p2s0'), slot('p2s1', { purpose: 'review' }), slot('p2s2')]),
  part(3, 'linear', [slot('p3s0', { purpose: 'challenge' })]),
]

/** A part of a kind no registry knows (written by a newer image) */
const unknownPart = {
  partNumber: 4,
  kind: 'read-abacus',
  presentation: 'read_beads',
  estimatedMinutes: 0,
} as unknown as SessionPart

function tooltipTexts(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[data-element="part-tooltip"]')].map(
    (el) => el.textContent ?? ''
  )
}

describe('dots from the kind registry', () => {
  it('draws one dot per item, in items() order, with today index attributes', () => {
    const { container } = render(
      <SessionProgressIndicator
        parts={parts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode
        isDark={false}
      />
    )
    const sections = container.querySelectorAll('[data-element="expanded-section"]')
    expect(sections).toHaveLength(3)
    parts.forEach((p, i) => {
      const dots = sections[i].querySelectorAll('button[data-slot-index]')
      expect(dots).toHaveLength(partItemsOf(p).length)
      expect([...dots].map((d) => d.getAttribute('data-slot-index'))).toEqual(
        partItemsOf(p).map((_, index) => String(index))
      )
    })
    expect(
      [...container.querySelectorAll('button[data-linear-index]')].map((d) => d.textContent)
    ).toEqual(['1', '2', '3', '4', '5', '6'])
    expect([...sections].map((s) => s.getAttribute('data-part-type'))).toEqual([
      'abacus',
      'visualization',
      'linear',
    ])
  })

  it('names each part as before: compact labels and emoji, counts, purposes', () => {
    const { container } = render(
      <SessionProgressIndicator
        parts={parts}
        results={[result(1, 0, true)]}
        currentPartIndex={0}
        currentSlotIndex={1}
        isBrowseMode
        isDark={false}
      />
    )
    expect(tooltipTexts(container)).toEqual([
      '🧮 Abacus — 2 problems, ~5 min🎯×1  💪×11 of 2 completed',
      '🧠 Visual — 3 problems, ~5 min🎯×2  🔄×10 of 3 completed',
      '📝 Mental — 1 problems, ~5 min⭐×10 of 1 completed',
    ])
  })

  it('keeps the dot tooltip: purpose, problem number, target skill, terms, verdict', () => {
    const { container } = render(
      <SessionProgressIndicator
        parts={parts}
        results={[result(1, 0, true)]}
        currentPartIndex={0}
        currentSlotIndex={1}
        isBrowseMode={false}
        isDark={false}
      />
    )
    const first = container.querySelector('[data-element="slot-tooltip"]')
    expect(first?.textContent).toBe(
      '💪 Reinforce — Problem 1Targeting: add 3Terms: 2–3✓ Correct — 2.0s'
    )
  })

  it('matches results by part number and item position, and redoes by item id', () => {
    const onRedoProblem = vi.fn()
    const { container } = render(
      <SessionProgressIndicator
        parts={parts}
        results={[result(2, 1, false)]}
        currentPartIndex={1}
        currentSlotIndex={2}
        isBrowseMode={false}
        isDark={false}
        onRedoProblem={onRedoProblem}
      />
    )
    const dot = container.querySelector('button[data-linear-index="3"]') as HTMLElement
    expect(dot).toHaveAttribute('data-status', 'incorrect')
    fireEvent.click(dot)
    expect(onRedoProblem).toHaveBeenCalledWith(
      expect.objectContaining({ linearIndex: 3, partIndex: 1, itemId: 'p2s1' })
    )
  })

  it('a part of an unknown kind: no dots, its id and ⭐, no crash', () => {
    const { container } = render(
      <SessionProgressIndicator
        parts={[parts[0], unknownPart]}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
      />
    )
    const collapsed = container.querySelector('[data-element="collapsed-section"]')
    expect(collapsed).toHaveAttribute('data-part-type', 'read_beads')
    expect(within(collapsed as HTMLElement).getByText('⭐')).toBeInTheDocument()
    expect(within(collapsed as HTMLElement).getByText('0')).toBeInTheDocument()
    expect(tooltipTexts(container)[1]).toBe('⭐ read_beads — 0 problems0 of 0 completed')
    expect(container.querySelectorAll('button[data-slot-index]')).toHaveLength(2)

    render(
      <SessionProgressIndicator
        parts={[unknownPart]}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode
        isDark={false}
      />
    )
    expect(screen.getAllByText('⭐').length).toBeGreaterThan(0)
  })
})

describe('browser registry: dots and overviews', () => {
  it("arithmetic's dots carry each slot's purpose, target and terms, in item order", () => {
    expect(partItemDotsOf(parts[0])).toEqual([
      {
        itemId: 'p1s0',
        purpose: 'reinforce',
        targetSkillName: 'add 3',
        termCount: { min: 2, max: 3 },
      },
      { itemId: 'p1s1', purpose: 'focus', targetSkillName: null },
    ])
  })

  it('an unknown kind has no dots and an empty overview', () => {
    expect(partItemDotsOf(unknownPart)).toEqual([])
    expect(partOverviewOf(unknownPart)).toEqual({ purposeCounts: {} })
  })

  it("arithmetic's overview counts purposes", () => {
    expect(partOverviewOf(parts[1]).purposeCounts).toEqual({
      focus: 2,
      reinforce: 0,
      review: 1,
      challenge: 0,
    })
  })
})
