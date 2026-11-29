'use client'

/**
 * Arithmetic's item card (K7): one item of a result grid or browse, its
 * problem compact, with what the kid answered (the cell's shown try). The
 * view the all-problems grid drew before kinds supplied their cells.
 */

import {
  CompactLinearProblem,
  CompactVerticalProblem,
} from '@/components/practice/CompactProblemDisplay'
import type { ItemCardProps } from '@/components/practice/session/sessionKind'
import { arithmeticSlotsOf } from '../result-view'

export function ArithmeticItemCard({ part, index, shown, isCorrect, isDark }: ItemCardProps) {
  const problem = shown?.problem ?? arithmeticSlotsOf(part)[index]?.problem
  if (!problem) return null
  const Problem =
    part.type === 'abacus' || part.type === 'visualization'
      ? CompactVerticalProblem
      : CompactLinearProblem
  return (
    <Problem
      terms={problem.terms}
      answer={problem.answer}
      studentAnswer={shown?.studentAnswer}
      isCorrect={isCorrect}
      isDark={isDark}
    />
  )
}
