'use client'

/**
 * A number on the abacus, drawn read-only (`@soroban/abacus-react`, the
 * kid's own abacus style), one rod per column of the item. It fills the
 * width it is given, up to a height that keeps the keypad on screen.
 *
 * `beads="hidden"` (A38.1) draws the same abacus with no bead to be seen: the
 * rods and the bar stay exactly where they are, so a kid knows where the
 * number will be. The beads are unseen, not removed: the drawing's size and
 * place cannot differ between the two. `.abacus-bead` is the drawing's own
 * class for a bead; `e2e/read-abacus-part.spec.ts` holds the two together.
 */

import { type AbacusCustomStyles, AbacusReact, useAbacusConfig } from '@soroban/abacus-react'
import { css } from '../../../../../../styled-system/css'

/**
 * The rods and the bar on a dark card, as the tutorial's and the home page's
 * abacus draw them. The drawing's own are black at 10 to 30 %, which a dark
 * card swallows: with the beads unseen nothing would be left to look at.
 */
const ON_DARK: AbacusCustomStyles = {
  columnPosts: {
    fill: 'rgba(255, 255, 255, 0.3)',
    stroke: 'rgba(255, 255, 255, 0.2)',
    strokeWidth: 2,
  },
  reckoningBar: {
    fill: 'rgba(255, 255, 255, 0.4)',
    stroke: 'rgba(255, 255, 255, 0.25)',
    strokeWidth: 3,
  },
}

export function ReadAbacusPicture({
  value,
  columns,
  maxHeight,
  beads = 'shown',
  onDark = false,
  fill = false,
}: {
  value: number
  columns: number
  /** CSS height cap of the drawing */
  maxHeight: string
  /** `hidden`: the rods and the bar alone */
  beads?: 'shown' | 'hidden'
  /** On a dark card: rods and a bar that can be seen there, beads or no beads */
  onDark?: boolean
  /** The item's picture (input step 3): drawn at the cap's height, not only under it */
  fill?: boolean
}) {
  const appConfig = useAbacusConfig()
  return (
    <div
      data-element="read-abacus-picture"
      data-columns={columns}
      data-beads={beads}
      data-fill={fill ? 'true' : undefined}
      className={css({
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        width: '100%',
        '& svg': { width: 'auto', height: 'auto', maxWidth: '100%' },
        '&[data-beads="hidden"] .abacus-bead': { visibility: 'hidden' },
        '&[data-fill="true"] svg': { height: 'var(--read-abacus-max-h)' },
      })}
      style={{ ['--read-abacus-max-h' as string]: maxHeight }}
    >
      <div className={css({ '& svg': { maxHeight: 'var(--read-abacus-max-h)' } })}>
        <AbacusReact
          value={value}
          columns={columns}
          beadShape={appConfig.beadShape}
          colorScheme={appConfig.colorScheme}
          hideInactiveBeads={appConfig.hideInactiveBeads}
          customStyles={onDark ? ON_DARK : undefined}
          scaleFactor={2}
          interactive={false}
          showNumbers={false}
          animated={false}
        />
      </div>
    </div>
  )
}
