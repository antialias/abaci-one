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
          justifyContent: 'flex-start',
          flex: '1 1 100%',
          minHeight: 0,
          minWidth: 0,
          backgroundColor: isDark ? 'gray.800' : 'white',
          borderRadius: '16px',
          boxShadow: 'md',
          // The area scrolls whenever what it holds is taller than it, help
          // open or closed, so on a short phone (or a phone turned) nothing
          // is clipped and nothing is squeezed over anything else: the item,
          // its boxes and Show me, or the help's close button, words, Back
          // and Next, can always be reached. The item is centred by its
          // wrapper's auto margins when it fits and starts at the top when
          // it does not (centring the scroller itself would overflow at both
          // ends, the top out of reach). The help fills the area from its
          // top, its picture sized to the room (StepHelp); the floating
          // abacus button's room is StepHelp's, beside Back/Next. The 1.75rem
          // on top compensates for the shell placing this box under the
          // session bar, which is taller than the shell's fixed top allows;
          // it goes when Gitea #51 gives the shell the bar's real height. The
          // same strip is told to the browser as scroll padding, so a scroll
          // to a control (focus, a screen reader, scrollIntoView) stops below
          // the bar, not under it. A step change keeps the scroll where it
          // is: Next stays under the finger that pressed it
          overflowY: 'auto',
          overflowX: 'hidden',
          overscrollBehavior: 'contain',
          padding: { base: '1.75rem 1rem 1rem', md: '1.5rem 2rem' },
          scrollPaddingTop: { base: '1.75rem', md: '1.5rem' },
          '&[data-help="open"]': {
            padding: { base: '1.75rem 0.25rem 0.5rem', md: '1.5rem 2rem' },
          },
        }),
        className
      )}
    >
      {helpOpen ? (
        // The help lays itself out in the area, as it always has: StepHelp
        // sizes its picture to the room its parent (this area) leaves
        children
      ) : (
        <div
          data-element="problem-area-content"
          className={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 'inherit',
            marginY: 'auto',
            width: '100%',
            minWidth: 0,
            flexShrink: 0,
          })}
        >
          {children}
        </div>
      )}
    </div>
  )
}
