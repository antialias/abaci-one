/**
 * The answer pad's binding (A40): a view's `useAnswerPad` is what the pad
 * reads; unmounting or binding null clears it; a shape change re-renders the
 * pad, a callback change does not (the press reads the latest binding).
 */
import { act, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  type AnswerPadBinding,
  AnswerPadProvider,
  useAnswerPad,
  useAnswerPadBinding,
} from '../answerPadBinding'
import { memoryVisibility } from './testPad'

function Binder({ binding }: { binding: AnswerPadBinding | null }) {
  useAnswerPad(binding)
  return null
}

const seen: Array<{ bound: boolean; keys: string; enabled: boolean }> = []
let pressFn: (key: string) => void = () => {}
function Reader() {
  const { bound, keys, enabled, press } = useAnswerPadBinding()
  seen.push({ bound, keys, enabled })
  pressFn = press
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

function setup(first: AnswerPadBinding | null) {
  seen.length = 0
  const visibility = memoryVisibility()
  const ui = (b: AnswerPadBinding | null, mounted: boolean) => (
    <AnswerPadProvider visibility={visibility}>
      {mounted && <Binder binding={b} />}
      <Reader />
    </AnswerPadProvider>
  )
  const page = render(ui(first, true))
  return {
    rerender: (b: AnswerPadBinding | null, mounted = true) => page.rerender(ui(b, mounted)),
  }
}

const last = () => seen[seen.length - 1]

describe('useAnswerPad', () => {
  it('a binding is visible to the pad', () => {
    setup(binding({ keys: 'digits', enabled: true }))
    expect(last()).toEqual({ bound: true, keys: 'digits', enabled: true })
  })

  it('unmount clears it', () => {
    const { rerender } = setup(binding())
    rerender(null, false)
    expect(last().bound).toBe(false)
  })

  it('null clears it', () => {
    const { rerender } = setup(binding())
    rerender(null)
    expect(last().bound).toBe(false)
  })

  it('an enabled flip re-renders the pad; a new callback does not, and is the one a press calls', () => {
    const first = binding()
    const { rerender } = setup(first)
    const renders = seen.length
    rerender(binding({ enabled: false }))
    // The rerender itself draws the reader once; the shape change once more
    expect(seen.length).toBe(renders + 2)
    expect(last().enabled).toBe(false)

    const before = seen.length
    rerender(binding({ enabled: false, onDigit: vi.fn() }))
    // Only the rerender's own pass: no second pass for a callback change
    expect(seen.length).toBe(before + 1)

    const live = vi.fn()
    rerender(binding({ onDigit: live }))
    act(() => pressFn('4'))
    expect(live).toHaveBeenCalledWith('4')
    expect(first.onDigit).not.toHaveBeenCalled()
  })

  it('outside a provider it does nothing', () => {
    expect(() => render(<Binder binding={binding()} />)).not.toThrow()
  })
})
