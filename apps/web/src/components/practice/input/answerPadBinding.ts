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
 * one `keydown` listener (`answerPadVisibility.ts`) and the face the kid
 * chose (`answerPadFace.ts`, A44): the keys, or the abacus in their place
 * where the bound view offers it. A view can also put something of its own
 * in the keys' place (A46): arithmetic's help, or Counting by's picture,
 * drawn through `AnswerPadSlot` (a portal into the pad's digit block).
 */

import {
  createContext,
  createElement,
  type Dispatch,
  type MutableRefObject,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  type AnswerPadFace,
  type AnswerPadFaceStore,
  answerPadFace,
  useAnswerPadFaceChoice,
} from './answerPadFace'
import {
  type AnswerPadVisibility,
  answerPadVisibility,
  useAnswerPadHidden,
} from './answerPadVisibility'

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

/**
 * The abacus face (A44): the abacus in the digit keys' place, over the
 * view's answer. Offered by every kind but Visualize and Read the abacus.
 */
export interface AnswerPadAbacus {
  /** What the beads show: the answer as it stands, or the kind's own number when there is none */
  value: number
  /** The beads moved: the answer is now their number, 0 included */
  onChange(value: number): void
  /** Nothing typed: ⌫ on the abacus face goes to the kind's own ⌫ */
  empty: boolean
  /** ⌫ on the abacus face with something typed: the answer is cleared */
  onClear(): void
  /** Rods: the answer's width */
  columns: number
}

/**
 * Something of the view's own in the digit keys' place (A46), drawn with
 * `AnswerPadSlot`; it covers whichever face the kid chose, and the pad's
 * outer size does not change:
 * - `help`: ✕ in the ⌫ cell closes it (`onClose`); ✓ is the keys' ✓
 * - `picture`: ✓ beside it is the only key (the view's `onSubmit`); the ⌫
 *   cell is empty
 */
export type AnswerPadSlot = { kind: 'help'; onClose(): void } | { kind: 'picture' }

/** The slot's flavour, as the pad draws it */
export type AnswerPadSlotKind = AnswerPadSlot['kind']

/** What the pad shows in the digit keys' place: the chosen face, or the view's slot */
export type AnswerPadShown = AnswerPadFace | AnswerPadSlotKind

export interface AnswerPadBinding {
  keys: AnswerPadKeys
  /** Keys take presses; false = drawn dimmed, as between items */
  enabled: boolean
  onDigit(digit: string): void
  onBackspace(): void
  onSubmit(): void
  /** The abacus face, where the view offers it; absent = the keys only */
  abacus?: AnswerPadAbacus
  /** The view's help or picture in the keys' place (A46); absent = the face */
  slot?: AnswerPadSlot
}

/** What the abacus face draws: the beads' number and the rods */
export interface AnswerPadAbacusShape {
  value: number
  columns: number
}

/** What the pad draws: the binding's shape, without its callbacks */
export interface AnswerPadShape {
  /** Someone is bound */
  bound: boolean
  keys: AnswerPadKeys
  enabled: boolean
  /**
   * The abacus the bound view offers; with nothing bound, the last one, so
   * the face stays in place (dimmed) between items
   */
  abacus: AnswerPadAbacusShape | null
  /** The view's help or picture in the keys' place (A46) */
  slot: AnswerPadSlotKind | null
}

/** A key of the pad: a digit, ⌫ or ✓ */
export type AnswerPadKey = string | 'backspace' | 'submit'

const UNBOUND: AnswerPadShape = {
  bound: false,
  keys: 'full',
  enabled: false,
  abacus: null,
  slot: null,
}

interface Registry {
  set(owner: object, binding: AnswerPadBinding | null): void
  clear(owner: object): void
  press(key: AnswerPadKey, face?: AnswerPadShown): void
  /** The abacus face's beads moved */
  moveBeads(value: number): void
  visibility: AnswerPadVisibility
  face: AnswerPadFaceStore
}

const RegistryContext = createContext<Registry | null>(null)
const ShapeContext = createContext<AnswerPadShape>(UNBOUND)

/** The pad's slot in the digit block (A46): where `AnswerPadSlot` draws, and its setter for the pad */
interface SlotTarget {
  el: HTMLElement | null
  set: Dispatch<HTMLElement | null>
}
const SlotTargetContext = createContext<SlotTarget>({ el: null, set: () => {} })

function shapeOf(binding: AnswerPadBinding | null, prev: AnswerPadShape): AnswerPadShape {
  if (!binding) return { ...UNBOUND, abacus: prev.abacus }
  const { abacus } = binding
  return {
    bound: true,
    keys: binding.keys,
    enabled: binding.enabled,
    abacus: abacus ? { value: abacus.value, columns: abacus.columns } : null,
    slot: binding.slot?.kind ?? null,
  }
}

function sameShape(a: AnswerPadShape, b: AnswerPadShape): boolean {
  return (
    a.bound === b.bound &&
    a.keys === b.keys &&
    a.enabled === b.enabled &&
    a.abacus?.value === b.abacus?.value &&
    a.abacus?.columns === b.abacus?.columns &&
    a.slot === b.slot
  )
}

/** The beads can move: the abacus face of a view that types an answer */
function beadsLive(binding: AnswerPadBinding): binding is AnswerPadBinding & {
  abacus: AnswerPadAbacus
} {
  return (
    binding.enabled &&
    binding.abacus !== undefined &&
    (binding.keys === 'full' || binding.keys === 'digits')
  )
}

/**
 * Calls the binding's handler for a pressed key, if the binding takes it.
 * With the view's help in the keys' place ⌫'s cell is its ✕ and ✓ is the
 * keys' ✓; with its picture ✓ is the only key, and the view's (A46). On
 * the abacus face ⌫ clears the answer (with nothing typed it is the kind's
 * own ⌫, as on the keys: Divide's steps back to the quotient) and ✓ answers
 * with the beads, Friends' too (its keys face answers on the digit and has no ✓)
 */
function pressOn(
  binding: AnswerPadBinding | null,
  key: AnswerPadKey,
  face: AnswerPadShown = 'keys'
): void {
  if (!binding || !binding.enabled) return
  const slot = binding.slot
  if (slot && (face === 'help' || face === 'picture')) {
    if (slot.kind !== face) return
    if (key === 'submit') {
      if (slot.kind === 'picture' || binding.keys === 'full' || binding.keys === 'tick') {
        binding.onSubmit()
      }
    } else if (key === 'backspace' && slot.kind === 'help') {
      slot.onClose()
    }
    return
  }
  if (face === 'abacus' && binding.abacus) {
    if (key === 'submit') {
      if (binding.keys !== 'none') binding.onSubmit()
    } else if (key === 'backspace') {
      if (!beadsLive(binding)) return
      if (!binding.abacus.empty) binding.abacus.onClear()
      else if (binding.keys === 'full') binding.onBackspace()
    }
    return
  }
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
  face = answerPadFace,
  latchTarget,
}: {
  children: ReactNode
  /** The keyboard latch (the browser's own by default) */
  visibility?: AnswerPadVisibility
  /** The face the kid chose (the browser's own by default) */
  face?: AnswerPadFaceStore
  /** Where the latch listens (the document by default) */
  latchTarget?: Document
}) {
  const bindingRef: MutableRefObject<AnswerPadBinding | null> = useRef(null)
  const ownerRef = useRef<object | null>(null)
  const [shape, setShape] = useState<AnswerPadShape>(UNBOUND)
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null)
  const slotTarget = useMemo<SlotTarget>(() => ({ el: slotEl, set: setSlotEl }), [slotEl])

  const registry = useMemo<Registry>(() => {
    const publish = (binding: AnswerPadBinding | null) => {
      bindingRef.current = binding
      setShape((prev) => {
        const next = shapeOf(binding, prev)
        return sameShape(prev, next) ? prev : next
      })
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
      press(key, at) {
        pressOn(bindingRef.current, key, at)
      },
      moveBeads(value) {
        const binding = bindingRef.current
        // Only a move: the beads saying back the number they were given is not one
        if (binding && beadsLive(binding) && value !== binding.abacus.value) {
          binding.abacus.onChange(value)
        }
      },
      visibility,
      face,
    }
  }, [visibility, face])

  useEffect(() => visibility.attachLatch(latchTarget ?? document), [visibility, latchTarget])

  return createElement(
    RegistryContext.Provider,
    { value: registry },
    createElement(
      ShapeContext.Provider,
      { value: shape },
      createElement(SlotTargetContext.Provider, { value: slotTarget }, children)
    )
  )
}

/**
 * Draws a view's help or picture in the pad's digit block (A46), while the
 * view's binding carries a `slot`: a portal, so what it draws keeps the
 * view's own tree (its state, its contexts). Nothing while the pad has no
 * slot drawn (no binding with one, or no pad).
 */
export function AnswerPadSlot({ children }: { children: ReactNode }) {
  const { el } = useContext(SlotTargetContext)
  return el ? createPortal(children, el) : null
}

/** The pad's side of the slot: the ref for the element the slot draws into */
export function useAnswerPadSlotTarget(): Dispatch<HTMLElement | null> {
  return useContext(SlotTargetContext).set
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
  press(key: AnswerPadKey, face?: AnswerPadShown): void
  moveBeads(value: number): void
  visibility: AnswerPadVisibility
  face: AnswerPadFaceStore
} {
  const registry = useContext(RegistryContext)
  const shape = useContext(ShapeContext)
  return {
    ...shape,
    press: registry ? registry.press : noPress,
    moveBeads: registry ? registry.moveBeads : noPress,
    visibility: registry ? registry.visibility : answerPadVisibility,
    face: registry ? registry.face : answerPadFace,
  }
}

function noPress(): void {}

/** The face the pad draws: the chosen one where the view offers the abacus, else the keys */
export function shownFaceOf(
  choice: AnswerPadFace,
  abacus: AnswerPadAbacusShape | null
): AnswerPadFace {
  return choice === 'abacus' && abacus !== null ? 'abacus' : 'keys'
}

/** What the pad draws in the keys' place: the view's slot over the face (A46) */
export function shownOf(
  choice: AnswerPadFace,
  abacus: AnswerPadAbacusShape | null,
  slot: AnswerPadSlotKind | null
): AnswerPadShown {
  return slot ?? shownFaceOf(choice, abacus)
}

/**
 * A view's side of the face (A44): whether the kid is answering on the pad's
 * abacus now (chosen, offered, and the pad not hidden by a typed key), and
 * the choice itself (the teacher's show / hide abacus).
 */
export function useAnswerPadFace(): {
  abacusShown: boolean
  choose(face: AnswerPadFace): void
} {
  const { abacus, slot, visibility, face } = useAnswerPadBinding()
  const choice = useAnswerPadFaceChoice(face)
  const hidden = useAnswerPadHidden(visibility)
  return {
    abacusShown: !hidden && shownOf(choice, abacus, slot) === 'abacus',
    choose: face.set,
  }
}

/**
 * The abacus face over a typed answer: the beads show the number typed
 * (`untyped`, 0 by default, while nothing is) and moving them types their
 * number, 0 included; ⌫ clears it. `columns` is the answer's width; the pad
 * adds a rod for a longer number typed.
 */
export function typedAbacus(
  typed: string,
  setTyped: (typed: string) => void,
  columns: number,
  untyped = 0
): AnswerPadAbacus {
  const value = Number(typed)
  return {
    value: typed !== '' && Number.isFinite(value) ? value : untyped,
    onChange: (next) => setTyped(String(next)),
    empty: typed === '',
    onClear: () => setTyped(''),
    columns,
  }
}

/** Rods for numbers: the widest one's digits, at least one */
export function abacusColumnsOf(...numbers: number[]): number {
  let widest = 1
  for (const n of numbers) {
    if (Number.isFinite(n)) widest = Math.max(widest, String(Math.abs(Math.round(n))).length)
  }
  return widest
}
