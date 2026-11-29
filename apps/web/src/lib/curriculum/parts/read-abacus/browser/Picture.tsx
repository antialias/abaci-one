'use client'

/**
 * A number on the abacus, drawn read-only (`@soroban/abacus-react`, the
 * kid's own abacus style), one rod per column of the item. It fills the
 * width it is given, up to a height that keeps the keypad on screen.
 */

import { AbacusReact, useAbacusConfig } from '@soroban/abacus-react'
import { css } from '../../../../../../styled-system/css'

export function ReadAbacusPicture({
  value,
  columns,
  maxHeight,
}: {
  value: number
  columns: number
  /** CSS height cap of the drawing */
  maxHeight: string
}) {
  const appConfig = useAbacusConfig()
  return (
    <div
      data-element="read-abacus-picture"
      data-columns={columns}
      className={css({
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        width: '100%',
        '& svg': { width: 'auto', height: 'auto', maxWidth: '100%' },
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
