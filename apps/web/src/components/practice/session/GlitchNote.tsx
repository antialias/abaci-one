'use client'

/**
 * A glitch note (images 1, 2, 5; A23.1, A23.5): one 34 px line sized to its
 * text, a line icon, the locked copy and an underlined `Why?` that opens the
 * Why panel (image 3). No red, no modal, no warning icon, smaller than the
 * problem. Under the problem (`under`) or at the top of the session area
 * (`top`, image 5). The hold line (G4) is the same line with no Why.
 * Kind-blind; the copy is `glitchCopy.ts`.
 */

import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Z_INDEX } from '@/constants/zIndex'
import { css, cx } from '../../../../styled-system/css'
import { CloudIcon, RefreshIcon, SparkleIcon } from './GlitchIcons'
import { GlitchWhy } from './GlitchWhy'
import { type GlitchSaveState, HOLD_LINE, type NoteCopyId, noteText, WHY_LINK } from './glitchCopy'
import type { NotePlacement } from './glitches'

const INDIGO = '#4F46E5'
const GREEN = '#16A34A'

/** The gap between a note line and its Why panel */
const PANEL_GAP = 10

/**
 * Where an anchor is on screen, while `active`: measured after each render
 * and on resize or scroll (no timer). The notes' overlays are drawn in a
 * portal, fixed to it, so the session area's clipping cannot cut them.
 */
function useAnchorRect(ref: RefObject<HTMLElement | null>, active: boolean) {
  const [rect, setRect] = useState<DOMRect | null>(null)
  useLayoutEffect(() => {
    if (!active) return
    const next = ref.current?.getBoundingClientRect() ?? null
    setRect((was) =>
      was && next && was.top === next.top && was.left === next.left && was.width === next.width
        ? was
        : next
    )
  })
  useEffect(() => {
    if (!active) {
      setRect(null)
      return
    }
    const measure = () => setRect(ref.current?.getBoundingClientRect() ?? null)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [active, ref])
  return rect
}

/**
 * The pill every note line is drawn in. Sized to the approved images at their
 * own framing (1180 px, A25 (18)): 34 px tall with 11 px text under the
 * problem (image 1), 37 px with 12.5 px text for the top line (image 5).
 */
function lineClass(isDark: boolean, top: boolean) {
  return css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    maxWidth: '100%',
    borderRadius: '18px',
    border: '1px solid',
    borderColor: isDark ? '#3730A3' : '#C7D2FE',
    backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF',
    color: isDark ? '#E2E8F0' : '#334155',
    lineHeight: '1.3',
    // A narrow screen wraps the locked copy rather than cut it
    whiteSpace: 'normal',
    textAlign: 'left',
    animation: 'fadeIn 0.2s ease-out',
    _motionReduce: { animation: 'none' },
    ...(top
      ? { minHeight: '37px', paddingX: '16px', paddingY: '6px', fontSize: '12.5px' }
      : { minHeight: '34px', paddingX: '10px', paddingY: '6px', fontSize: '11px' }),
  })
}

/**
 * Bring a note into view when it appears, if something hides it: the session
 * area clips (`overflow: hidden`), and a tall problem can push the line past
 * it. `block: 'nearest'` scrolls the least; no timer.
 */
function revealIfHidden(el: HTMLElement | null) {
  if (!el || typeof window === 'undefined' || !el.scrollIntoView) return
  const r = el.getBoundingClientRect()
  if (r.width === 0 && r.height === 0) return
  let hidden = r.top < 0 || r.bottom > window.innerHeight
  for (let a = el.parentElement; a && !hidden; a = a.parentElement) {
    if (getComputedStyle(a).overflowY === 'visible') continue
    const box = a.getBoundingClientRect()
    hidden = r.top < box.top || r.bottom > box.bottom
  }
  if (hidden) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function NoteLine({
  icon,
  iconColor,
  isDark,
  top = false,
  children,
  className,
  ...data
}: {
  icon: ReactNode
  iconColor: string
  isDark: boolean
  top?: boolean
  children: ReactNode
  className?: string
} & Record<`data-${string}`, string | undefined>) {
  return (
    <div className={cx(lineClass(isDark, top), className)} role="status" {...data}>
      <span
        className={css({ display: 'inline-flex', flexShrink: 0 })}
        style={{ color: isDark && iconColor === INDIGO ? '#A5B4FC' : iconColor }}
      >
        {icon}
      </span>
      {children}
    </div>
  )
}

export interface GlitchNoteProps {
  copy: NoteCopyId
  glitchRef: string
  saveState: GlitchSaveState
  placement?: NotePlacement
  /** A late correction's problem number: the line names it (N1L, N2L) */
  itemNumber?: number
  isDark?: boolean
  /** Open the Why panel at first (stories, screenshots) */
  defaultOpen?: boolean
}

export function GlitchNote({
  copy,
  glitchRef,
  saveState,
  placement = 'under',
  itemNumber,
  isDark = false,
  defaultOpen = false,
}: GlitchNoteProps) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  // A new glitch closes the panel of the last one
  useEffect(() => setOpen(defaultOpen), [glitchRef, defaultOpen])

  const lineRef = useRef<HTMLDivElement | null>(null)
  const lineRect = useAnchorRect(lineRef, open)
  // A note that appears is seen (A25 (19))
  useEffect(() => revealIfHidden(lineRef.current), [glitchRef])
  // The panel's size, measured before paint (the first, unmeasured placement
  // is redrawn before the screen shows it)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [panelSize, setPanelSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = panelRef.current
    if (!open || !el) return
    const next = { width: el.offsetWidth, height: el.offsetHeight }
    setPanelSize((was) => (was.width === next.width && was.height === next.height ? was : next))
  })
  const place = (() => {
    if (!lineRect) return null
    const { area, avoid } = panelArea()
    return panelPlacement(lineRect, panelSize, area, avoid)
  })()

  const line = (
    <div
      ref={lineRef}
      data-component="glitch-note"
      data-placement={placement}
      data-copy={copy}
      data-ref={glitchRef}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        maxWidth: '100%',
      })}
    >
      <NoteLine
        icon={copy === 'N2' ? <SparkleIcon /> : <RefreshIcon />}
        iconColor={copy === 'N2' ? GREEN : INDIGO}
        isDark={isDark}
        top={placement === 'top'}
        data-element="glitch-note-line"
      >
        <span data-element="glitch-note-text" className={css({ minWidth: 0 })}>
          {noteText(copy, itemNumber)}
        </span>
        <button
          type="button"
          data-action="glitch-why"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((was) => !was)}
          className={css({
            flexShrink: 0,
            padding: 0,
            border: 'none',
            background: 'none',
            font: 'inherit',
            color: isDark ? '#A5B4FC' : INDIGO,
            textDecoration: 'underline',
            textUnderlineOffset: '2px',
            cursor: 'pointer',
            _focusVisible: { outline: '2px solid #6366F1', outlineOffset: '2px' },
          })}
        >
          {WHY_LINK}
        </button>
      </NoteLine>
      {open &&
        place &&
        createPortal(
          <div
            ref={panelRef}
            data-element="glitch-why-layer"
            data-side={place.side}
            style={{
              position: 'fixed',
              left: place.left,
              top: place.top,
              zIndex: Z_INDEX.POPOVER,
            }}
          >
            <GlitchWhy
              id={panelId}
              copy={copy}
              glitchRef={glitchRef}
              saveState={saveState}
              isDark={isDark}
              caret={place.side === 'below' ? 'up' : 'down'}
              caretX={place.caretX}
            />
          </div>,
          document.body
        )}
    </div>
  )
  return placement === 'top' ? <GlitchTopLayer>{line}</GlitchTopLayer> : line
}

/** The screen's margin the Why panel keeps */
const EDGE = 8

/** A box on screen */
export interface Box {
  top: number
  bottom: number
  left: number
  right: number
}

/**
 * Where the Why panel goes (A23.5, A25 (20)): below its note as image 3
 * draws it when it fits, else above when that fits, else on the side with
 * more room. It fits a side when it stays inside `area` (the screen under
 * the student row) and clear of the floating chrome in `avoid` (the abacus
 * button); it never leaves the screen, and its caret stays on the note.
 */
export function panelPlacement(
  line: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'width'>,
  panel: { width: number; height: number },
  area: Box,
  avoid: Box[] = []
): { side: 'below' | 'above'; top: number; left: number; caretX: number } {
  const centre = line.left + line.width / 2
  const left = Math.max(
    area.left + EDGE,
    Math.min(centre - panel.width / 2, area.right - EDGE - panel.width)
  )
  const right = left + panel.width
  // Each side's room: up to the area's edge or the first chrome in the way
  let floor = area.bottom - EDGE
  let ceiling = area.top + EDGE
  for (const box of avoid) {
    if (box.right <= left || box.left >= right) continue
    if (box.top >= line.bottom) floor = Math.min(floor, box.top - EDGE)
    if (box.bottom <= line.top) ceiling = Math.max(ceiling, box.bottom + EDGE)
  }
  const roomBelow = floor - (line.bottom + PANEL_GAP)
  const roomAbove = line.top - PANEL_GAP - ceiling
  const side =
    panel.height <= roomBelow || (panel.height > roomAbove && roomBelow >= roomAbove)
      ? 'below'
      : 'above'
  const wanted = side === 'below' ? line.bottom + PANEL_GAP : line.top - PANEL_GAP - panel.height
  const top = Math.max(area.top + EDGE, Math.min(wanted, area.bottom - EDGE - panel.height))
  const caretX = Math.max(16, Math.min(centre - left, panel.width - 16))
  return { side, top, left, caretX }
}

/**
 * Floating chrome the Why panel keeps clear of: the abacus (off the session
 * screen a floating button; on it, A44, the answer pad's abacus face)
 */
const FLOATING_CHROME_SELECTOR = '[data-component="my-abacus"]'

/** The screen below the student row, and the floating chrome in it */
function panelArea(): { area: Box; avoid: Box[] } {
  const chrome = document.querySelector(CHROME_SELECTOR)?.getBoundingClientRect()
  const area = {
    top: Math.max(0, chrome?.bottom ?? 0),
    bottom: window.innerHeight,
    left: 0,
    right: window.innerWidth,
  }
  const avoid = Array.from(document.querySelectorAll(FLOATING_CHROME_SELECTOR))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
  return { area, avoid }
}

/** The sticky chrome above the session area: the student row and its focus strip */
const CHROME_SELECTOR = '[data-component="practice-sub-nav"]'

/** The top line's distance below the chrome (image 5) */
const TOP_GAP = 12

/**
 * The top line (image 5, A25 (21)): centred at the top of the session area,
 * just below the student row's focus strip. The line is drawn in a fixed
 * layer at whichever is lower, the area's top or the chrome's bottom (one
 * line since the shell stacks the area under the bar, Gitea #51), so it
 * covers no chrome and the area's clipping cannot cut it.
 */
function GlitchTopLayer({ children }: { children: ReactNode }) {
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const anchor = useAnchorRect(anchorRef, true)
  const [chromeBottom, setChromeBottom] = useState(0)
  useLayoutEffect(() => {
    const bottom = document.querySelector(CHROME_SELECTOR)?.getBoundingClientRect().bottom ?? 0
    setChromeBottom((was) => (was === bottom ? was : bottom))
  })
  return (
    <>
      <div ref={anchorRef} data-element="glitch-top-anchor" />
      {anchor &&
        createPortal(
          <div
            data-element="glitch-top-layer"
            style={{
              position: 'fixed',
              top: Math.max(anchor.top, chromeBottom) + TOP_GAP,
              // The session area's width, so the line keeps its one row
              left: Math.max(0, anchor.left),
              width: Math.min(anchor.width, window.innerWidth),
              display: 'flex',
              justifyContent: 'center',
              paddingInline: 8,
              boxSizing: 'border-box',
              pointerEvents: 'none',
              zIndex: Z_INDEX.POPOVER,
            }}
          >
            <div style={{ pointerEvents: 'auto', maxWidth: '100%' }}>{children}</div>
          </div>,
          document.body
        )}
    </>
  )
}

/** G4: the hold line under the feedback, while a step the server decides waits for its save */
export function GlitchHoldLine({ isDark = false }: { isDark?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => revealIfHidden(ref.current), [])
  return (
    <div
      ref={ref}
      data-component="glitch-hold-line"
      className={css({ display: 'flex', justifyContent: 'center', maxWidth: '100%' })}
    >
      <NoteLine icon={<CloudIcon />} iconColor={INDIGO} isDark={isDark}>
        <span>{HOLD_LINE}</span>
      </NoteLine>
    </div>
  )
}
