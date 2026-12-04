/**
 * The answer pad's binding (plan of record A40): the practice shell owns the
 * one on-screen pad and its region; a kind's view (or the browse preview)
 * says what the pad is for it now. With no binding, or `enabled: false`, the
 * pad is drawn dimmed in place, so its keys never move between items, kinds,
 * help, feedback and pauses.
 *
 * The provider keeps the latest binding in a ref (presses never call a stale
 * closure) and its shape (`bound`, `keys`, `enabled`) in state, so the pad
 * re-renders only when the shape changes. It also owns the keyboard latch's
 * one `keydown` listener (`answerPadVisibility.ts`).
 */

import {
  createContext,
  createElement,
  type MutableRefObject,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type AnswerPadVisibility, answerPadVisibility } from './answerPadVisibility'

export type AnswerPadKeys =
  /** Digits, ⌫ and ✓ (every kind but Friends) */
  | 'full'
  /** Friends: the ten digits; the ⌫ and ✓ cells stay empty, in place */
  | 'digits'
  /** Counting by's fix stage: digits and ⌫ dimmed, ✓ live (the tick) */
  | 'tick'
  /**
   * The region yields: the pad is not drawn and its room goes to the item
   * (multiply and divide while StepHelp is open; only there)
   */
  | 'none'

export interface AnswerPadBinding {
  keys: AnswerPadKeys
  /** Keys take presses; false = drawn dimmed, as between items */
  enabled: boolean
  onDigit(digit: string): void
  onBackspace(): void
  onSubmit(): void
}

/** What the pad draws: the binding's shape, without its callbacks */
export interface AnswerPadShape {
  /** Someone is bound */
  bound: boolean
  keys: AnswerPadKeys
  enabled: boolean
}

/** A key of the pad: a digit, ⌫ or ✓ */
export type AnswerPadKey = string | 'backspace' | 'submit'

const UNBOUND: AnswerPadShape = { bound: false, keys: 'full', enabled: false }

interface Registry {
  set(owner: object, binding: AnswerPadBinding | null): void
  clear(owner: object): void
  press(key: AnswerPadKey): void
  visibility: AnswerPadVisibility
}

const RegistryContext = createContext<Registry | null>(null)
const ShapeContext = createContext<AnswerPadShape>(UNBOUND)

function shapeOf(binding: AnswerPadBinding | null): AnswerPadShape {
  return binding ? { bound: true, keys: binding.keys, enabled: binding.enabled } : UNBOUND
}

function sameShape(a: AnswerPadShape, b: AnswerPadShape): boolean {
  return a.bound === b.bound && a.keys === b.keys && a.enabled === b.enabled
}

/** Calls the binding's handler for a pressed key, if the binding takes it */
function pressOn(binding: AnswerPadBinding | null, key: AnswerPadKey): void {
  if (!binding || !binding.enabled) return
  if (key === 'submit') {
    if (binding.keys === 'full' || binding.keys === 'tick') binding.onSubmit()
  } else if (key === 'backspace') {
    if (binding.keys === 'full') binding.onBackspace()
  } else if (/^[0-9]$/.test(key)) {
    if (binding.keys === 'full' || binding.keys === 'digits') binding.onDigit(key)
  }
}

export function AnswerPadProvider({
  children,
  visibility = answerPadVisibility,
  latchTarget,
}: {
  children: ReactNode
  /** The keyboard latch (the browser's own by default) */
  visibility?: AnswerPadVisibility
  /** Where the latch listens (the document by default) */
  latchTarget?: Document
}) {
  const bindingRef: MutableRefObject<AnswerPadBinding | null> = useRef(null)
  const ownerRef = useRef<object | null>(null)
  const [shape, setShape] = useState<AnswerPadShape>(UNBOUND)

  const registry = useMemo<Registry>(() => {
    const publish = (binding: AnswerPadBinding | null) => {
      bindingRef.current = binding
      const next = shapeOf(binding)
      setShape((prev) => (sameShape(prev, next) ? prev : next))
    }
    return {
      set(owner, binding) {
        if (binding === null) {
          if (ownerRef.current === owner) {
            ownerRef.current = null
            publish(null)
          }
          return
        }
        if (
          process.env.NODE_ENV !== 'production' &&
          ownerRef.current !== null &&
          ownerRef.current !== owner
        ) {
          console.warn('[AnswerPad] two views bound the pad at once; the last one wins')
        }
        ownerRef.current = owner
        publish(binding)
      },
      clear(owner) {
        if (ownerRef.current !== owner) return
        ownerRef.current = null
        publish(null)
      },
      press(key) {
        pressOn(bindingRef.current, key)
      },
      visibility,
    }
  }, [visibility])

  useEffect(
    () => visibility.attachLatch(latchTarget ?? document),
    [visibility, latchTarget]
  )

  return createElement(
    RegistryContext.Provider,
    { value: registry },
    createElement(ShapeContext.Provider, { value: shape }, children)
  )
}

/**
 * A kind's view (or the preview) says what the pad is for it now; null =
 * nothing listens (the pad is drawn dimmed). Registers on mount, follows
 * every render (the latest callbacks are the ones a press calls), clears on
 * unmount. Outside a provider it does nothing.
 */
export function useAnswerPad(binding: AnswerPadBinding | null): void {
  const registry = useContext(RegistryContext)
  const ownerRef = useRef<object>({})

  // Every commit: the latest binding (a shape change re-renders the pad; a
  // callback change only replaces the ref the next press reads)
  useLayoutEffect(() => {
    registry?.set(ownerRef.current, binding)
  })

  useLayoutEffect(() => {
    const owner = ownerRef.current
    return () => registry?.clear(owner)
  }, [registry])
}

/** The pad's side: the binding's shape, and the press that reaches it */
export function useAnswerPadBinding(): AnswerPadShape & {
  press(key: AnswerPadKey): void
  visibility: AnswerPadVisibility
} {
  const registry = useContext(RegistryContext)
  const shape = useContext(ShapeContext)
  return {
    ...shape,
    press: registry ? registry.press : noPress,
    visibility: registry ? registry.visibility : answerPadVisibility,
  }
}

function noPress(): void {}
