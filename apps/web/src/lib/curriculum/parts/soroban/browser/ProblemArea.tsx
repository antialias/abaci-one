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
          // The corner badge's box, and the size container the item's type
          // is sized from (input step 3: cqw/cqh are this area's room)
          position: 'relative',
          containerType: 'size',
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
          // abacus button's room is StepHelp's, beside Back/Next. A step
          // change keeps the scroll where it is: Next stays under the finger
          // that pressed it
          overflowY: 'auto',
          overflowX: 'hidden',
          overscrollBehavior: 'contain',
          padding: { base: '1rem', md: '1.5rem 2rem' },
          '&[data-help="open"]': {
            padding: { base: '0.25rem 0.25rem 0.5rem', md: '1.5rem 2rem' },
          },
          // A phone held sideways (Gitea #54): a tighter item, so a retry's
          // note and Show me fit the short box more often
          '&[data-help="closed"]': {
            // (top and bottom only: the sides are the floating button's, below)
            '@media (orientation: landscape) and (max-height: 500px)': {
              paddingTop: '0.5rem',
              paddingBottom: '0.5rem',
            },
            '@media (max-height: 600px)': { paddingTop: '0.5rem', paddingBottom: '0.5rem' },
            // Clear of the floating abacus button (--fab-clear, the practice
            // page's): the item keeps out of the button's side, both sides so
            // it stays centred, and may then run the area's whole height
            paddingLeft: 'max(1rem, calc(var(--fab-clear, 0px) - 1rem))',
            paddingRight: 'max(1rem, calc(var(--fab-clear, 0px) - 1rem))',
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
