'use client'

/**
 * The answer pad (plan of record A40): the one on-screen number pad of a
 * practice session, drawn by the shell in its own region. Plain buttons in a
 * fixed 4 × 4 grid (`AnswerPad.css`); what a press does is the bound kind's
 * (`answerPad.ts`). A key answers on the finger's landing (pointerdown), not
 * its lift, and never repeats.
 */

import {
  type CSSProperties,
  type PointerEvent,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react'
import { useMyAbacus } from '@/contexts/MyAbacusContext'
import { useTheme } from '@/contexts/ThemeContext'
import { type AnswerPadKey, useAnswerPadBinding } from './answerPadBinding'
import { useAnswerPadHidden } from './answerPadVisibility'
import './AnswerPad.css'

export type AnswerPadPlacement = 'below' | 'right'

/** Sideways: the pad goes to the problem's right (the session body turns to a row, same query) */
export const ANSWER_PAD_SIDEWAYS_QUERY = '(orientation: landscape)'

function subscribeOrientation(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const query = window.matchMedia(ANSWER_PAD_SIDEWAYS_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function placementNow(): AnswerPadPlacement {
  if (typeof window === 'undefined' || !window.matchMedia) return 'below'
  return window.matchMedia(ANSWER_PAD_SIDEWAYS_QUERY).matches ? 'right' : 'below'
}

/** Where the pad sits now: right on a sideways screen, else below (a media-query event, no polling) */
export function useAnswerPadPlacement(): AnswerPadPlacement {
  return useSyncExternalStore(subscribeOrientation, placementNow, () => 'below')
}

/** The pad's theme, as custom properties: ✓ solid green with a white check, ⌫ neutral grey */
function padThemeVars(isDark: boolean): CSSProperties {
  return {
    '--pad-bg': isDark ? '#1a1a1a' : '#f5f5f5',
    '--pad-edge': isDark ? '#374151' : '#d1d5db',
    '--pad-btn-bg': isDark ? '#374151' : '#ffffff',
    '--pad-btn-color': isDark ? '#f3f4f6' : '#1f2937',
    '--pad-btn-border': isDark ? '#4b5563' : '#d1d5db',
    '--pad-btn-shadow': isDark ? '0 2px 0 #1f2937' : '0 2px 0 #9ca3af',
    '--pad-bksp-bg': isDark ? '#475569' : '#e2e8f0',
    '--pad-bksp-color': isDark ? '#f1f5f9' : '#1e293b',
    '--pad-bksp-border': isDark ? '#334155' : '#cbd5e1',
    '--pad-bksp-active': isDark ? '#334155' : '#cbd5e1',
    '--pad-enter-bg': isDark ? '#16a34a' : '#22c55e',
    '--pad-enter-color': '#ffffff',
    '--pad-enter-border': isDark ? '#15803d' : '#16a34a',
  } as CSSProperties
}

const DIGIT_ROWS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0'] as const

/** Grid positions of the digits (0 spans the bottom row's first three columns, in CSS) */
const DIGIT_CELL: Record<string, CSSProperties> = {
  '7': { gridColumn: 1, gridRow: 1 },
  '8': { gridColumn: 2, gridRow: 1 },
  '9': { gridColumn: 3, gridRow: 1 },
  '4': { gridColumn: 1, gridRow: 2 },
  '5': { gridColumn: 2, gridRow: 2 },
  '6': { gridColumn: 3, gridRow: 2 },
  '1': { gridColumn: 1, gridRow: 3 },
  '2': { gridColumn: 2, gridRow: 3 },
  '3': { gridColumn: 3, gridRow: 3 },
  '0': {},
}

interface AnswerPadProps {
  /** The game break and its results: the region is not drawn */
  collapsed?: boolean
  /** Where the pad sits; follows the screen's orientation when not given */
  placement?: AnswerPadPlacement
  /**
   * With nothing bound, yield the region instead of drawing the pad dimmed
   * (browse mode until "practice this problem" binds it)
   */
  collapseWhenUnbound?: boolean
}

export function AnswerPad({
  collapsed = false,
  placement: placementProp,
  collapseWhenUnbound = false,
}: AnswerPadProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const themeVars = useMemo(() => padThemeVars(isDark), [isDark])
  const orientationPlacement = useAnswerPadPlacement()
  const placement = placementProp ?? orientationPlacement
  const { bound, keys, enabled, press, visibility } = useAnswerPadBinding()
  const hiddenByKeyboard = useAnswerPadHidden(visibility)
  const live = bound && enabled
  const yields = collapsed || hiddenByKeyboard || keys === 'none' || (collapseWhenUnbound && !bound)

  // The floating abacus button keeps clear of the pad: its offsets follow
  // the pad's box (a ResizeObserver, an event), zero when the pad is not drawn
  const { setBottomOffset, setRightOffset } = useMyAbacus()
  const boxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const apply = () => {
      const rect = box.getBoundingClientRect()
      setBottomOffset(placement === 'below' ? Math.round(rect.height) : 0)
      setRightOffset(placement === 'right' ? Math.round(rect.width) : 0)
    }
    apply()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply)
    observer?.observe(box)
    return () => {
      observer?.disconnect()
      setBottomOffset(0)
      setRightOffset(0)
    }
  }, [placement, yields, setBottomOffset, setRightOffset])

  const onKey = (key: AnswerPadKey) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    // Keep focus where it is (a focused key would take Enter as a click)
    e.preventDefault()
    press(key)
  }

  const digitLive = live && (keys === 'full' || keys === 'digits')
  const backspaceLive = live && keys === 'full'
  const submitLive = live && (keys === 'full' || keys === 'tick')

  return (
    <div
      ref={boxRef}
      data-component="answer-pad"
      data-placement={placement}
      data-keys={keys}
      data-enabled={live ? 'true' : 'false'}
      data-collapsed={yields ? 'true' : undefined}
      style={themeVars}
    >
      <div data-element="answer-pad-grid">
        {DIGIT_ROWS.map((digit) => (
          <button
            key={digit}
            type="button"
            tabIndex={-1}
            data-element="answer-pad-key"
            data-key={digit}
            aria-disabled={digitLive ? undefined : 'true'}
            style={DIGIT_CELL[digit]}
            onPointerDown={onKey(digit)}
          >
            <span data-element="answer-pad-glyph">{digit}</span>
          </button>
        ))}
        {keys === 'digits' ? (
          <>
            <div data-element="answer-pad-cell" data-cell="backspace" aria-hidden="true" />
            <div data-element="answer-pad-cell" data-cell="submit" aria-hidden="true" />
          </>
        ) : (
          <>
            <button
              type="button"
              tabIndex={-1}
              data-element="answer-pad-key"
              data-key="backspace"
              aria-label="Backspace"
              aria-disabled={backspaceLive ? undefined : 'true'}
              onPointerDown={onKey('backspace')}
            >
              <span data-element="answer-pad-glyph">⌫</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              data-element="answer-pad-key"
              data-key="submit"
              data-action="submit"
              aria-label="Check"
              aria-disabled={submitLive ? undefined : 'true'}
              onPointerDown={onKey('submit')}
            >
              <span data-element="answer-pad-glyph">✓</span>
            </button>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * The corner button: shown only while a physical key has hidden the pad; a
 * tap brings the pad back (and forgets the hide). A keypad glyph, no words.
 */
export function AnswerPadCornerButton({ collapsed = false }: { collapsed?: boolean }) {
  const { resolvedTheme } = useTheme()
  const themeVars = useMemo(() => padThemeVars(resolvedTheme === 'dark'), [resolvedTheme])
  const { visibility } = useAnswerPadBinding()
  const hidden = useAnswerPadHidden(visibility)
  if (!hidden || collapsed) return null
  return (
    <button
      type="button"
      data-action="show-answer-pad"
      aria-label="Show keypad"
      style={themeVars}
      onClick={() => visibility.show()}
    >
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
        {[3, 11, 19].flatMap((cy) =>
          [3, 11, 19].map((cx) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="2.6" fill="currentColor" />
          ))
        )}
      </svg>
    </button>
  )
}
