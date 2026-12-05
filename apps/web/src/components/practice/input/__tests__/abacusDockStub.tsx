/**
 * A stand-in for the abacus dock in unit tests (A44): an input whose value
 * is the beads' value, so a test moves the beads with `moveBeads(n)` as a
 * kid's finger would, and reads what the pad gave it (value, rods, dimmed).
 * Mock the dock with it:
 *
 *   vi.mock('@/components/practice/input/AbacusDock', async () => ({
 *     AbacusDock: (await import('@/components/practice/input/__tests__/abacusDockStub')).AbacusDockStub,
 *   }))
 */
import { act, fireEvent } from '@testing-library/react'

interface StubProps {
  value?: number
  columns?: number
  interactive?: boolean
  onValueChange?: (value: number) => void
  'data-element'?: string
  'aria-disabled'?: 'true'
}

export function AbacusDockStub(props: StubProps) {
  return (
    <input
      data-element={props['data-element'] ?? 'abacus-dock'}
      data-columns={props.columns}
      data-interactive={props.interactive ? 'true' : 'false'}
      aria-disabled={props['aria-disabled']}
      value={String(props.value ?? 0)}
      onChange={(e) => props.onValueChange?.(Number(e.target.value))}
    />
  )
}

export const padAbacus = () =>
  document.querySelector<HTMLInputElement>('[data-element="answer-pad-abacus"]')

/** A finger moving the pad's beads to show `value` */
export function moveBeads(value: number) {
  const el = padAbacus()
  if (!el) throw new Error('no abacus on the pad')
  act(() => {
    fireEvent.change(el, { target: { value: String(value) } })
  })
}

/** The swap button in the pad's corner (A44) */
export const swapButton = () =>
  document.querySelector<HTMLElement>('[data-action="swap-answer-pad-face"]')

/** A finger on the swap button */
export function swapPadFace() {
  const el = swapButton()
  if (!el) throw new Error('no swap button on the pad')
  act(() => {
    fireEvent.pointerDown(el, { button: 0 })
  })
}
