/**
 * Test help for the answer pad (A40): a provider with its own in-memory
 * latch and face choice (A44) and a pad in the tree, so a test can press
 * `[data-key="7"]` and `[data-action="submit"]` as a kid's finger would
 * (pointerdown).
 *
 * A test that renders the pad mocks `@/contexts/ThemeContext`; one that
 * shows the abacus face mocks the dock with `AbacusDockStub`
 * (`./abacusDockStub`).
 */
import { act, fireEvent, render, type RenderResult } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { AnswerPad } from '../AnswerPad'
import { AnswerPadProvider } from '../answerPadBinding'
import { type AnswerPadFaceStore, createAnswerPadFaceStore } from '../answerPadFace'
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

/** A face choice held in memory (A44): 'abacus' to start on the abacus */
export function memoryFace(initial?: 'keys' | 'abacus'): AnswerPadFaceStore {
  const storage = memoryStorage(initial === 'abacus' ? { 'abaci.answerPadFace': 'abacus' } : {})
  return createAnswerPadFaceStore(() => storage)
}

export function AnswerPadHarness({
  children,
  visibility,
  face,
}: {
  children: ReactNode
  visibility: AnswerPadVisibility
  face: AnswerPadFaceStore
}) {
  return (
    <AnswerPadProvider visibility={visibility} face={face}>
      {children}
      <AnswerPad placement="below" />
    </AnswerPadProvider>
  )
}

/** Renders `ui` with a provider and a pad; `rerender` keeps both */
export function renderWithAnswerPad(
  ui: ReactElement,
  visibility: AnswerPadVisibility = memoryVisibility(),
  face: AnswerPadFaceStore = memoryFace()
): RenderResult & { visibility: AnswerPadVisibility; face: AnswerPadFaceStore } {
  const harness = (node: ReactNode) => (
    <AnswerPadHarness visibility={visibility} face={face}>
      {node}
    </AnswerPadHarness>
  )
  const page = render(harness(ui))
  return {
    ...page,
    visibility,
    face,
    rerender: (next: ReactNode) => page.rerender(harness(next)),
  }
}

export const answerPad = () => document.querySelector<HTMLElement>('[data-component="answer-pad"]')

export const padKey = (key: string) =>
  document.querySelector<HTMLElement>(`[data-component="answer-pad"] [data-key="${key}"]`)

/** The pad's shape as drawn: which keys, and whether they take presses */
export const padState = () => ({
  keys: answerPad()?.getAttribute('data-keys') ?? null,
  enabled: answerPad()?.getAttribute('data-enabled') === 'true',
  collapsed: answerPad()?.getAttribute('data-collapsed') === 'true',
})

/** The face the pad shows (A44): 'keys' or 'abacus' */
export const padFace = () => answerPad()?.getAttribute('data-face') ?? null

/** A finger landing on a key of the pad */
export function pressPadKey(key: string) {
  const el = padKey(key)
  if (!el) throw new Error(`no pad key ${key}`)
  act(() => {
    fireEvent.pointerDown(el, { button: 0 })
  })
}
