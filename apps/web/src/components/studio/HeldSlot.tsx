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

/**
 * HeldLabel — a button's label that keeps the width of its longest wording.
 *
 * A button whose words the printer can swap by itself ("Print in one job" ↔
 * "Split at the feet" when two-stage stops being offered) would change width
 * with them, and slide its own edge a few pixels under the pointer. Every
 * wording sits in one inline grid cell, so the button is as wide as the longest
 * whichever one shows. Spans only: it goes inside a `<button>`.
 */
export function HeldLabel<K extends string>({
  active,
  labels,
}: {
  active: K
  labels: Record<K, string>
}) {
  return (
    <span data-component="studio-held-label" style={{ display: 'inline-grid' }}>
      {(Object.keys(labels) as K[]).map((key) => {
        const shown = key === active
        return (
          <span
            key={key}
            data-active={shown || undefined}
            aria-hidden={shown ? undefined : true}
            style={{ gridArea: '1 / 1', visibility: shown ? 'visible' : 'hidden' }}
          >
            {labels[key]}
          </span>
        )
      })}
    </span>
  )
}
