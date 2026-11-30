/**
 * A part locked by the kid's rods (a `not-yet` standing with `rods`:
 * Multiply's and Divide's too-few-rods) draws the rods line and its control
 * under the locked sentence; a part locked for another reason draws none.
 */
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { KindOffer } from '@/lib/curriculum/plan/offers'
import { AddList } from '../AddList'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/hooks/usePlayerAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/usePlayerAccess')>()),
  usePlayerAccess: () => ({
    data: { accessLevel: 'parent', isParent: true, isTeacher: false, isPresent: false },
  }),
}))
vi.mock('@/hooks/usePlayerAbacusIdentity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/usePlayerAbacusIdentity')>()),
  useSetPlayerAbacusColumns: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

const offer = (key: string, standing: KindOffer['standing']): KindOffer =>
  ({
    key,
    kind: key,
    presentation: key,
    name: key,
    emoji: '✖️',
    family: 'abacus',
    sentence: 'A sentence.',
    inPlan: false,
    standing,
    level: null,
    startingMinutes: 3,
    hasSettings: true,
    secondsPerItem: null,
  }) as KindOffer

describe("AddList's locked rows", () => {
  const kid = { id: 'kid-1', name: 'Fern' }
  const kinds = [
    offer('multiply', {
      state: 'not-yet',
      code: 'not-ready',
      reason: "Multiply needs an abacus with at least 3 rods; Fern's has 1.",
      rods: { count: 1, saved: true },
    }),
    offer('divide', {
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when Multiply reaches level 6. Multiply is at level 1.',
    }),
  ]
  const rowOf = (c: HTMLElement, key: string) =>
    c.querySelector(`[data-element="add-row"][data-part="${key}"]`)!

  it('draws the rods line under a sentence locked by the rods, and none under another', () => {
    const { container } = render(
      <AddList kinds={kinds} draft={{ parts: [] }} onAdd={() => {}} kid={kid} />
    )
    const multiply = rowOf(container, 'multiply')
    expect(multiply.querySelector('[data-element="rods-line-text"]')!.textContent).toBe(
      "Fern's abacus: 1 rod"
    )
    expect(multiply.querySelector('[data-action="rods-change"]')!.textContent).toBe('Change')
    expect(rowOf(container, 'divide').querySelector('[data-element="rods-line"]')).toBeNull()
  })

  it('draws none without the kid', () => {
    const { container } = render(<AddList kinds={kinds} draft={{ parts: [] }} onAdd={() => {}} />)
    expect(container.querySelector('[data-element="rods-line"]')).toBeNull()
  })
})
