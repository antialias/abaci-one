/**
 * The summary card (A47, picture 3): its words, finished and not, with a
 * kid's name and without; a missed mark grey and a right one green, and no
 * red anywhere (the owner's rule).
 */
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FlashFindingCard } from '../browser/FlashFindingCard'
import type { FlashFindingSummary } from '../summary'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))

const OWNER = [true, true, true, false, true, false, true, false]

const found: FlashFindingSummary = {
  finished: true,
  marks: OWNER.map((right) => ({ right })),
  spanMs: 90_000,
  dials: [
    {
      id: 'numbers',
      label: 'NUMBERS',
      value: 4,
      valueLabel: '4',
      note: { kind: 'missed-at', label: '5' },
    },
    {
      id: 'perTermMs',
      label: 'SECONDS EACH',
      value: 1500,
      valueLabel: '1.5',
      note: { kind: 'missed-at', label: '1' },
    },
    {
      id: 'sums',
      label: 'SUMS LIKE',
      value: 2,
      valueLabel: '7 + 8',
      note: { kind: 'missed-at', label: '23 + 50' },
    },
  ],
  reason: 'first',
}

const finding: FlashFindingSummary = {
  ...found,
  finished: false,
  marks: OWNER.slice(0, 5).map((right) => ({ right })),
  spanMs: 50_000,
  dials: [
    found.dials[0],
    { ...found.dials[1], note: { kind: 'so-far' } },
    { ...found.dials[2], value: 1, valueLabel: '3 + 5', note: { kind: 'so-far' } },
  ],
  reason: 'gave-up',
}

const text = (root: HTMLElement, el: string) =>
  Array.from(root.querySelectorAll(`[data-element="${el}"]`)).map((e) => e.textContent)

describe('FlashFindingCard', () => {
  it("the picture's card, word for word", () => {
    const { container } = render(<FlashFindingCard summary={found} name="Robin" />)
    expect(text(container, 'flash-finding-heading')).toEqual(["⚡Flash found Robin's level"])
    expect(text(container, 'flash-finding-count')).toEqual([
      '8 problems, about a minute and a half.',
    ])
    expect(text(container, 'flash-finding-mark')).toEqual([
      '✓1',
      '✓2',
      '✓3',
      '×4',
      '✓5',
      '×6',
      '✓7',
      '×8',
    ])
    const rows = Array.from(container.querySelectorAll('[data-element="flash-finding-dial"]')).map(
      (row) => Array.from(row.children).map((c) => c.textContent)
    )
    expect(rows).toEqual([
      ['NUMBERS', '4', 'missed at 5'],
      ['SECONDS EACH', '1.5', 'missed at 1'],
      ['SUMS LIKE', '7 + 8', 'missed at 23 + 50'],
    ])
    expect(text(container, 'flash-finding-reason')).toEqual([
      "It looked because this was Robin's first Flash.",
    ])
    expect(text(container, 'flash-finding-next')).toEqual([
      'From here the level moves a step at a time by itself.',
    ])
  })

  it('not finished: still finding, "so far", and it carries on next time', () => {
    const { container } = render(<FlashFindingCard summary={finding} name="Robin" />)
    expect(text(container, 'flash-finding-heading')).toEqual([
      "⚡Flash is still finding Robin's level",
    ])
    expect(text(container, 'flash-finding-count')).toEqual(['5 problems, about a minute.'])
    expect(text(container, 'flash-finding-note')).toEqual(['missed at 5', 'so far', 'so far'])
    expect(text(container, 'flash-finding-reason')).toEqual([
      'It looked because Robin gave up more than once last time.',
    ])
    expect(text(container, 'flash-finding-next')).toEqual(['It carries on next time.'])
  })

  it('with no name: "your child", "Your child" at a sentence start', () => {
    const { container } = render(<FlashFindingCard summary={finding} />)
    expect(text(container, 'flash-finding-heading')).toEqual([
      "⚡Flash is still finding your child's level",
    ])
    expect(text(container, 'flash-finding-reason')).toEqual([
      'It looked because your child gave up more than once last time.',
    ])
    const one = render(
      <FlashFindingCard summary={{ ...found, marks: [{ right: true }], spanMs: 0 }} />
    )
    expect(text(one.container, 'flash-finding-count')).toEqual(['1 problem, under a minute.'])
    expect(text(one.container, 'flash-finding-heading')).toEqual([
      "⚡Flash found your child's level",
    ])
  })

  it('a missed mark is grey, a right one green, and no red is used', () => {
    const { container } = render(<FlashFindingCard summary={found} name="Robin" />)
    const discs = Array.from(
      container.querySelectorAll<HTMLElement>('[data-element="flash-finding-disc"]')
    )
    const missed = discs[3]
    expect(missed.textContent).toBe('×')
    expect(missed.style.backgroundColor).toBe('rgb(229, 231, 235)') // gray.200
    expect(missed.style.color).toBe('rgb(75, 85, 99)') // gray.600
    expect(discs[0].style.backgroundColor).toBe('rgb(34, 197, 94)') // green.500
    expect(discs[0].style.color).toBe('rgb(255, 255, 255)')
    // No red token or red colour anywhere in the card
    expect(container.innerHTML).not.toMatch(/red|#ef4444|#dc2626|rgb\(239, 68, 68\)/i)
  })
})
