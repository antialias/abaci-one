/**
 * The answer pad's abacus face (plan of record A44): where the bound view
 * offers an abacus, the corner button swaps the digit keys for it; ⌫ clears
 * the beads, ✓ answers with them, the beads feed the view as they move; the
 * choice is remembered on the device; a view without an abacus (Visualize,
 * Read the abacus) shows the keys and no swap button, and never changes the
 * choice. The keyboard latch hides the pad on either face.
 */
import { act, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AnswerPad } from '../AnswerPad'
import {
  type AnswerPadBinding,
  AnswerPadProvider,
  abacusColumnsOf,
  typedAbacus,
  useAnswerPad,
} from '../answerPadBinding'
import {
  ANSWER_PAD_FACE_STORAGE_KEY,
  type AnswerPadFaceStore,
  createAnswerPadFaceStore,
} from '../answerPadFace'
import { moveBeads, padAbacus, swapButton, swapPadFace } from './abacusDockStub'
import {
  answerPad,
  memoryFace,
  memoryStorage,
  memoryVisibility,
  padFace,
  padKey,
  pressPadKey,
} from './testPad'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
vi.mock('@/components/practice/input/AbacusDock', async () => ({
  AbacusDock: (await import('./abacusDockStub')).AbacusDockStub,
}))

function Binder({ binding }: { binding: AnswerPadBinding | null }) {
  useAnswerPad(binding)
  return null
}

/** A view that offers the abacus over its typed answer, as the kinds do */
function TypedView({
  keys = 'full',
  columns = 2,
  onSubmit,
  onBackspace,
  offers = true,
  untyped,
}: {
  keys?: AnswerPadBinding['keys']
  columns?: number
  onSubmit: (typed: string) => void
  onBackspace?: () => void
  offers?: boolean
  untyped?: number
}) {
  const [typed, setTyped] = useState('')
  useAnswerPad({
    keys,
    enabled: true,
    onDigit: (d) => setTyped((t) => t + d),
    onBackspace: () => {
      onBackspace?.()
      setTyped((t) => t.slice(0, -1))
    },
    onSubmit: () => onSubmit(typed),
    ...(offers ? { abacus: typedAbacus(typed, setTyped, columns, untyped) } : {}),
  })
  return <output data-testid="typed">{typed}</output>
}

function renderView(view: JSX.Element, face: AnswerPadFaceStore = memoryFace()) {
  const visibility = memoryVisibility()
  const page = render(
    <AnswerPadProvider visibility={visibility} face={face}>
      {view}
      <AnswerPad placement="below" />
    </AnswerPadProvider>
  )
  return { ...page, face, visibility }
}

const typed = () => document.querySelector('[data-testid="typed"]')?.textContent

describe('the answer pad’s abacus face (A44)', () => {
  it('opens on the keys; the corner button swaps to the abacus and back', () => {
    renderView(<TypedView onSubmit={vi.fn()} />)
    expect(padFace()).toBe('keys')
    expect(padKey('7')).not.toBeNull()
    expect(padAbacus()).toBeNull()
    // A picture with a name, no words on it
    expect(swapButton()?.getAttribute('aria-label')).toBe('Use the abacus')
    expect(swapButton()?.querySelector('svg')).not.toBeNull()

    swapPadFace()
    expect(padFace()).toBe('abacus')
    expect(padAbacus()).not.toBeNull()
    expect(padKey('7')).toBeNull()
    // ⌫ and ✓ keep their cells
    expect(padKey('backspace')?.getAttribute('aria-label')).toBe('Clear the abacus')
    expect(padKey('submit')).not.toBeNull()
    expect(swapButton()?.getAttribute('aria-label')).toBe('Use the number keys')

    swapPadFace()
    expect(padFace()).toBe('keys')
    expect(padKey('7')).not.toBeNull()
  })

  it('the beads are the answer: moving them types it, ✓ answers with it', () => {
    const onSubmit = vi.fn()
    renderView(<TypedView onSubmit={onSubmit} />, memoryFace('abacus'))
    expect(padAbacus()?.value).toBe('0')
    moveBeads(19)
    expect(typed()).toBe('19')
    expect(padAbacus()?.value).toBe('19')
    pressPadKey('submit')
    expect(onSubmit).toHaveBeenCalledWith('19')
  })

  it('⌫ clears the beads (and the answer), not one digit', () => {
    const onBackspace = vi.fn()
    renderView(<TypedView onSubmit={vi.fn()} onBackspace={onBackspace} />, memoryFace('abacus'))
    moveBeads(42)
    pressPadKey('backspace')
    expect(typed()).toBe('')
    expect(padAbacus()?.value).toBe('0')
    expect(onBackspace).not.toHaveBeenCalled()
  })

  it('⌫ with nothing typed is the view’s own ⌫, as on the keys (Divide steps back)', () => {
    const onBackspace = vi.fn()
    renderView(<TypedView onSubmit={vi.fn()} onBackspace={onBackspace} />, memoryFace('abacus'))
    pressPadKey('backspace')
    expect(onBackspace).toHaveBeenCalledTimes(1)
  })

  it('beads moved down to 0 answer 0; untouched, nothing is typed and ✓ sends nothing typed', () => {
    const onSubmit = vi.fn()
    renderView(<TypedView onSubmit={onSubmit} />, memoryFace('abacus'))
    pressPadKey('submit')
    expect(onSubmit).toHaveBeenLastCalledWith('')
    moveBeads(3)
    moveBeads(0)
    expect(typed()).toBe('0')
    pressPadKey('submit')
    expect(onSubmit).toHaveBeenLastCalledWith('0')
  })

  it('with nothing typed the beads show the view’s own number, and a move from it types', () => {
    renderView(<TypedView untyped={55} onSubmit={vi.fn()} />, memoryFace('abacus'))
    expect(padAbacus()?.value).toBe('55')
    expect(typed()).toBe('')
    moveBeads(54)
    expect(typed()).toBe('54')
    pressPadKey('backspace')
    expect(typed()).toBe('')
    expect(padAbacus()?.value).toBe('55')
  })

  it('keeps digits typed on the keys when swapping, and shows them on the beads', () => {
    renderView(<TypedView onSubmit={vi.fn()} />)
    pressPadKey('3')
    pressPadKey('5')
    swapPadFace()
    expect(padAbacus()?.value).toBe('35')
    moveBeads(36)
    swapPadFace()
    expect(typed()).toBe('36')
  })

  it('draws the rods the view asks for, and more for a wider answer', () => {
    renderView(<TypedView columns={2} onSubmit={vi.fn()} />, memoryFace('abacus'))
    expect(padAbacus()?.getAttribute('data-columns')).toBe('2')
    moveBeads(123)
    expect(padAbacus()?.getAttribute('data-columns')).toBe('3')
  })

  it('Friends’ digits face has no ⌫ or ✓; its abacus face has both, and ✓ answers', () => {
    const onSubmit = vi.fn()
    renderView(<TypedView keys="digits" columns={1} onSubmit={onSubmit} />)
    expect(padKey('submit')).toBeNull()
    swapPadFace()
    moveBeads(4)
    pressPadKey('submit')
    expect(onSubmit).toHaveBeenCalledWith('4')
  })

  it('the tick (no typing) dims the beads and ⌫; ✓ is the tick', () => {
    const onSubmit = vi.fn()
    renderView(<TypedView keys="tick" onSubmit={onSubmit} />, memoryFace('abacus'))
    expect(padAbacus()?.getAttribute('aria-disabled')).toBe('true')
    expect(padKey('backspace')?.getAttribute('aria-disabled')).toBe('true')
    pressPadKey('backspace')
    pressPadKey('submit')
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('a view without an abacus (Visualize, Read the abacus): the keys, no swap, the choice kept', () => {
    const face = memoryFace('abacus')
    renderView(<TypedView offers={false} onSubmit={vi.fn()} />, face)
    expect(padFace()).toBe('keys')
    expect(padKey('7')).not.toBeNull()
    expect(swapButton()).toBeNull()
    expect(face.get()).toBe('abacus')
  })

  it('between items (nothing bound) the face stays, dimmed', () => {
    const face = memoryFace('abacus')
    const visibility = memoryVisibility()
    const ui = (bound: boolean) => (
      <AnswerPadProvider visibility={visibility} face={face}>
        {bound && <TypedView onSubmit={vi.fn()} />}
        <AnswerPad placement="below" />
      </AnswerPadProvider>
    )
    const page = render(ui(true))
    expect(padFace()).toBe('abacus')
    page.rerender(ui(false))
    expect(padFace()).toBe('abacus')
    expect(padAbacus()?.getAttribute('aria-disabled')).toBe('true')
    expect(answerPad()?.getAttribute('data-enabled')).toBe('false')
  })

  it('a hardware key hides the pad on the abacus face too', () => {
    renderView(<TypedView onSubmit={vi.fn()} />, memoryFace('abacus'))
    act(() => {
      fireEvent.keyDown(document, { key: '5' })
    })
    expect(answerPad()?.getAttribute('data-collapsed')).toBe('true')
  })

  it('the choice is remembered on the device, and a new page starts from it', () => {
    const storage = memoryStorage()
    const first = createAnswerPadFaceStore(() => storage)
    const page = renderView(<TypedView onSubmit={vi.fn()} />, first)
    swapPadFace()
    expect(storage.getItem(ANSWER_PAD_FACE_STORAGE_KEY)).toBe('abacus')
    page.unmount()

    renderView(
      <TypedView onSubmit={vi.fn()} />,
      createAnswerPadFaceStore(() => storage)
    )
    expect(padFace()).toBe('abacus')
    swapPadFace()
    expect(storage.getItem(ANSWER_PAD_FACE_STORAGE_KEY)).toBeNull()
  })
})

describe('the face store', () => {
  it('reads anything but "abacus" as the keys, and survives a storage that throws', () => {
    expect(
      createAnswerPadFaceStore(() => memoryStorage({ [ANSWER_PAD_FACE_STORAGE_KEY]: 'x' })).get()
    ).toBe('keys')
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
      removeItem: () => {
        throw new Error('denied')
      },
    } as unknown as Storage
    const store = createAnswerPadFaceStore(() => broken)
    expect(store.get()).toBe('keys')
    const heard = vi.fn()
    store.subscribe(heard)
    store.set('abacus')
    expect(store.get()).toBe('abacus')
    expect(heard).toHaveBeenCalledTimes(1)
  })
})

describe('typedAbacus and abacusColumnsOf', () => {
  it('maps the typed answer to beads and back; 0 is typed as 0, only a clear empties it', () => {
    const set = vi.fn()
    expect(typedAbacus('', set, 2).value).toBe(0)
    expect(typedAbacus('', set, 2).empty).toBe(true)
    expect(typedAbacus('', set, 2, 55).value).toBe(55)
    expect(typedAbacus('07', set, 2).value).toBe(7)
    expect(typedAbacus('0', set, 2).empty).toBe(false)
    typedAbacus('', set, 2).onChange(12)
    expect(set).toHaveBeenLastCalledWith('12')
    typedAbacus('12', set, 2).onChange(0)
    expect(set).toHaveBeenLastCalledWith('0')
    typedAbacus('12', set, 2).onClear()
    expect(set).toHaveBeenLastCalledWith('')
  })

  it('counts the widest number’s digits, at least one rod', () => {
    expect(abacusColumnsOf(0)).toBe(1)
    expect(abacusColumnsOf(7, 81)).toBe(2)
    expect(abacusColumnsOf(1234, 5)).toBe(4)
  })
})
