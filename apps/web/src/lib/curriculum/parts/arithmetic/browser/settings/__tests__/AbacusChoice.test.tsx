import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { LinearAbacusChoice } from '../../../presentations'
import { AbacusChoice } from '../AbacusChoice'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))

function Harness() {
  const [value, setValue] = useState<LinearAbacusChoice>('automatic')
  return <AbacusChoice value={value} onChange={setValue} />
}

describe('the abacus choice is a radio group', () => {
  it('has one tab stop, the chosen one', () => {
    render(<Harness />)
    const radios = screen.getAllByRole('radio')
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1])
  })

  it('moves the choice and the focus with the arrow keys, wrapping', () => {
    render(<Harness />)
    const first = screen.getAllByRole('radio')[0]
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    let radios = screen.getAllByRole('radio')
    expect(radios[1]).toHaveAttribute('aria-checked', 'true')
    expect(document.activeElement).toBe(radios[1])
    fireEvent.keyDown(radios[1], { key: 'ArrowLeft' })
    fireEvent.keyDown(screen.getAllByRole('radio')[0], { key: 'ArrowUp' })
    radios = screen.getAllByRole('radio')
    expect(radios[3]).toHaveAttribute('aria-checked', 'true')
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, -1, -1, 0])
  })
})
