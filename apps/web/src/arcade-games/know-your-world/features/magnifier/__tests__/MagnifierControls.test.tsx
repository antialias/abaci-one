import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MagnifierControls } from '../MagnifierControls'

function renderControls(shown: boolean) {
  const handlers = {
    onSelect: vi.fn(),
    onExitExpanded: vi.fn(),
    onExpand: vi.fn(),
    onClose: vi.fn(),
  }
  render(
    <MagnifierControls
      isTouchDevice
      showSelectButton
      isExpanded={false}
      isSelectDisabled={false}
      isDark={false}
      shown={shown}
      {...handlers}
    />
  )
  return handlers
}

describe('MagnifierControls', () => {
  // The hidden magnifier stays mounted under the finger after its first touch
  // on the map: a tap there is for the region under it, never for its buttons
  it('a hidden magnifier: no button takes a tap', () => {
    const handlers = renderControls(false)
    for (const button of screen.getAllByRole('button')) {
      expect(button.style.pointerEvents).toBe('none')
      expect(button).toBeDisabled()
      fireEvent.click(button)
    }
    for (const handler of Object.values(handlers)) expect(handler).not.toHaveBeenCalled()
  })

  it('a shown magnifier: Close, Expand and Select take a tap', () => {
    const handlers = renderControls(true)
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    expect(handlers.onSelect).toHaveBeenCalledTimes(1)
    const live = screen.getAllByRole('button').filter((b) => b.style.pointerEvents === 'auto')
    // Close, Expand and Select (Collapse is for an expanded magnifier)
    expect(live).toHaveLength(3)
  })
})
