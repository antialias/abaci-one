/**
 * The level panel (A28.8, K7) with a kind's cap (multiply-divide §3.4): the
 * `note` is a line under the label and Harder stops at `max`; with neither
 * the panel is as it always was (Harder stops at `of`, no extra line).
 */
import { act, fireEvent, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AbacusIdentityRequestError } from '@/hooks/usePlayerAbacusIdentity'
import { LevelPanel } from '../LevelPanel'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))

// The rods line's two hooks: the viewer's access, and the save of the kid's columns
const access = vi.hoisted(() => ({ data: undefined as unknown }))
const save = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }))
vi.mock('@/hooks/usePlayerAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/usePlayerAccess')>()),
  usePlayerAccess: () => access,
}))
vi.mock('@/hooks/usePlayerAbacusIdentity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/usePlayerAbacusIdentity')>()),
  useSetPlayerAbacusColumns: () => save,
}))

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

describe("LevelPanel's rods line", () => {
  const parent = { accessLevel: 'parent', isParent: true, isTeacher: false, isPresent: false }
  const kid = { id: 'kid-1', name: 'Fern' }
  const line = (c: HTMLElement) => c.querySelector('[data-element="rods-line-text"]')?.textContent
  const action = (c: HTMLElement, name: string) =>
    c.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)

  beforeEach(() => {
    access.data = parent
    save.mutateAsync.mockReset()
    save.isPending = false
  })

  const panel = (rods?: { count: number; saved: boolean }, withKid = true) =>
    render(
      <LevelPanel
        level={6}
        of={8}
        max={6}
        note="Levels past 6 need a wider abacus."
        label=""
        rods={rods}
        kid={withKid ? kid : undefined}
        onNudge={() => {}}
      />
    )

  it('draws no line without rods, or without the kid', () => {
    expect(panel().container.querySelector('[data-element="rods-line"]')).toBeNull()
    expect(
      panel({ count: 4, saved: true }, false).container.querySelector('[data-element="rods-line"]')
    ).toBeNull()
  })

  it('names the saved rods with Change, under the note', () => {
    const { container } = panel({ count: 4, saved: true })
    expect(line(container)).toBe("Fern's abacus: 4 rods")
    expect(action(container, 'rods-change')!.textContent).toBe('Change')
    expect(elements(container).slice(-4)).toEqual([
      'level-cap-note',
      'rods-line',
      'rods-line-text',
      'rods-change',
    ])
  })

  it('says "not set yet" with Set when the rods are assumed, and "1 rod" for one', () => {
    const { container } = panel({ count: 4, saved: false })
    expect(line(container)).toBe("Fern's abacus: 4 rods (not set yet)")
    expect(action(container, 'rods-change')!.textContent).toBe('Set')
    expect(line(panel({ count: 1, saved: true }).container)).toBe("Fern's abacus: 1 rod")
  })

  it('shows the line without the control to a viewer who may not start the session', () => {
    access.data = {
      accessLevel: 'teacher-enrolled',
      isParent: false,
      isTeacher: true,
      isPresent: false,
    }
    const { container } = panel({ count: 4, saved: true })
    expect(line(container)).toBe("Fern's abacus: 4 rods")
    expect(action(container, 'rods-change')).toBeNull()
    // Nor while the access is still being read
    access.data = undefined
    expect(action(panel({ count: 4, saved: true }).container, 'rods-change')).toBeNull()
    // A teacher with the kid present may
    access.data = {
      accessLevel: 'teacher-present',
      isParent: false,
      isTeacher: true,
      isPresent: true,
    }
    expect(action(panel({ count: 4, saved: true }).container, 'rods-change')).not.toBeNull()
  })

  const picker = (c: HTMLElement) =>
    c.querySelector<HTMLSelectElement>('[data-element="rods-picker"]')!
  const pick = (c: HTMLElement, n: number) =>
    fireEvent.change(picker(c), { target: { value: String(n) } })

  it('picks from 1 to 21 at the current count, labelled for screen readers, and saves only the count', async () => {
    save.mutateAsync.mockResolvedValue({})
    const { container } = panel({ count: 4, saved: true })
    fireEvent.click(action(container, 'rods-change')!)
    const options = [...picker(container).options]
    expect(options.map((o) => o.textContent)).toEqual([
      '1 rod',
      ...Array.from({ length: 20 }, (_, i) => `${i + 2} rods`),
    ])
    expect(picker(container).value).toBe('4')
    expect(picker(container).getAttribute('aria-label')).toBe("Fern's abacus rods")
    // Saved rods unchanged: nothing to save yet
    expect(action(container, 'rods-save')!.disabled).toBe(true)
    pick(container, 17)
    expect(action(container, 'rods-save')!.disabled).toBe(false)
    await act(async () => {
      fireEvent.click(action(container, 'rods-save')!)
    })
    expect(save.mutateAsync).toHaveBeenCalledTimes(1)
    expect(save.mutateAsync).toHaveBeenCalledWith(17)
    expect(container.querySelector('[data-element="rods-editor"]')).toBeNull()
    expect(container.querySelector('[data-element="rods-error"]')).toBeNull()
  })

  it('lets a grown-up confirm assumed rods by saving them as they are', async () => {
    save.mutateAsync.mockResolvedValue({})
    const { container } = panel({ count: 4, saved: false })
    fireEvent.click(action(container, 'rods-change')!)
    expect(action(container, 'rods-save')!.disabled).toBe(false)
    await act(async () => {
      fireEvent.click(action(container, 'rods-save')!)
    })
    expect(save.mutateAsync).toHaveBeenCalledWith(4)
  })

  it('Cancel closes without saving', () => {
    const { container } = panel({ count: 4, saved: false })
    fireEvent.click(action(container, 'rods-change')!)
    pick(container, 9)
    fireEvent.click(action(container, 'rods-cancel')!)
    expect(save.mutateAsync).not.toHaveBeenCalled()
    expect(container.querySelector('[data-element="rods-editor"]')).toBeNull()
    expect(line(container)).toBe("Fern's abacus: 4 rods (not set yet)")
  })

  it('a failed save says so and changes nothing on screen', async () => {
    save.mutateAsync.mockRejectedValue(new Error('Failed to save abacus identity'))
    const { container } = panel({ count: 4, saved: true })
    fireEvent.click(action(container, 'rods-change')!)
    pick(container, 5)
    await act(async () => {
      fireEvent.click(action(container, 'rods-save')!)
    })
    expect(container.querySelector('[data-element="rods-error"]')!.textContent).toBe(
      "Couldn't save Fern's abacus. Nothing was changed; try again."
    )
    expect(line(container)).toBe("Fern's abacus: 4 rods")
    // The picker stays open at the count the grown-up chose, to try again
    expect(picker(container).value).toBe('5')
  })

  it('names Change and Set by what they change, for screen readers', () => {
    expect(
      action(panel({ count: 4, saved: true }).container, 'rods-change')!.getAttribute('aria-label')
    ).toBe("Change Fern's abacus rods")
    expect(
      action(panel({ count: 4, saved: false }).container, 'rods-change')!.getAttribute('aria-label')
    ).toBe("Set Fern's abacus rods")
  })

  it('gives the keyboard back to Change after Cancel and after a save', async () => {
    save.mutateAsync.mockResolvedValue({})
    const { container } = panel({ count: 4, saved: true })
    fireEvent.click(action(container, 'rods-change')!)
    action(container, 'rods-cancel')!.focus()
    fireEvent.click(action(container, 'rods-cancel')!)
    expect(document.activeElement).toBe(action(container, 'rods-change'))
    fireEvent.click(action(container, 'rods-change')!)
    pick(container, 9)
    action(container, 'rods-save')!.focus()
    await act(async () => {
      fireEvent.click(action(container, 'rods-save')!)
    })
    expect(document.activeElement).toBe(action(container, 'rods-change'))
  })

  it("a refused save (403) says the grown-up can't change it now, not to try again", async () => {
    save.mutateAsync.mockRejectedValue(
      new AbacusIdentityRequestError('Failed to save abacus identity', 403)
    )
    const { container } = panel({ count: 4, saved: true })
    fireEvent.click(action(container, 'rods-change')!)
    pick(container, 5)
    await act(async () => {
      fireEvent.click(action(container, 'rods-save')!)
    })
    expect(container.querySelector('[data-element="rods-error"]')!.textContent).toBe(
      "You can't change Fern's abacus right now."
    )
    // Any other status keeps "try again"
    save.mutateAsync.mockRejectedValue(
      new AbacusIdentityRequestError('Failed to save abacus identity', 500)
    )
    await act(async () => {
      fireEvent.click(action(container, 'rods-save')!)
    })
    expect(container.querySelector('[data-element="rods-error"]')!.textContent).toBe(
      "Couldn't save Fern's abacus. Nothing was changed; try again."
    )
  })
})
