'use client'

/**
 * The problem area of a soroban kind's item screen (Multiply, Divide): the
 * card the item sits on, and where Show me's steps open in its place.
 * Browser only; the leaf's top-level modules stay safe for a server half.
 */
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { css, cx } from '../../../../../../styled-system/css'

export function SorobanProblemArea({
  helpOpen,
  isDark,
  className,
  children,
}: {
  /** Show me's steps fill the area */
  helpOpen: boolean
  isDark: boolean
  /** The kind's own spacing (a gap); the fit is this component's */
  className?: string
  children: ReactNode
}) {
  // The help opens at its top, wherever the area was last scrolled to
  const areaRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (helpOpen && areaRef.current) areaRef.current.scrollTop = 0
  }, [helpOpen])
  return (
    <div
      ref={areaRef}
      data-section="problem-area"
      data-help={helpOpen ? 'open' : 'closed'}
      className={cx(
        css({
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          flex: '1 1 100%',
          minHeight: 0,
          minWidth: 0,
          padding: { base: '1rem', md: '1.5rem 2rem' },
          backgroundColor: isDark ? 'gray.800' : 'white',
          borderRadius: '16px',
          boxShadow: 'md',
          overflow: 'hidden',
          // The help fills the area from its top, its picture sized to the
          // room (StepHelp). Where it is still taller than the area (a short
          // phone, a phone turned) the area scrolls, so the close button,
          // the words, Back and Next can always be reached; nothing is
          // clipped. The floating abacus button's room is StepHelp's, beside
          // Back/Next. The 1.75rem on top compensates for the shell placing
          // this box under the session bar, which is taller than the shell's
          // fixed top allows; it goes when Gitea #51 gives the shell the
          // bar's real height. The same strip is told to the browser as
          // scroll padding, so a scroll to a control (focus, a screen
          // reader, scrollIntoView) stops below the bar, not under it. A
          // step change keeps the scroll where it is: Next stays under the
          // finger that pressed it
          '&[data-help="open"]': {
            justifyContent: 'flex-start',
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            padding: { base: '1.75rem 0.25rem 0.5rem', md: '1.5rem 2rem' },
            scrollPaddingTop: { base: '1.75rem', md: '1.5rem' },
          },
        }),
        className
      )}
    >
      {children}
    </div>
  )
}
