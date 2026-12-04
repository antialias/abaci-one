/**
 * Test help for the answer pad (A40): a provider with its own in-memory
 * latch and a pad in the tree, so a test can press `[data-key="7"]` and
 * `[data-action="submit"]` as a kid's finger would (pointerdown).
 *
 * A test that renders the pad mocks `@/contexts/MyAbacusContext` with
 * `setBottomOffset` / `setRightOffset` (the pad keeps the floating abacus
 * button clear of itself) and `@/contexts/ThemeContext`.
 */
import { act, fireEvent, render, type RenderResult } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { AnswerPad } from '../AnswerPad'
import { AnswerPadProvider } from '../answerPadBinding'
import { type AnswerPadVisibility, createAnswerPadVisibility } from '../answerPadVisibility'

/** A storage held in memory (the latch's tests and harness) */
export function memoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial))
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => {
      map.delete(k)
    },
    setItem: (k, v) => {
      map.set(k, String(v))
    },
  }
}

export function memoryVisibility(initial: Record<string, string> = {}): AnswerPadVisibility {
  const storage = memoryStorage(initial)
  return createAnswerPadVisibility(() => storage)
}

export function AnswerPadHarness({
  children,
  visibility,
}: {
  children: ReactNode
  visibility: AnswerPadVisibility
}) {
  return (
    <AnswerPadProvider visibility={visibility}>
      {children}
      <AnswerPad placement="below" />
    </AnswerPadProvider>
  )
}

/** Renders `ui` with a provider and a pad; `rerender` keeps both */
export function renderWithAnswerPad(
  ui: ReactElement,
  visibility: AnswerPadVisibility = memoryVisibility()
): RenderResult & { visibility: AnswerPadVisibility } {
  const page = render(<AnswerPadHarness visibility={visibility}>{ui}</AnswerPadHarness>)
  return {
    ...page,
    visibility,
    rerender: (next: ReactElement) =>
      page.rerender(<AnswerPadHarness visibility={visibility}>{next}</AnswerPadHarness>),
  }
}

export const answerPad = () =>
  document.querySelector<HTMLElement>('[data-component="answer-pad"]')

export const padKey = (key: string) =>
  document.querySelector<HTMLElement>(`[data-component="answer-pad"] [data-key="${key}"]`)

/** The pad's shape as drawn: which keys, and whether they take presses */
export const padState = () => ({
  keys: answerPad()?.getAttribute('data-keys') ?? null,
  enabled: answerPad()?.getAttribute('data-enabled') === 'true',
  collapsed: answerPad()?.getAttribute('data-collapsed') === 'true',
})

/** A finger landing on a key of the pad */
export function pressPadKey(key: string) {
  const el = padKey(key)
  if (!el) throw new Error(`no pad key ${key}`)
  act(() => {
    fireEvent.pointerDown(el, { button: 0 })
  })
}
