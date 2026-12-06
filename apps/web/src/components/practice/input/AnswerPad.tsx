'use client'

/**
 * The answer pad (plan of record A40): the one on-screen number pad of a
 * practice session, drawn by the shell in its own region. Plain buttons in a
 * fixed 4 × 4 grid (`AnswerPad.css`); what a press does is the bound kind's
 * (`answerPadBinding.ts`). A key answers on the finger's landing
 * (pointerdown), not its lift, and never repeats.
 *
 * Two faces (A44): the digit keys, or the abacus in their place (the global
 * abacus docked into the digit block, `AbacusDock`), ⌫ clearing its beads
 * and ✓ unchanged. The corner button swaps them where the view offers it.
 *
 * Over either face, the view's own help or picture (A46) in the digit block
 * (`AnswerPadSlot` portals into it, scaled to fit the keys' room): help with
 * ✕ in ⌫'s cell, a picture with ✓ the only key.
 */

import {
  type CSSProperties,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import { AbacusDock } from './AbacusDock'
import {
  type AnswerPadKey,
  shownOf,
  useAnswerPadBinding,
  useAnswerPadSlotTarget,
} from './answerPadBinding'
import { type AnswerPadFace, useAnswerPadFaceChoice } from './answerPadFace'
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
  const {
    bound,
    keys,
    enabled,
    abacus,
    slot,
    press,
    moveBeads,
    visibility,
    face: faceStore,
  } = useAnswerPadBinding()
  const hiddenByKeyboard = useAnswerPadHidden(visibility)
  const choice = useAnswerPadFaceChoice(faceStore)
  const face = shownOf(choice, abacus, slot)
  const live = bound && enabled
  // A typed key hides the keys, not the view's help or picture (A46): those
  // are not keys, and a keyboard has no other way to them
  const yields =
    collapsed ||
    (hiddenByKeyboard && slot === null) ||
    keys === 'none' ||
    (collapseWhenUnbound && !bound)

  const onKey = (key: AnswerPadKey) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    // Keep focus where it is (a focused key would take Enter as a click)
    e.preventDefault()
    press(key, face)
  }

  const onAbacus = face === 'abacus'
  const onHelp = face === 'help'
  const onPicture = face === 'picture'
  const digitLive = live && (keys === 'full' || keys === 'digits')
  // On the abacus face ⌫ clears the beads and ✓ answers with them (Friends'
  // too); with the view's help ⌫'s cell is its ✕; with its picture ✓ alone
  const backspaceLive =
    live && (onHelp ? true : onAbacus ? keys !== 'tick' : keys === 'full' && !onPicture)
  const submitLive = live && (onAbacus || onPicture || keys === 'full' || keys === 'tick')
  const cellsEmpty = keys === 'digits' && !onAbacus && !onHelp && !onPicture

  return (
    <div
      data-component="answer-pad"
      data-placement={placement}
      data-keys={keys}
      data-face={face}
      data-swap={abacus !== null ? 'true' : undefined}
      data-enabled={live ? 'true' : 'false'}
      data-collapsed={yields ? 'true' : undefined}
      style={themeVars}
    >
      {/* While a slot shows the button keeps its room, unseen: the pad's
          size does not change between faces (A46) */}
      {abacus !== null && (
        <AnswerPadSwap
          face={onAbacus ? 'abacus' : 'keys'}
          onSwap={faceStore.set}
          held={slot !== null}
        />
      )}
      <div data-element="answer-pad-grid" data-face={face}>
        {slot !== null ? (
          <AnswerPadSlotBox kind={slot} />
        ) : onAbacus && abacus !== null ? (
          <AbacusDock
            id="answer-pad-abacus"
            data-element="answer-pad-abacus"
            aria-disabled={digitLive ? undefined : 'true'}
            autoDock
            hideUndock
            // The rods the view asks for, one more for each digit typed past them
            columns={Math.max(abacus.columns, String(abacus.value).length)}
            value={abacus.value}
            onValueChange={moveBeads}
            interactive={digitLive}
            showNumbers={false}
          />
        ) : (
          DIGIT_ROWS.map((digit) => (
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
          ))
        )}
        {cellsEmpty ? (
          <>
            <div data-element="answer-pad-cell" data-cell="backspace" aria-hidden="true" />
            <div data-element="answer-pad-cell" data-cell="submit" aria-hidden="true" />
          </>
        ) : (
          <>
            {onPicture ? (
              <div data-element="answer-pad-cell" data-cell="backspace" aria-hidden="true" />
            ) : (
              <button
                type="button"
                tabIndex={-1}
                data-element="answer-pad-key"
                data-key="backspace"
                data-action={onHelp ? 'close-pad-help' : undefined}
                aria-label={onHelp ? 'Close help' : onAbacus ? 'Clear the abacus' : 'Backspace'}
                aria-disabled={backspaceLive ? undefined : 'true'}
                onPointerDown={onKey('backspace')}
              >
                <span data-element="answer-pad-glyph">{onHelp ? '✕' : '⌫'}</span>
              </button>
            )}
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

/** The slot's content may grow at most this much past its own size to fill the keys' room */
const SLOT_MAX_SCALE = 1.5

/**
 * The digit block's room for the view's help or picture (A46): what the view
 * draws (`AnswerPadSlot`) lands in the inner box, which is scaled, from its
 * centre, to fit the twelve keys' cells. The cells' size never follows it
 * (`contain: size`), so the pad does not grow or shrink. Measured as it
 * changes size (a `ResizeObserver`), never by a timer.
 */
function AnswerPadSlotBox({ kind }: { kind: 'help' | 'picture' }) {
  const setTarget = useAnswerPadSlotTarget()
  const outerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement | null>(null)
  const innerCallback = useCallback(
    (el: HTMLDivElement | null) => {
      innerRef.current = el
      setTarget(el)
    },
    [setTarget]
  )

  useEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return
    const scaleToFit = () => {
      const w = inner.offsetWidth
      const h = inner.offsetHeight
      if (w === 0 || h === 0 || outer.clientWidth === 0 || outer.clientHeight === 0) return
      const scale = Math.min(outer.clientWidth / w, outer.clientHeight / h, SLOT_MAX_SCALE)
      inner.style.transform = `translate(-50%, -50%) scale(${Math.round(scale * 1000) / 1000})`
    }
    scaleToFit()
    if (typeof ResizeObserver === 'undefined') return
    const sized = new ResizeObserver(scaleToFit)
    sized.observe(outer)
    sized.observe(inner)
    return () => sized.disconnect()
  }, [])

  return (
    <div ref={outerRef} data-element="answer-pad-slot" data-slot={kind}>
      <div ref={innerCallback} data-element="answer-pad-slot-fit" />
    </div>
  )
}

/**
 * The pad's corner button (A44): swaps the keys and the abacus where the
 * view offers both. A picture, no words: an abacus on the keys face, digits
 * on the abacus face. The choice is remembered on the device.
 */
function AnswerPadSwap({
  face,
  onSwap,
  held = false,
}: {
  face: AnswerPadFace
  onSwap(face: AnswerPadFace): void
  /** A slot shows (A46): the button keeps its room, unseen and dead */
  held?: boolean
}) {
  const to: AnswerPadFace = face === 'abacus' ? 'keys' : 'abacus'
  return (
    <button
      type="button"
      tabIndex={-1}
      data-action="swap-answer-pad-face"
      data-to={to}
      data-held={held ? 'true' : undefined}
      aria-hidden={held ? true : undefined}
      aria-label={to === 'abacus' ? 'Use the abacus' : 'Use the number keys'}
      style={held ? { visibility: 'hidden' } : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0 || held) return
        // Keep focus where it is, as the keys do
        e.preventDefault()
        onSwap(to)
      }}
    >
      {to === 'abacus' ? <AbacusGlyph /> : <DigitsGlyph />}
    </button>
  )
}

/** A small abacus: a frame, its bar, three rods with a bead above and two below */
function AbacusGlyph() {
  return (
    <svg width="26" height="24" viewBox="0 0 26 24" aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="24"
        height="22"
        rx="2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <line x1="2" y1="8.5" x2="24" y2="8.5" stroke="currentColor" strokeWidth="1.6" />
      {[7, 13, 19].map((x) => (
        <g key={x}>
          <line x1={x} y1="2" x2={x} y2="22" stroke="currentColor" strokeWidth="1" />
          <rect x={x - 3} y="3.5" width="6" height="3.5" rx="1.75" fill="currentColor" />
          <rect x={x - 3} y="10.5" width="6" height="3.5" rx="1.75" fill="currentColor" />
          <rect x={x - 3} y="15" width="6" height="3.5" rx="1.75" fill="currentColor" />
        </g>
      ))}
    </svg>
  )
}

/** Digits: one two three, as on the keys */
function DigitsGlyph() {
  return (
    <svg width="30" height="20" viewBox="0 0 30 20" aria-hidden="true">
      <text
        x="15"
        y="15.5"
        textAnchor="middle"
        fontSize="15"
        fontWeight="700"
        fontFamily="system-ui, -apple-system, sans-serif"
        fill="currentColor"
      >
        123
      </text>
    </svg>
  )
}

/**
 * The corner button: shown only while a physical key has hidden the pad; a
 * tap brings the pad back (and forgets the hide). A keypad glyph, no words.
 */
export function AnswerPadCornerButton({ collapsed = false }: { collapsed?: boolean }) {
  const { resolvedTheme } = useTheme()
  const themeVars = useMemo(() => padThemeVars(resolvedTheme === 'dark'), [resolvedTheme])
  const { visibility, slot } = useAnswerPadBinding()
  const hidden = useAnswerPadHidden(visibility)
  // The view's help or picture keeps the pad on screen (A46)
  if (!hidden || collapsed || slot !== null) return null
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
