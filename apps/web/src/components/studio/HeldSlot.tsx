'use client'

// HeldSlot — a slot as tall as the tallest thing it can say.
//
// A note that swaps between sentences of different lengths ("Asking your
// printer…" until the printer answers, then a line about first-layer speed)
// would grow or shrink each time it swapped, and push every control under it.
// This keeps EVERY state mounted in the same grid cell: the cell sizes itself
// to the tallest of them at whatever width the rail has, the active one is
// shown, and the others hold their room invisibly. No measured or guessed
// heights — the browser's own layout does the holding.
//
// The hidden states are out of the accessibility tree (`aria-hidden`) and out
// of sight (`visibility: hidden`), so a screen reader hears only what is shown.
// Switching `active` mounts and unmounts nothing; it only changes which state
// is visible.

import type { CSSProperties, ReactNode } from 'react'

export interface HeldSlotProps<K extends string> {
  /** the state to show */
  active: K
  /** every state the slot can be in — each holds its room whether shown or not */
  states: Record<K, ReactNode>
  /** for `aria-describedby`: a control that waits can point at the slot saying
   *  why — only the shown state is in the accessibility tree */
  id?: string
  dataElement?: string
  style?: CSSProperties
}

export function HeldSlot<K extends string>({
  active,
  states,
  id,
  dataElement = 'studio-held-slot',
  style,
}: HeldSlotProps<K>) {
  return (
    <div
      id={id}
      data-component="studio-held-slot"
      data-element={dataElement}
      data-state={active}
      style={{ display: 'grid', minWidth: 0, ...style }}
    >
      {(Object.keys(states) as K[]).map((key) => {
        const shown = key === active
        return (
          <div
            key={key}
            data-state={key}
            data-active={shown || undefined}
            aria-hidden={shown ? undefined : true}
            style={{ gridArea: '1 / 1', minWidth: 0, visibility: shown ? 'visible' : 'hidden' }}
          >
            {states[key]}
          </div>
        )
      })}
    </div>
  )
}
