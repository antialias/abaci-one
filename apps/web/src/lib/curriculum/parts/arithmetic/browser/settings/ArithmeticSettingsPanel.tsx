'use client'

/**
 * Arithmetic's panel on the start screen (practice-kinds A28.7, A28.11
 * `ArithmeticSettingsPanel`, picture 3): Linear's Abacus choice (Linear
 * only), then the problem mix, order and length as today, which every
 * arithmetic part shares, and a line naming the parts it is shared with
 * (C33). On the wide dialog the Abacus choice and the rest sit side by side.
 */

import { useStartPracticeModal } from '@/components/practice/StartPracticeModalContext'
import { joinWithAnd } from '@/components/practice/start-screen/plan-view'
import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../../../../styled-system/css'
import type { SettingsPanelProps } from '../../../browser-registry'
import { type LinearSettings, parseLinearSettings } from '../../presentations'
import { isPacedPart } from '../../presentations/paced/parts'
import { AbacusChoice } from './AbacusChoice'
import { ProblemLengthSelector } from './MaxTermsSelector'
import { PurposeDistributionBar } from './PurposeDistributionBar'

export function ArithmeticSettingsPanel({ part, setSettings, wide }: SettingsPanelProps<unknown>) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { planView } = useStartPracticeModal()
  const isLinear = part.presentation === 'linear'
  const linear: LinearSettings = parseLinearSettings(part.settings) ?? { abacus: 'automatic' }
  // Flash (K8) and Listening (K10) share none of it: their problems are their
  // level's, and their only setting is the level's nudge (the level panel above)
  const others = planView.parts
    .filter(
      (v) =>
        v.part.kind === 'arithmetic' &&
        v.part.presentation !== part.presentation &&
        !isPacedPart(v.part)
    )
    .map((v) => v.name)

  if (isPacedPart(part)) return null

  const shared = (
    <div
      data-element="arithmetic-shared"
      className={css({ display: 'flex', flexDirection: 'column', gap: '1rem' })}
    >
      <PurposeDistributionBar />
      <ProblemLengthSelector />
      {others.length > 0 && (
        <div
          data-element="arithmetic-shared-with"
          className={css({ fontSize: '0.75rem' })}
          style={{ color: isDark ? '#9ca3af' : '#6b7280' }}
        >
          {`Shared with ${joinWithAnd(others)}.`}
        </div>
      )}
    </div>
  )

  if (!isLinear) return shared

  const choice = (
    <AbacusChoice
      value={linear.abacus}
      onChange={(abacus) => setSettings({ ...(part.settings as object | undefined), abacus })}
    />
  )
  return wide ? (
    <div
      data-element="arithmetic-panel"
      className={css({ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '1.5rem' })}
    >
      {choice}
      {shared}
    </div>
  ) : (
    <div
      data-element="arithmetic-panel"
      className={css({ display: 'flex', flexDirection: 'column', gap: '1rem' })}
    >
      {choice}
      <hr
        className={css({ border: 'none', borderTop: '1px solid', margin: 0 })}
        style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)' }}
      />
      {shared}
    </div>
  )
}
