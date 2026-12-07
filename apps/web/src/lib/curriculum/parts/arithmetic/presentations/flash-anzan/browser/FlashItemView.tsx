'use client'

/**
 * Flash's item view (K8): the paced presentations' frame
 * (`PacedItemView`) with one term at a time on the card
 * (`useFlashSequence`), then the answer box. Digits wait for the flash to
 * end, and the answer's clock starts when the last term went blank. Once
 * the flash is done, Watch again (A43) plays it once more. The screen's own
 * observations (`termsRevealedAtMs`, `replays`, `again`) ride on the try,
 * with the dials it showed (`dialsShown`, review F2: the server moves the
 * level only for a screen that says them); the server keeps the slot's. The item flashes at its own slot's
 * seconds each (A47: the server makes each next slot at the dials it chose;
 * a part from before A47 at its pacing).
 */

import { useMemo } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import type { ArithmeticItemViewProps } from '../../../browser/ItemView'
import { arithmeticSlotAt } from '../../../session-view'
import { PacedItemView } from '../../paced/browser/PacedItemView'
import { useDocumentVisible } from '../../paced/browser/useDocumentVisible'
import { type FlashDials, legacyLevelOf } from '../dials'
import { FLASH_ANZAN, flashPartOf, flashSlotDialsOf } from '../presentation'
import { FlashTerm } from './FlashCard'
import { useFlashSequence } from './useFlashSequence'

/**
 * The screen's observations sent with the answer: the reveal times, the
 * taps on Watch again only when there were any (A43), and the dials of the
 * slot it showed when it has them (A47; the server keeps the rest)
 */
export function flashObservedOf(
  termsRevealedAtMs: number[],
  again: number,
  dialsShown: FlashDials | null = null
): { termsRevealedAtMs: number[]; again?: number; dialsShown?: FlashDials } {
  return {
    termsRevealedAtMs,
    ...(again > 0 ? { again } : {}),
    ...(dialsShown ? { dialsShown } : {}),
  }
}

export function FlashItemView(props: ArithmeticItemViewProps) {
  const { plan, lifecycle, showing } = props
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { attempt } = lifecycle

  // The part on screen: a do-over's own part, else the plan's
  const partIndex = attempt?.partIndex ?? plan.currentPartIndex
  const part = plan.parts[partIndex]
  const old = flashPartOf(part ?? {})
  // A47: the item's own slot's dials (a retry's and a do-over's are their slot's)
  const dials = attempt
    ? flashSlotDialsOf(arithmeticSlotAt(plan.parts, partIndex, attempt.slotIndex))
    : null
  const level = dials ? legacyLevelOf(dials) : old.level
  const perTermMs = dials ? dials.perTermMs : old.pacing.perTermMs
  const pacing = useMemo(() => ({ perTermMs }), [perTermMs])
  const dialsAttribute = dials ? `${dials.numbers}/${dials.perTermMs}/${dials.sums}` : undefined

  // The flash runs while the kid can see it
  const visible = useDocumentVisible()
  const terms = attempt?.problem.terms ?? []
  const flash = useFlashSequence({
    runKey: attempt?.tryId,
    termCount: terms.length,
    perTermMs,
    showing: showing && visible,
  })

  const { termsRevealedAtMs, again } = flash
  const observed = useMemo(
    () => flashObservedOf(termsRevealedAtMs, again, dials),
    [termsRevealedAtMs, again, dials]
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
      again={{ onAgain: flash.watchAgain }}
      giveUp={{ againUsed: again > 0 }}
      dataAttributes={{ flash: flash.step, again, dials: dialsAttribute }}
    />
  )
}
