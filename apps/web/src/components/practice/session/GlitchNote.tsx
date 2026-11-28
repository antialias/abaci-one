'use client'

/**
 * A glitch note (images 1, 2, 5; A23.1, A23.5): one 40 px line sized to its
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
import { type GlitchSaveState, HOLD_LINE, NOTE_COPY, type NoteCopyId, WHY_LINK } from './glitchCopy'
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

/** The pill every note line is drawn in */
function lineClass(isDark: boolean) {
  return css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '10px',
    height: '40px',
    maxWidth: '100%',
    paddingX: '18px',
    borderRadius: '9999px',
    border: '1px solid',
    borderColor: isDark ? '#3730A3' : '#C7D2FE',
    backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF',
    color: isDark ? '#E2E8F0' : '#334155',
    fontSize: '15px',
    lineHeight: '1.2',
    whiteSpace: 'nowrap',
    animation: 'fadeIn 0.2s ease-out',
    _motionReduce: { animation: 'none' },
  })
}

function NoteLine({
  icon,
  iconColor,
  isDark,
  children,
  className,
  ...data
}: {
  icon: ReactNode
  iconColor: string
  isDark: boolean
  children: ReactNode
  className?: string
} & Record<`data-${string}`, string | undefined>) {
  return (
    <div className={cx(lineClass(isDark), className)} role="status" {...data}>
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
  isDark?: boolean
  /** Open the Why panel at first (stories, screenshots) */
  defaultOpen?: boolean
}

export function GlitchNote({
  copy,
  glitchRef,
  saveState,
  placement = 'under',
  isDark = false,
  defaultOpen = false,
}: GlitchNoteProps) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  // A new glitch closes the panel of the last one
  useEffect(() => setOpen(defaultOpen), [glitchRef, defaultOpen])

  const lineRef = useRef<HTMLDivElement | null>(null)
  const lineRect = useAnchorRect(lineRef, open)
  // Below the line (image 3), or above it when the screen has no room below
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [panelHeight, setPanelHeight] = useState(0)
  useLayoutEffect(() => {
    if (open && panelRef.current) setPanelHeight(panelRef.current.offsetHeight)
  })
  const below =
    !lineRect ||
    typeof window === 'undefined' ||
    lineRect.bottom + PANEL_GAP + panelHeight <= window.innerHeight ||
    lineRect.top - PANEL_GAP - panelHeight < 0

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
        data-element="glitch-note-line"
      >
        <span
          data-element="glitch-note-text"
          className={css({ overflow: 'hidden', textOverflow: 'ellipsis' })}
        >
          {NOTE_COPY[copy]}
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
        lineRect &&
        createPortal(
          <div
            ref={panelRef}
            data-element="glitch-why-layer"
            style={{
              position: 'fixed',
              left: lineRect.left + lineRect.width / 2,
              top: below ? lineRect.bottom + PANEL_GAP : lineRect.top - PANEL_GAP - panelHeight,
              transform: 'translateX(-50%)',
              zIndex: Z_INDEX.POPOVER,
            }}
          >
            <GlitchWhy
              id={panelId}
              copy={copy}
              glitchRef={glitchRef}
              saveState={saveState}
              isDark={isDark}
              caret={below ? 'up' : 'down'}
            />
          </div>,
          document.body
        )}
    </div>
  )
  return placement === 'top' ? <GlitchTopLayer>{line}</GlitchTopLayer> : line
}

/**
 * The top line (image 5): fixed over the top edge of the session area, so
 * the bars above it (the HUD, a focus banner) cannot cover it. A zero-height
 * anchor marks where the session area starts.
 */
function GlitchTopLayer({ children }: { children: ReactNode }) {
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const rect = useAnchorRect(anchorRef, true)
  return (
    <div ref={anchorRef} data-element="glitch-top-anchor" style={{ height: 0 }}>
      {rect &&
        createPortal(
          <div
            data-element="glitch-top-layer"
            style={{
              position: 'fixed',
              // Straddling the edge, as image 5 sits on the HUD's border
              top: Math.max(0, rect.top - 20),
              left: rect.left + rect.width / 2,
              transform: 'translateX(-50%)',
              maxWidth: 'calc(100vw - 2rem)',
              zIndex: Z_INDEX.POPOVER,
            }}
          >
            {children}
          </div>,
          document.body
        )}
    </div>
  )
}

/** G4: the hold line under the feedback, while a step the server decides waits for its save */
export function GlitchHoldLine({ isDark = false }: { isDark?: boolean }) {
  return (
    <div
      data-component="glitch-hold-line"
      className={css({ display: 'flex', justifyContent: 'center', maxWidth: '100%' })}
    >
      <NoteLine icon={<CloudIcon />} iconColor={INDIGO} isDark={isDark}>
        <span>{HOLD_LINE}</span>
      </NoteLine>
    </div>
  )
}
