/**
 * The level panel (A28.8, K7) with a kind's cap (multiply-divide §3.4): the
 * `note` is a line under the label and Harder stops at `max`; with neither
 * the panel is as it always was (Harder stops at `of`, no extra line).
 */
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LevelPanel } from '../LevelPanel'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))

/** The panel's named elements and buttons, in document order */
const elements = (container: HTMLElement) =>
  [...container.querySelectorAll('*')]
    .map((e) => e.getAttribute('data-element') ?? e.getAttribute('data-action'))
    .filter((name): name is string => name !== null)

describe('LevelPanel', () => {
  it('without a note or a cap draws what it always has', () => {
    const onNudge = vi.fn()
    const { container, getByText } = render(
      <LevelPanel level={2} of={6} label="2 columns" onNudge={onNudge} />
    )
    expect(elements(container)).toEqual([
      'level-panel',
      'panel-label',
      'level-easier',
      'level-harder',
      'level-label',
      'level-note',
    ])
    expect(getByText('Level 2 of 6')).toBeTruthy()
    expect(getByText('Moves up by itself after 9 right out of 10.')).toBeTruthy()
    const harder = container.querySelector<HTMLButtonElement>('[data-action="level-harder"]')!
    expect(harder.disabled).toBe(false)
    fireEvent.click(harder)
    expect(onNudge).toHaveBeenCalledWith(1)
  })

  it('disables Harder at the top of the ladder, and Easier at the bottom', () => {
    const top = render(<LevelPanel level={6} of={6} label="" onNudge={() => {}} />)
    expect(
      top.container.querySelector<HTMLButtonElement>('[data-action="level-harder"]')!.disabled
    ).toBe(true)
    const bottom = render(<LevelPanel level={1} of={6} label="" onNudge={() => {}} />)
    expect(
      bottom.container.querySelector<HTMLButtonElement>('[data-action="level-easier"]')!.disabled
    ).toBe(true)
  })

  it('stops Harder at the cap and draws the note under the label', () => {
    const note = "Levels past 6 need a wider abacus. Ada's abacus is set to 4 rods."
    const { container, getByText } = render(
      <LevelPanel
        level={6}
        of={8}
        max={6}
        note={note}
        label="One digit times two"
        onNudge={() => {}}
      />
    )
    expect(getByText('Level 6 of 8')).toBeTruthy()
    expect(
      container.querySelector<HTMLButtonElement>('[data-action="level-harder"]')!.disabled
    ).toBe(true)
    expect(elements(container)).toEqual([
      'level-panel',
      'panel-label',
      'level-easier',
      'level-harder',
      'level-label',
      'level-cap-note',
    ])
    expect(container.querySelector('[data-element="level-cap-note"]')!.textContent).toBe(note)
    // The note is the kind's whole account of how the level moves: no fixed line beside it
    expect(container.textContent).not.toContain('Moves up by itself')
    // Below the cap Harder still works
    const below = render(<LevelPanel level={5} of={8} max={6} label="" onNudge={() => {}} />)
    expect(
      below.container.querySelector<HTMLButtonElement>('[data-action="level-harder"]')!.disabled
    ).toBe(false)
  })
})
