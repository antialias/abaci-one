'use client'

/**
 * Show me, one step at a time (multiply-divide §8.6, D14; concept
 * `docs/practice-kinds/design/multiply-divide/5-show-me-step.jpg`): the
 * problem, the abacus at the step's before with the bead arrows to its after
 * (the shared `HelpAbacus`, not interactive), what is said, and Back / Next
 * with `n of m`. The kid steps at their own pace; the last step reads the
 * answer. Close (or Escape) returns to the item; ← and → are Back and Next.
 * No clock, no auto-advance. The picture is the board's rightmost
 * `max(rods the problem uses, 4)` rods, at most 9, the step's rods tinted.
 *
 * Kind-neutral: it takes a worked problem (`parts/soroban`'s `Worked`), so
 * Multiply and Divide draw the same help and neither owns it.
 */

import { type AbacusOverlay, AbacusStatic, useAbacusDisplay } from '@soroban/abacus-react'
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import type { Worked } from '@/lib/curriculum/parts/soroban/steps'
import { css } from '../../../../styled-system/css'
import { HelpAbacus } from '../HelpAbacus'

/** The most rods the picture draws (§8.4): a wider board shows its rightmost nine */
const MOST_RODS_DRAWN = 9
/** The fewest: a small problem still sits on a four-rod picture */
const FEWEST_RODS_DRAWN = 4
/** The abacus's own width per rod at scale 1 (`calculateStandardDimensions`) */
const ROD_SPACING = 25
/** Its height at scale 1, without numerals or labels */
const ABACUS_HEIGHT = 120
/** About 260 px of rods (300 with the help abacus's frame) on a 390-wide screen */
const PICTURE_WIDTH_PX = 260
/** The help abacus's frame around the rods: 1rem of padding a side and a 2px border */
const PICTURE_FRAME_PX = 36
/**
 * The smallest the picture shrinks to on a short screen (a rod about 19 px
 * wide), so the step's words still show on a 375 × 667 phone
 */
const SMALLEST_SCALE = 0.75
/** The step's rods, tinted as in the accepted picture */
const STEP_TINT = 'rgba(253, 230, 138, 0.35)'

export interface StepHelpProps {
  worked: Worked
  /** The problem as the item shows it (`23 × 4`), the view's title */
  heading: string
  onClose: () => void
  /** Each step shown, by index (a kind's idle timer restarts on it) */
  onStep?: (index: number) => void
}

/** The first sentence, said strongly, and the rest */
function splitSay(say: string): [string, string] {
  const match = /^(.+?[.!?])\s+(.+)$/s.exec(say)
  return match ? [match[1], match[2]] : [say, '']
}

/**
 * The picture's rods: the rightmost `max(rods the problem uses, 4)` of the
 * board, never more than 9. The problem uses the rods from the leftmost any
 * step touches to the right edge (its `rodsOf`); the board's values do not
 * change with rods left of those, which are empty.
 */
export function pictureColumnsOf(worked: Worked): number {
  const leftmost = Math.min(...worked.steps.flatMap((s) => s.rods))
  const used = worked.rods - leftmost
  return Math.min(MOST_RODS_DRAWN, Math.max(used, FEWEST_RODS_DRAWN))
}

/** The scale that draws `columns` rods about `PICTURE_WIDTH_PX` wide */
export const pictureScaleOf = (columns: number) =>
  Math.min(2.4, PICTURE_WIDTH_PX / (ROD_SPACING * columns))

/**
 * The scale that keeps the whole card inside its container: the width's
 * scale, or less when the height left for the picture (`roomPx`, the
 * container's height less everything else on the card) is smaller, never
 * under `SMALLEST_SCALE`
 */
export const fittedScaleOf = (
  columns: number,
  roomPx: number | null,
  framePx: number = PICTURE_FRAME_PX
) =>
  roomPx === null
    ? pictureScaleOf(columns)
    : Math.min(
        pictureScaleOf(columns),
        Math.max(SMALLEST_SCALE, (roomPx - framePx) / ABACUS_HEIGHT)
      )

export function StepHelp({ worked, heading, onClose, onStep }: StepHelpProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { config } = useAbacusDisplay()
  // The index belongs to the worked problem it was taken on: a new one starts at its first step
  const [at, setAt] = useState({ worked, index: 0 })
  const index = at.worked === worked ? Math.min(at.index, worked.steps.length - 1) : 0
  const steps = worked.steps
  const step = steps[index]
  const last = steps.length - 1
  const columns = pictureColumnsOf(worked)
  // The picture takes the height the rest of the card leaves in its container (a phone)
  const cardRef = useRef<HTMLDivElement>(null)
  const pictureRef = useRef<HTMLDivElement>(null)
  const [roomPx, setRoomPx] = useState<number | null>(null)
  // The picture's height less the abacus's own, as drawn (its padding,
  // border and the line the drawing sits on)
  const [framePx, setFramePx] = useState(PICTURE_FRAME_PX)
  // The container's height the room was measured in: the picture keeps its
  // size from step to step (the least room any step's words leave) until
  // the container itself changes (the phone turns)
  const measuredInRef = useRef(0)
  useLayoutEffect(() => {
    const card = cardRef.current
    const parent = card?.parentElement
    const picture = pictureRef.current
    if (!card || !parent || !picture) return
    const measure = () => {
      const style = getComputedStyle(parent)
      const siblings = Array.from(parent.children).filter((c) => c !== card)
      const gap = Number.parseFloat(style.rowGap) || 0
      // The container's height less its padding, its other children and their gaps
      const inside =
        parent.clientHeight -
        (Number.parseFloat(style.paddingTop) || 0) -
        (Number.parseFloat(style.paddingBottom) || 0) -
        siblings.reduce((sum, c) => sum + (c as HTMLElement).offsetHeight + gap, 0)
      // Everything on the card but the picture: the rest of its column, or
      // only the card's padding when the picture has a column of its own
      // (a phone held sideways)
      const cardStyle = getComputedStyle(card)
      const rest =
        cardStyle.display === 'grid'
          ? (Number.parseFloat(cardStyle.paddingTop) || 0) +
            (Number.parseFloat(cardStyle.paddingBottom) || 0)
          : card.offsetHeight - picture.offsetHeight
      const drawing = picture.querySelector('svg')?.getBoundingClientRect().height
      if (drawing) setFramePx(picture.offsetHeight - drawing)
      // Nothing laid out (a test's DOM): the width's scale
      if (parent.clientHeight <= 0) return setRoomPx(null)
      const room = inside - rest
      const sameContainer = measuredInRef.current === parent.clientHeight
      measuredInRef.current = parent.clientHeight
      setRoomPx((was) => (sameContainer && was !== null ? Math.min(was, room) : room))
    }
    measure()
    // The screen's size (the phone turns), the container's, and the card's
    // (a step's words take more lines)
    window.addEventListener('resize', measure)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(parent)
    observer?.observe(card)
    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
    // Each step's words: measured again
  }, [index])
  const scale = fittedScaleOf(columns, roomPx, framePx)
  // The help abacus fades in when the help opens; a step after that shows at once
  const [stepped, setStepped] = useState(false)
  // The board's rod r is the picture's column r + shift; rods left of the picture are empty
  const shift = columns - worked.rods
  const shown = step.rods.map((r) => r + shift).filter((c) => c >= 0)
  const band = shown.length > 0 ? { from: Math.min(...shown), to: Math.max(...shown) } : null
  const faded = worked.rods > columns
  const [lead, rest] = splitSay(step.say)

  const backRef = useRef<HTMLButtonElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  // Focus moves into the view when it opens: onto Next, else Close. The
  // card opens at its top: focusing does not scroll a container that is
  // shorter than the card
  useEffect(() => {
    ;(nextRef.current?.disabled ? closeRef.current : nextRef.current)?.focus({
      preventScroll: true,
    })
  }, [])

  const go = (next: number) => {
    const clamped = Math.max(0, Math.min(last, next))
    if (clamped === index) return
    setAt({ worked, index: clamped })
    setStepped(true)
    onStep?.(clamped)
    // A button about to disable itself hands focus to the other one
    const focused = typeof document === 'undefined' ? null : document.activeElement
    if (clamped === last && focused === nextRef.current) {
      ;(clamped > 0 ? backRef : closeRef).current?.focus({ preventScroll: true })
    } else if (clamped === 0 && focused === backRef.current) {
      ;(last > 0 ? nextRef : closeRef).current?.focus({ preventScroll: true })
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      go(index - 1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      go(index + 1)
    }
  }

  // The step's rods tinted, in the abacus's own coordinates, behind nothing it draws
  const overlays: AbacusOverlay[] = band
    ? [
        {
          id: 'step-rods',
          type: 'highlight',
          target: { type: 'coordinates', x: band.from * ROD_SPACING * scale, y: 0 },
          content: (
            <div
              data-element="step-help-tint"
              style={{
                width: (band.to - band.from + 1) * ROD_SPACING * scale,
                height: ABACUS_HEIGHT * scale,
                backgroundColor: STEP_TINT,
                pointerEvents: 'none',
              }}
            />
          ),
          style: { pointerEvents: 'none' },
        },
      ]
    : []

  const button = css({
    flex: '1',
    maxWidth: '10rem',
    padding: '0.75rem 1rem',
    borderRadius: '12px',
    fontSize: '1.125rem',
    fontWeight: '600',
    cursor: 'pointer',
    _disabled: { opacity: 0.4, cursor: 'not-allowed' },
  })

  return (
    <div
      role="dialog"
      aria-label={`Show me, step by step: ${heading}`}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      ref={cardRef}
      data-component="step-help"
      data-step-kind={step.kind}
      className={css({
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: { base: '0.5rem', md: '1rem' },
        width: '100%',
        maxWidth: '32rem',
        // Never clipped: the picture shrinks to the room its container
        // leaves (down to SMALLEST_SCALE); past that the card keeps its
        // height and the container scrolls (the host makes it scrollable)
        flexShrink: 0,
        margin: '0 auto',
        padding: { base: '0.75rem 0.75rem', md: '1.5rem 1rem' },
        borderRadius: '20px',
        boxShadow: 'md',
        // A phone held sideways (Gitea #54): the picture beside the problem,
        // the words and Back/Next, so the card fits the short box
        '@media (orientation: landscape) and (max-height: 500px)': {
          display: 'grid',
          gridTemplateColumns: 'auto minmax(0, 1fr)',
          gridTemplateRows: 'auto 1fr auto',
          gridTemplateAreas: '"picture problem" "picture say" "picture nav"',
          alignItems: 'center',
          justifyItems: 'center',
          columnGap: '1rem',
          rowGap: '0.5rem',
          maxWidth: '40rem',
        },
      })}
      style={{ backgroundColor: isDark ? '#1f2937' : '#ffffff' }}
    >
      <button
        ref={closeRef}
        type="button"
        data-action="step-help-close"
        aria-label="Close"
        onClick={onClose}
        className={css({
          position: 'absolute',
          top: '0.75rem',
          right: '0.75rem',
          width: '2.5rem',
          height: '2.5rem',
          borderRadius: '9999px',
          border: 'none',
          fontSize: '1.25rem',
          cursor: 'pointer',
        })}
        style={{
          backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6',
          color: isDark ? '#e5e7eb' : '#374151',
        }}
      >
        ✕
      </button>

      <div
        data-element="step-help-problem"
        className={css({
          flexShrink: 0,
          '@media (orientation: landscape) and (max-height: 500px)': { gridArea: 'problem' },
          // Level with the close button, which sits in the same top row
          lineHeight: '2.5rem',
          paddingX: '3rem',
          fontSize: { base: '1.25rem', md: '1.5rem' },
          fontWeight: '600',
        })}
        style={{ color: isDark ? '#e5e7eb' : '#374151' }}
      >
        {heading}
      </div>

      <div
        ref={pictureRef}
        data-element="step-help-picture"
        data-scale={scale.toFixed(2)}
        data-before={step.before}
        data-after={step.after}
        data-columns={columns}
        data-faded={faded || undefined}
        className={css({
          position: 'relative',
          maxWidth: '100%',
          flexShrink: 0,
          '@media (orientation: landscape) and (max-height: 500px)': {
            gridArea: 'picture',
            // Beside Back and Next, the rods' tint's box (abacus-react draws
            // every overlay in a 300x200 box that takes taps) reaches past
            // the picture onto them: the picture takes no taps
            '& foreignObject, & foreignObject *': { pointerEvents: 'none !important' },
          },
        })}
        style={
          faded
            ? {
                // Rods left of the picture: the edge fades rather than cuts
                maskImage: 'linear-gradient(to right, transparent, black 12%)',
                WebkitMaskImage: 'linear-gradient(to right, transparent, black 12%)',
              }
            : undefined
        }
      >
        {step.delta === 0 ? (
          <div className={css({ position: 'relative', display: 'inline-block', lineHeight: 0 })}>
            {band && (
              <div
                data-element="step-help-tint"
                aria-hidden
                className={css({ position: 'absolute', top: 0, bottom: 0, pointerEvents: 'none' })}
                style={{
                  left: `${(band.from / columns) * 100}%`,
                  width: `${((band.to - band.from + 1) / columns) * 100}%`,
                  backgroundColor: STEP_TINT,
                }}
              />
            )}
            <AbacusStatic
              value={step.after}
              columns={columns}
              // The still abacus has no custom shape (as the display dropdown draws it)
              beadShape={config.beadShape === 'custom' ? 'diamond' : config.beadShape}
              colorScheme={config.colorScheme}
              hideInactiveBeads={config.hideInactiveBeads}
              showNumbers={false}
              scaleFactor={scale}
            />
          </div>
        ) : (
          <HelpAbacus
            // The help abacus is uncontrolled: each step, and each problem, starts its own
            key={`${index}:${step.before}:${step.after}:${columns}:${scale.toFixed(2)}`}
            currentValue={step.before}
            targetValue={step.after}
            columns={columns}
            scaleFactor={scale}
            interactive={false}
            overlays={overlays}
            showSummary={false}
            showValueLabels={false}
            showTargetReached={false}
            fadeIn={!stepped}
          />
        )}
      </div>

      <div
        data-element="step-help-say"
        className={css({
          textAlign: 'center',
          maxWidth: '26rem',
          '@media (orientation: landscape) and (max-height: 500px)': { gridArea: 'say' },
        })}
        aria-live="polite"
      >
        <div
          className={css({ fontSize: { base: '1.25rem', md: '1.5rem' }, fontWeight: '700' })}
          style={{ color: isDark ? '#f9fafb' : '#111827' }}
        >
          {lead}
        </div>
        {rest && (
          <div
            className={css({
              marginTop: { base: '0.25rem', md: '0.5rem' },
              fontSize: { base: '1rem', md: '1.125rem' },
            })}
            style={{ color: isDark ? '#d1d5db' : '#4b5563' }}
          >
            {rest}
          </div>
        )}
      </div>

      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: { base: '0.5rem', md: '1rem' },
          width: '100%',
          flexShrink: 0,
          marginTop: { base: 0, md: '0.5rem' },
          // A phone held upright has the floating abacus button at its
          // bottom right, beside this row when the card reaches the bottom:
          // Next ends left of it. A wider screen has room: nothing is
          // reserved. Turned (a short landscape screen, Gitea #54) this row
          // is the card's bottom right, beside the button again
          paddingRight: { base: '4rem', md: 0 },
          '@media (orientation: landscape) and (max-height: 500px)': {
            paddingRight: '4rem',
            gridArea: 'nav',
          },
        })}
      >
        <button
          ref={backRef}
          type="button"
          data-action="step-help-back"
          disabled={index === 0}
          onClick={() => go(index - 1)}
          className={button}
          style={{
            backgroundColor: 'transparent',
            border: `2px solid ${isDark ? 'rgba(255,255,255,0.25)' : '#d1d5db'}`,
            color: isDark ? '#e5e7eb' : '#374151',
          }}
        >
          Back
        </button>
        <span
          data-element="step-help-count"
          className={css({ fontSize: '1.125rem' })}
          style={{ color: isDark ? '#9ca3af' : '#6b7280' }}
        >
          {`${index + 1} of ${steps.length}`}
        </span>
        <button
          ref={nextRef}
          type="button"
          data-action="step-help-next"
          disabled={index === last}
          onClick={() => go(index + 1)}
          className={button}
          style={{ backgroundColor: '#3b82f6', border: '2px solid #3b82f6', color: '#ffffff' }}
        >
          Next
        </button>
      </div>
    </div>
  )
}
