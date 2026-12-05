'use client'

/**
 * Flash's item view (K8): the paced presentations' frame
 * (`PacedItemView`) with one term at a time on the card
 * (`useFlashSequence`), then the answer box. Digits wait for the flash to
 * end, and the answer's clock starts when the last term went blank. Once
 * the flash is done, Watch again (A43) plays it once more. The screen's own
 * observations (`termsRevealedAtMs`, `replays`, `again`) ride on the try;
 * the server keeps the part's level and pacing.
 */

import { useMemo } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import type { ArithmeticItemViewProps } from '../../../browser/ItemView'
import { PacedItemView } from '../../paced/browser/PacedItemView'
import { useDocumentVisible } from '../../paced/browser/useDocumentVisible'
import { FLASH_ANZAN, flashPartOf } from '../presentation'
import { FlashTerm } from './FlashCard'
import { useFlashSequence } from './useFlashSequence'

/**
 * The screen's observations sent with the answer: the reveal times, and the
 * taps on Watch again only when there were any (A43; the server keeps the rest)
 */
export function flashObservedOf(
  termsRevealedAtMs: number[],
  again: number
): { termsRevealedAtMs: number[]; again?: number } {
  return again > 0 ? { termsRevealedAtMs, again } : { termsRevealedAtMs }
}

export function FlashItemView(props: ArithmeticItemViewProps) {
  const { plan, lifecycle, showing } = props
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { attempt } = lifecycle

  // The part on screen: a do-over's own part, else the plan's
  const part = plan.parts[attempt?.partIndex ?? plan.currentPartIndex]
  const { level, pacing } = flashPartOf(part ?? {})

  // The flash runs while the kid can see it
  const visible = useDocumentVisible()
  const terms = attempt?.problem.terms ?? []
  const flash = useFlashSequence({
    runKey: attempt?.tryId,
    termCount: terms.length,
    perTermMs: pacing.perTermMs,
    showing: showing && visible,
  })

  const { termsRevealedAtMs, again } = flash
  const observed = useMemo(
    () => flashObservedOf(termsRevealedAtMs, again),
    [termsRevealedAtMs, again]
  )
  const term = flash.step === 'term' ? (terms[flash.index] ?? null) : null

  return (
    <PacedItemView
      {...props}
      presentation={FLASH_ANZAN}
      level={level}
      pacing={pacing}
      run={{
        shown: {
          term: flash.step === 'term' ? flash.index : null,
          done: flash.step === 'done',
          replays: flash.replays,
        },
        endedAt: flash.lastBlankAt,
        observed,
      }}
      card={
        <FlashTerm
          term={term}
          index={flash.step === 'term' ? flash.index : null}
          isDark={isDark}
          fill
        />
      }
      answerElement="flash-answer"
      again={{ count: again, onAgain: flash.watchAgain }}
      dataAttributes={{ flash: flash.step, again }}
    />
  )
}
