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

import { AbacusReact, useAbacusConfig } from '@soroban/abacus-react'
import { css } from '../../../../../../styled-system/css'

export function ReadAbacusPicture({
  value,
  columns,
  maxHeight,
  beads = 'shown',
}: {
  value: number
  columns: number
  /** CSS height cap of the drawing */
  maxHeight: string
  /** `hidden`: the rods and the bar alone */
  beads?: 'shown' | 'hidden'
}) {
  const appConfig = useAbacusConfig()
  return (
    <div
      data-element="read-abacus-picture"
      data-columns={columns}
      data-beads={beads}
      className={css({
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        width: '100%',
        '& svg': { width: 'auto', height: 'auto', maxWidth: '100%' },
        '&[data-beads="hidden"] .abacus-bead': { visibility: 'hidden' },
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
          scaleFactor={2}
          interactive={false}
          showNumbers={false}
          animated={false}
        />
      </div>
    </div>
  )
}
