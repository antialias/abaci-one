'use client'

/**
 * Divide's problem and answer boxes (multiply-divide §7.3, picture 2): the
 * division very large and bold, and under it the quotient box, from level
 * 2 a grey `r` and the remainder box (placeholder `0`). The box in focus
 * has the blue border; a settled verdict colours both. Tapping a box
 * focuses it. Watch and card sizes draw the same, smaller.
 */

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
        minWidth:
          size === 'item'
            ? box === 'quotient'
              ? { base: '9rem', md: '11rem' }
              : { base: '5.75rem', md: '7rem' }
            : '4rem',
        height: size === 'item' ? { base: '4rem', md: '4.75rem' } : '3rem',
        padding: '0 1rem',
        borderRadius: '12px',
        border: focused || verdict ? '3px solid' : '2px solid',
        borderColor: border,
        backgroundColor: fill,
        color: isDark ? 'gray.100' : 'gray.900',
        fontSize: size === 'item' ? { base: '2.5rem', md: '3rem' } : '1.75rem',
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
      className={css({
        fontSize: size === 'item' ? { base: '4rem', md: '5rem' } : '2.5rem',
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
      className={css({ display: 'flex', alignItems: 'center', gap: '0.75rem' })}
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
              fontSize: size === 'item' ? { base: '2.5rem', md: '3rem' } : '1.5rem',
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
