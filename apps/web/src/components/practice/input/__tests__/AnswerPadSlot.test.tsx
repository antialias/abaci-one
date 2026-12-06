/**
 * The answer pad's third face (plan of record A46): a view's help or picture
 * drawn in the digit keys' place, through `AnswerPadSlot`. Help: ✕ in ⌫'s
 * cell closes it, ✓ is the keys' ✓. Picture: ✓ beside it is the only key,
 * and the view's. Either covers the face the kid chose (keys or abacus),
 * which comes back after; the pad's cells do not change; a typed key does
 * not hide the pad while a slot shows.
 */
import { act, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AnswerPad, AnswerPadCornerButton } from '../AnswerPad'
import {
  type AnswerPadBinding,
  AnswerPadProvider,
  AnswerPadSlot,
  typedAbacus,
  useAnswerPad,
} from '../answerPadBinding'
import type { AnswerPadFaceStore } from '../answerPadFace'
import { padAbacus } from './abacusDockStub'
import { answerPad, memoryFace, memoryVisibility, padFace, padKey, pressPadKey } from './testPad'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/components/practice/input/AbacusDock', async () => ({
  AbacusDock: (await import('./abacusDockStub')).AbacusDockStub,
}))

interface ViewProps {
  slot: 'help' | 'picture' | null
  keys?: AnswerPadBinding['keys']
  onSubmit?: () => void
  onClose?: () => void
  onDigit?: (d: string) => void
  onBackspace?: () => void
  offersAbacus?: boolean
}

/** A view that may put help or a picture in the pad's keys' place */
function SlotView({
  slot,
  keys = 'full',
  onSubmit = vi.fn(),
  onClose = vi.fn(),
  onDigit = vi.fn(),
  onBackspace = vi.fn(),
  offersAbacus = false,
}: ViewProps) {
  const [typed, setTyped] = useState('')
  useAnswerPad({
    keys,
    enabled: true,
    onDigit: (d) => {
      onDigit(d)
      setTyped((t) => t + d)
    },
    onBackspace,
    onSubmit,
    ...(offersAbacus ? { abacus: typedAbacus(typed, setTyped, 2) } : {}),
    ...(slot === 'help'
      ? { slot: { kind: 'help' as const, onClose } }
      : slot === 'picture'
        ? { slot: { kind: 'picture' as const } }
        : {}),
  })
  return slot ? (
    <AnswerPadSlot>
      <div data-testid="slot-content">{slot}</div>
    </AnswerPadSlot>
  ) : null
}

function renderView(props: ViewProps, face: AnswerPadFaceStore = memoryFace()) {
  const visibility = memoryVisibility()
  const tree = (p: ViewProps) => (
    <AnswerPadProvider visibility={visibility} face={face}>
      <SlotView {...p} />
      <AnswerPad placement="below" />
      <AnswerPadCornerButton />
    </AnswerPadProvider>
  )
  const page = render(tree(props))
  return { ...page, visibility, rerender: (p: ViewProps) => page.rerender(tree(p)) }
}

const slotContent = () => document.querySelector('[data-testid="slot-content"]')
const slotBox = () => document.querySelector('[data-element="answer-pad-slot"]')
const digitKeys = () =>
  Array.from(document.querySelectorAll('[data-element="answer-pad-key"]')).filter((k) =>
    /^[0-9]$/.test(k.getAttribute('data-key') ?? '')
  )

describe('the answer pad’s help and picture face (A46)', () => {
  it('help: drawn in the digit block, ✕ in ⌫’s cell closes it, ✓ is the keys’ ✓', () => {
    const onClose = vi.fn()
    const onSubmit = vi.fn()
    const onBackspace = vi.fn()
    renderView({ slot: 'help', onClose, onSubmit, onBackspace })
    expect(padFace()).toBe('help')
    expect(slotBox()?.getAttribute('data-slot')).toBe('help')
    // What the view drew is inside the pad's slot, in the digit keys' place
    expect(slotBox()?.contains(slotContent())).toBe(true)
    expect(digitKeys()).toHaveLength(0)
    // ⌫'s cell is the ✕, with a name and no words on it
    const close = padKey('backspace')
    expect(close?.getAttribute('data-action')).toBe('close-pad-help')
    expect(close?.getAttribute('aria-label')).toBe('Close help')
    expect(close?.textContent).toBe('✕')
    pressPadKey('backspace')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onBackspace).not.toHaveBeenCalled()
    pressPadKey('submit')
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('picture: ✓ beside it is the only key, the ⌫ cell empty; ✓ is the view’s, even on the tick', () => {
    const onSubmit = vi.fn()
    renderView({ slot: 'picture', keys: 'tick', onSubmit })
    expect(padFace()).toBe('picture')
    expect(slotBox()?.contains(slotContent())).toBe(true)
    expect(digitKeys()).toHaveLength(0)
    expect(padKey('backspace')).toBeNull()
    expect(document.querySelector('[data-cell="backspace"]')).not.toBeNull()
    expect(padKey('submit')?.getAttribute('aria-disabled')).toBeNull()
    pressPadKey('submit')
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('a picture on a trail’s keys: ✓ is still the view’s (it says the picture is set)', () => {
    const onSubmit = vi.fn()
    renderView({ slot: 'picture', keys: 'full', onSubmit })
    pressPadKey('submit')
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('the keys come back when the view takes its slot away', () => {
    const page = renderView({ slot: 'picture' })
    page.rerender({ slot: null })
    expect(padFace()).toBe('keys')
    expect(slotBox()).toBeNull()
    expect(digitKeys()).toHaveLength(10)
    expect(padKey('backspace')?.textContent).toBe('⌫')
  })

  it('covers the abacus the kid chose, the swap button held in its room; the abacus comes back after', () => {
    const page = renderView({ slot: 'help', offersAbacus: true }, memoryFace('abacus'))
    expect(padFace()).toBe('help')
    expect(padAbacus()).toBeNull()
    // The swap button keeps its room (the pad's size the same), unseen and dead
    const swap = () => document.querySelector<HTMLElement>('[data-action="swap-answer-pad-face"]')
    expect(swap()?.getAttribute('data-held')).toBe('true')
    expect(swap()?.style.visibility).toBe('hidden')
    expect(answerPad()?.getAttribute('data-swap')).toBe('true')
    fireEvent.pointerDown(swap()!, { button: 0 })
    expect(padFace()).toBe('help')
    page.rerender({ slot: null, offersAbacus: true })
    expect(padFace()).toBe('abacus')
    expect(padAbacus()).not.toBeNull()
    expect(swap()?.getAttribute('data-held')).toBeNull()
    expect(swap()?.style.visibility).toBe('')
  })

  it('a typed key does not hide the pad while a slot shows (a keyboard has no other way to it)', () => {
    const page = renderView({ slot: 'help' })
    act(() => {
      fireEvent.keyDown(document, { key: '5' })
    })
    expect(page.visibility.isHidden()).toBe(true)
    expect(answerPad()?.getAttribute('data-collapsed')).toBeNull()
    expect(document.querySelector('[data-action="show-answer-pad"]')).toBeNull()
    // Help closed: the latch hides the keys as before
    page.rerender({ slot: null })
    expect(answerPad()?.getAttribute('data-collapsed')).toBe('true')
    expect(document.querySelector('[data-action="show-answer-pad"]')).not.toBeNull()
  })

  it('the slot’s room is the digit block’s: the grid keeps its four columns and rows', () => {
    renderView({ slot: 'picture' })
    const grid = document.querySelector('[data-element="answer-pad-grid"]')
    expect(grid?.getAttribute('data-face')).toBe('picture')
    expect(slotBox()?.parentElement).toBe(grid)
    expect(padKey('submit')?.parentElement).toBe(grid)
  })

  it('nothing is drawn through AnswerPadSlot without a pad', () => {
    render(
      <AnswerPadProvider visibility={memoryVisibility()} face={memoryFace()}>
        <SlotView slot="help" />
      </AnswerPadProvider>
    )
    expect(slotContent()).toBeNull()
  })
})
