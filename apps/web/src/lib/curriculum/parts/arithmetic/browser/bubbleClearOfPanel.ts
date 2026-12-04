'use client'

import { useCallback, useEffect, useState } from 'react'

/** A box as `getBoundingClientRect` gives it */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** The help panel's ✕ sits 8px out over its top right corner */
export const PANEL_CLOSE_OVERHANG_PX = 8

/**
 * Whether the bead bubble, where it is placed, meets the help panel: its text
 * or the ✕ over its top right corner. Touching edges do not meet
 */
export function bubbleMeetsPanel(
  bubble: Box,
  panel: Box,
  overhang: number = PANEL_CLOSE_OVERHANG_PX
): boolean {
  return (
    bubble.left < panel.right + overhang &&
    bubble.right > panel.left &&
    bubble.top < panel.bottom &&
    bubble.bottom > panel.top - overhang
  )
}

/**
 * Whether the bead bubble, as Radix has placed it, meets the help panel (A41).
 * Hidden with `visibility`, the bubble keeps its place, so this is asked again
 * whenever either can have moved: Radix places the bubble again (its
 * wrapper's style), the card scrolls, or the card, the panel or the bubble
 * change size. Returns the ref for the bubble's content and the answer.
 */
export function useBubbleMeetsPanel(panel: HTMLElement | null, card: HTMLElement | null) {
  const [bubble, setBubble] = useState<HTMLElement | null>(null)
  const [meets, setMeets] = useState(false)
  const bubbleRef = useCallback((el: HTMLElement | null) => setBubble(el), [])

  useEffect(() => {
    if (!bubble || !panel) {
      setMeets(false)
      return
    }
    const check = () =>
      setMeets(bubbleMeetsPanel(bubble.getBoundingClientRect(), panel.getBoundingClientRect()))
    check()
    const placed = new MutationObserver(check)
    if (bubble.parentElement)
      placed.observe(bubble.parentElement, { attributes: true, attributeFilter: ['style'] })
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    sized?.observe(bubble)
    sized?.observe(panel)
    if (card) sized?.observe(card)
    card?.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    return () => {
      placed.disconnect()
      sized?.disconnect()
      card?.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
    }
  }, [bubble, panel, card])

  return { bubbleRef, meets }
}
