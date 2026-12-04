/**
 * The answer pad (A40): the same 4 × 4 grid in every key mode; Friends'
 * digits leave the ⌫ and ✓ cells empty in place; the tick dims the digits;
 * no binding dims everything; ✓ is `data-action="submit"` and never
 * `disabled`; a press reaches the latest binding.
 */
import { act, fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AnswerPad, AnswerPadCornerButton } from '../AnswerPad'
import { type AnswerPadBinding, AnswerPadProvider, useAnswerPad } from '../answerPadBinding'
import { ANSWER_PAD_STORAGE_KEY } from '../answerPadVisibility'
import { answerPad, memoryVisibility, padKey, pressPadKey } from './testPad'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
const offsets = vi.hoisted(() => ({ bottom: vi.fn(), right: vi.fn() }))
vi.mock('@/contexts/MyAbacusContext', () => ({
  useMyAbacus: () => ({ setBottomOffset: offsets.bottom, setRightOffset: offsets.right }),
}))

function Binder({ binding }: { binding: AnswerPadBinding | null }) {
  useAnswerPad(binding)
  return null
}

function binding(over: Partial<AnswerPadBinding> = {}): AnswerPadBinding {
  return {
    keys: 'full',
    enabled: true,
    onDigit: vi.fn(),
    onBackspace: vi.fn(),
    onSubmit: vi.fn(),
    ...over,
  }
}

function renderPad(
  b: AnswerPadBinding | null,
  {
    placement = 'below' as 'below' | 'right',
    visibility = memoryVisibility(),
    collapseWhenUnbound = false,
  } = {}
) {
  const ui = (next: AnswerPadBinding | null) => (
    <AnswerPadProvider visibility={visibility}>
      <Binder binding={next} />
      <AnswerPad placement={placement} collapseWhenUnbound={collapseWhenUnbound} />
      <AnswerPadCornerButton />
    </AnswerPadProvider>
  )
  const page = render(ui(b))
  return { rerender: (next: AnswerPadBinding | null) => page.rerender(ui(next)), visibility }
}

const cells = () =>
  [...document.querySelectorAll('[data-element="answer-pad-grid"] > *')].map(
    (el) => el.getAttribute('data-key') ?? `empty:${el.getAttribute('data-cell')}`
  )
const isDim = (key: string) => padKey(key)?.getAttribute('aria-disabled') === 'true'

const ORDER = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0']

describe('AnswerPad', () => {
  it('draws the sixteen cells in the fixed order for every key mode', () => {
    const { rerender } = renderPad(binding({ keys: 'full' }))
    expect(cells()).toEqual([...ORDER, 'backspace', 'submit'])
    rerender(binding({ keys: 'tick' }))
    expect(cells()).toEqual([...ORDER, 'backspace', 'submit'])
    rerender(binding({ keys: 'digits' }))
    expect(cells()).toEqual([...ORDER, 'empty:backspace', 'empty:submit'])
  })

  it('digits: the ⌫ and ✓ cells are empty but present; the digits answer', () => {
    const b = binding({ keys: 'digits' })
    renderPad(b)
    expect(padKey('backspace')).toBeNull()
    expect(document.querySelector('[data-cell="submit"]')).not.toBeNull()
    pressPadKey('6')
    expect(b.onDigit).toHaveBeenCalledWith('6')
  })

  it('tick: digits and ⌫ dimmed and silent, ✓ live', () => {
    const b = binding({ keys: 'tick' })
    renderPad(b)
    expect(isDim('7')).toBe(true)
    expect(isDim('backspace')).toBe(true)
    expect(isDim('submit')).toBe(false)
    pressPadKey('7')
    pressPadKey('backspace')
    pressPadKey('submit')
    expect(b.onDigit).not.toHaveBeenCalled()
    expect(b.onBackspace).not.toHaveBeenCalled()
    expect(b.onSubmit).toHaveBeenCalledTimes(1)
  })

  it('no binding: every key dimmed, nothing fires, the pad still drawn', () => {
    renderPad(null)
    expect(answerPad()?.getAttribute('data-enabled')).toBe('false')
    expect(answerPad()?.getAttribute('data-collapsed')).toBeNull()
    for (const key of [...ORDER, 'backspace', 'submit']) expect(isDim(key)).toBe(true)
    expect(() => pressPadKey('submit')).not.toThrow()
  })

  it('enabled false: drawn dimmed, nothing fires', () => {
    const b = binding({ enabled: false })
    renderPad(b)
    pressPadKey('1')
    pressPadKey('submit')
    expect(b.onDigit).not.toHaveBeenCalled()
    expect(b.onSubmit).not.toHaveBeenCalled()
    expect(isDim('submit')).toBe(true)
  })

  it('browse mode (collapseWhenUnbound): yields with nothing bound, drawn once bound', () => {
    const { rerender } = renderPad(null, { collapseWhenUnbound: true })
    expect(answerPad()?.getAttribute('data-collapsed')).toBe('true')
    rerender(binding())
    expect(answerPad()?.getAttribute('data-collapsed')).toBeNull()
    expect(answerPad()?.getAttribute('data-enabled')).toBe('true')
  })

  it("'none': the region yields", () => {
    renderPad(binding({ keys: 'none' }))
    expect(answerPad()?.getAttribute('data-collapsed')).toBe('true')
  })

  it('a press calls the latest binding', () => {
    const first = binding()
    const { rerender } = renderPad(first)
    const second = binding()
    rerender(second)
    pressPadKey('9')
    pressPadKey('backspace')
    pressPadKey('submit')
    expect(first.onDigit).not.toHaveBeenCalled()
    expect(second.onDigit).toHaveBeenCalledWith('9')
    expect(second.onBackspace).toHaveBeenCalledTimes(1)
    expect(second.onSubmit).toHaveBeenCalledTimes(1)
  })

  it('✓ carries data-action="submit" and is never disabled, even on an empty answer', () => {
    renderPad(binding())
    const tick = padKey('submit')
    expect(tick?.getAttribute('data-action')).toBe('submit')
    expect(tick?.hasAttribute('disabled')).toBe(false)
    expect(isDim('submit')).toBe(false)
  })

  it('data-placement follows the prop', () => {
    renderPad(binding(), { placement: 'right' })
    expect(answerPad()?.getAttribute('data-placement')).toBe('right')
  })

  it('a physical key hides it; the corner button brings it back', () => {
    const visibility = memoryVisibility()
    renderPad(binding(), { visibility })
    expect(document.querySelector('[data-action="show-answer-pad"]')).toBeNull()
    act(() => {
      fireEvent.keyDown(document, { key: '5' })
    })
    expect(answerPad()?.getAttribute('data-collapsed')).toBe('true')
    const corner = document.querySelector('[data-action="show-answer-pad"]')
    expect(corner).not.toBeNull()
    act(() => {
      fireEvent.click(corner as Element)
    })
    expect(answerPad()?.getAttribute('data-collapsed')).toBeNull()
    expect(document.querySelector('[data-action="show-answer-pad"]')).toBeNull()
  })

  it('starts hidden when the browser remembers it', () => {
    renderPad(binding(), { visibility: memoryVisibility({ [ANSWER_PAD_STORAGE_KEY]: 'hidden' }) })
    expect(answerPad()?.getAttribute('data-collapsed')).toBe('true')
  })

  it('keeps the floating abacus button clear on its side, and lets go on unmount', () => {
    offsets.bottom.mockClear()
    offsets.right.mockClear()
    const page = render(
      <AnswerPadProvider visibility={memoryVisibility()}>
        <AnswerPad placement="right" />
      </AnswerPadProvider>
    )
    expect(offsets.bottom).toHaveBeenLastCalledWith(0)
    expect(offsets.right).toHaveBeenCalled()
    page.unmount()
    expect(offsets.right).toHaveBeenLastCalledWith(0)
  })
})
