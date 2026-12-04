'use client'

/**
 * Divide's problem and answer boxes (multiply-divide §7.3, picture 2): the
 * division very large and bold, and under it the quotient box, from level
 * 2 a grey `r` and the remainder box (placeholder `0`). The box in focus
 * has the blue border; a settled verdict colours both. Tapping a box
 * focuses it. Watch and card sizes draw the same, smaller.
 */

import type { CSSProperties } from 'react'
import type { TryResult } from '@/components/practice/session/useTryLifecycle'
import { css } from '../../../../../../styled-system/css'
import type { DivideProblem } from '../content'
import type { DivideBox } from './types'

type Size = 'item' | 'watch'

/** The boxes' names for a screen reader, in the help's words (DV-R3: the answer, the remainder) */
export const BOX_NAMES: Record<DivideBox, string> = { quotient: 'Answer', remainder: 'Remainder' }

function Box({
  box,
  text,
  placeholder,
  focused,
  verdict,
  isDark,
  size,
  onTap,
}: {
  box: DivideBox
  text: string
  placeholder?: string
  focused: boolean
  verdict: TryResult | undefined
  isDark: boolean
  size: Size
  onTap?: () => void
}) {
  const border =
    verdict === 'correct'
      ? isDark
        ? 'green.400'
        : 'green.500'
      : verdict === 'incorrect'
        ? isDark
          ? 'red.400'
          : 'red.500'
        : focused
          ? 'blue.400'
          : isDark
            ? 'gray.600'
            : 'gray.300'
  const fill =
    verdict === 'correct'
      ? isDark
        ? 'green.900'
        : 'green.50'
      : verdict === 'incorrect'
        ? isDark
          ? 'red.900'
          : 'red.50'
        : focused
          ? isDark
            ? 'gray.900'
            : 'gray.50'
          : isDark
            ? 'gray.800'
            : 'white'
  return (
    <button
      type="button"
      data-element={`divide-${box}-box`}
      data-focused={focused}
      data-verdict={verdict ?? 'none'}
      aria-label={`${BOX_NAMES[box]}: ${text || 'empty'}`}
      onClick={onTap}
      // Reachable by Tab when it takes typing; focusing it puts the keys there
      tabIndex={onTap ? 0 : -1}
      onFocus={onTap}
      className={css({
        // Picture 2: the quotient box is the wide one, the remainder's narrower
        // An item's boxes take the area's room (input step 3: cqw/cqh are
        // the soroban area's), the quotient's and the remainder's with the r
        // within its width, between a short phone's size and today's
        minWidth:
          size === 'item'
            ? box === 'quotient'
              ? { base: 'min(9rem, 40cqw)', md: 'min(11rem, 40cqw)' }
              : { base: 'min(5.75rem, 26cqw)', md: 'min(7rem, 26cqw)' }
            : '4rem',
        height: size === 'item' ? 'clamp(2.5rem, 22cqh, 4.75rem)' : '3rem',
        padding: size === 'item' ? '0 0.5rem' : '0 1rem',
        borderRadius: '12px',
        border: focused || verdict ? '3px solid' : '2px solid',
        borderColor: border,
        backgroundColor: fill,
        color: isDark ? 'gray.100' : 'gray.900',
        fontSize: size === 'item' ? 'clamp(1.5rem, 14cqh, 3rem)' : '1.75rem',
        fontWeight: 'bold',
        fontVariantNumeric: 'tabular-nums',
        cursor: onTap ? 'pointer' : 'default',
        lineHeight: 1,
        // The box in focus is the kind's own (the blue border), not the browser's ring
        outline: 'none',
      })}
    >
      {text || (
        <span className={css({ color: isDark ? 'gray.600' : 'gray.300' })}>
          {placeholder ?? ''}
        </span>
      )}
    </button>
  )
}

/** The line's width in em ("72 ÷ 3": a tabular digit about 0.62em, the spaced ÷ about 1.4em) */
function lineEm(problem: DivideProblem): number {
  const digits = String(problem.dividend).length + String(problem.divisor).length
  return Math.round((digits * 0.62 + 1.4) * 100) / 100
}

export function DivideProblemLine({
  problem,
  isDark,
  size,
}: {
  problem: DivideProblem
  isDark: boolean
  size: Size
}) {
  return (
    <div
      data-element="divide-problem"
      // The line's width in its own em, for an item's fit (input step 3)
      style={size === 'item' ? ({ '--line-em': lineEm(problem) } as CSSProperties) : undefined}
      className={css({
        // An item's line as large as the area allows: by its height, and by
        // its width for this line's length; between 2rem and 5rem
        fontSize:
          size === 'item'
            ? 'clamp(2rem, min(20cqh, calc(100cqw / var(--line-em, 5))), 5rem)'
            : '2.5rem',
        fontWeight: 'extrabold',
        lineHeight: 1.1,
        color: isDark ? 'gray.100' : 'gray.900',
        whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums',
      })}
    >
      {problem.dividend} ÷ {problem.divisor}
    </div>
  )
}

export function DivideAnswerBoxes({
  quotient,
  remainder,
  showRemainder,
  focus,
  verdict,
  isDark,
  size,
  onFocus,
}: {
  quotient: string
  remainder: string
  showRemainder: boolean
  /** The box in focus; null when none is (not listening, or settled) */
  focus: DivideBox | null
  verdict: TryResult | undefined
  isDark: boolean
  size: Size
  onFocus?: (box: DivideBox) => void
}) {
  return (
    <div
      data-element="divide-answer"
      className={css({
        display: 'flex',
        alignItems: 'center',
        gap: size === 'item' ? 'min(0.75rem, 3cqw)' : '0.75rem',
      })}
    >
      <Box
        box="quotient"
        text={quotient}
        focused={focus === 'quotient'}
        verdict={verdict}
        isDark={isDark}
        size={size}
        onTap={onFocus ? () => onFocus('quotient') : undefined}
      />
      {showRemainder && (
        <>
          <span
            data-element="divide-r"
            className={css({
              fontSize: size === 'item' ? 'clamp(1.5rem, 14cqh, 3rem)' : '1.5rem',
              fontWeight: 'bold',
              color: isDark ? 'gray.400' : 'gray.500',
            })}
          >
            r
          </span>
          <Box
            box="remainder"
            text={remainder}
            placeholder="0"
            focused={focus === 'remainder'}
            verdict={verdict}
            isDark={isDark}
            size={size}
            onTap={onFocus ? () => onFocus('remainder') : undefined}
          />
        </>
      )}
    </div>
  )
}
