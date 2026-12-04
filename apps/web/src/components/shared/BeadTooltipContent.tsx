'use client'

/**
 * BeadTooltipContent - Shared tooltip content for bead instruction overlays
 *
 * Extracted from TutorialPlayer for reuse in practice help overlay.
 * Ensures consistent tooltip display across tutorial and practice modes.
 */

import * as Tooltip from '@radix-ui/react-tooltip'
import type { Ref } from 'react'
import { PedagogicalDecompositionDisplay } from '../tutorial/PedagogicalDecompositionDisplay'

export interface BeadTooltipContentProps {
  /** Whether to show celebration state (step completed) */
  showCelebration?: boolean
  /** The bead diff summary (e.g., "add 2 earth beads in tens") */
  currentStepSummary: string | null
  /** Whether the decomposition is pedagogically meaningful */
  isMeaningfulDecomposition?: boolean
  /** Rendered decomposition with highlighted term (from renderHighlightedDecomposition) */
  decomposition?: {
    before: string
    highlighted: string
    after: string
  } | null
  /** Which side the tooltip appears on */
  side: 'top' | 'left'
  /** Theme: 'light' or 'dark' */
  theme?: 'light' | 'dark'
  /**
   * Opt-in: the box the bubble keeps inside (Radix's collision boundary),
   * e.g. a scrolling card. Unset, it keeps inside the viewport
   */
  collisionBoundary?: Element | null
  /** Opt-in: hide the bubble while its bead is outside the boundary */
  hideWhenDetached?: boolean
  /** The bubble's own element (Radix's content), for a caller that measures it */
  contentRef?: Ref<HTMLDivElement>
  /** Hidden in place (`visibility`): Radix keeps placing it, so it can be measured */
  hidden?: boolean
}

/**
 * Tooltip content that matches TutorialPlayer's exact implementation
 *
 * Shows either:
 * - Celebration state with 🎉 emoji
 * - Instructions with optional decomposition display and bead diff summary
 */
export function BeadTooltipContent({
  showCelebration = false,
  currentStepSummary,
  isMeaningfulDecomposition = false,
  decomposition,
  side,
  theme = 'light',
  collisionBoundary,
  hideWhenDetached,
  contentRef,
  hidden = false,
}: BeadTooltipContentProps) {
  const isDark = theme === 'dark'

  return (
    <Tooltip.Provider>
      <Tooltip.Root open={true}>
        <Tooltip.Trigger asChild>
          <div style={{ width: '1px', height: '1px', opacity: 0 }} />
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            ref={contentRef}
            data-hidden={hidden || undefined}
            side={side}
            align="center"
            sideOffset={20}
            collisionBoundary={collisionBoundary ?? undefined}
            hideWhenDetached={hideWhenDetached}
            style={{
              background: showCelebration
                ? 'linear-gradient(135deg, rgba(34, 197, 94, 0.95) 0%, rgba(21, 128, 61, 0.95) 100%)'
                : isDark
                  ? '#1e40af'
                  : '#1e3a8a',
              color: '#ffffff',
              padding: '12px 16px',
              borderRadius: '8px',
              fontSize: '14px',
              fontWeight: 700,
              boxShadow: showCelebration
                ? '0 8px 25px rgba(34, 197, 94, 0.4), 0 0 0 2px rgba(255, 255, 255, 0.2)'
                : isDark
                  ? '0 4px 12px rgba(0,0,0,0.3)'
                  : '0 4px 12px rgba(0,0,0,0.2)',
              whiteSpace: 'normal',
              maxWidth: '200px',
              minWidth: '150px',
              wordBreak: 'break-word',
              zIndex: 50,
              opacity: 0.95,
              ...(hidden ? { visibility: 'hidden' as const, pointerEvents: 'none' as const } : {}),
              // Named properties, not `all`: visibility must not ride the
              // transition, or a bubble hidden with its bead (hideWhenDetached)
              // stays painted for the 0.3 s
              transition:
                'opacity 0.3s ease, transform 0.3s ease, background 0.3s ease, box-shadow 0.3s ease',
              transform: showCelebration ? 'scale(1.05)' : 'scale(1)',
              animation: showCelebration ? 'celebrationPulse 0.6s ease-out' : 'none',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.opacity = '1'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.opacity = '0.85'
            }}
          >
            <div style={{ fontSize: '12px', opacity: 0.9 }}>
              {showCelebration ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '14px',
                    fontWeight: 'bold',
                  }}
                >
                  <span style={{ fontSize: '18px' }}>🎉</span>
                  <span>Excellent work!</span>
                </div>
              ) : (
                <>
                  {isMeaningfulDecomposition && decomposition && (
                    <PedagogicalDecompositionDisplay
                      variant="tooltip"
                      showLabel={true}
                      decomposition={decomposition}
                    />
                  )}
                  <span style={{ fontSize: '18px' }}>💡</span> {currentStepSummary}
                </>
              )}
            </div>
            <Tooltip.Arrow
              style={{
                fill: showCelebration ? '#15803d' : '#1e40af',
              }}
            />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}

export default BeadTooltipContent
