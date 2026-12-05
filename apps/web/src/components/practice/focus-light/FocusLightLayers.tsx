'use client'

/**
 * The focus light's layers (A45), the first child of each kind's problem
 * container: one layer per look, each drawn once, and the levels cross-fade
 * by opacity alone (`FocusLight.css` shows the look the practice shell's
 * `data-light` / `data-stalled` name). Nothing else ever transitions, so a
 * step or a slow cooling repaints nothing while the kid works.
 *
 * The rays are plain SVG, so they draw alike in Chrome's and Safari's
 * engines: thin wedges fanning out from the box's centre, through a mask
 * that follows the box's shape (a blurred white stroke round the box, the
 * box itself black, so no ray falls on the problem). The `<svg>` is the
 * box's size and overflows it as ink, which never adds to the card's scroll
 * range. The ids are per instance: arithmetic has two containers on screen
 * during the slide.
 */

import { useId } from 'react'

/** How far the wedges reach from the centre: past any problem box */
const RAY_LENGTH = 700
/** A ray every 12°, from 4° (clockwise from the top), each about 4.5° wide */
const RAY_EVERY_DEG = 12
const RAY_FROM_DEG = 4
const RAY_WIDTH_DEG = 4.5

/** The wedges, built once */
const RAYS_PATH = (() => {
  const at = (deg: number) => {
    const r = (deg * Math.PI) / 180
    return `${(RAY_LENGTH * Math.sin(r)).toFixed(1)} ${(-RAY_LENGTH * Math.cos(r)).toFixed(1)}`
  }
  let d = ''
  for (let a = RAY_FROM_DEG; a < 360 + RAY_FROM_DEG; a += RAY_EVERY_DEG) {
    d += `M0 0L${at(a)}L${at(a + RAY_WIDTH_DEG)}Z`
  }
  return d
})()

/** A region for the mask and the filters, in px about the box: room for the reach */
const REGION = { x: -1000, y: -1000, width: 4000, height: 4000 }

export function FocusLightLayers() {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const mask = `fl-mask-${id}`
  const soft = `fl-soft-${id}`
  const reachPhone = `fl-reach-s-${id}`
  const reachTablet = `fl-reach-l-${id}`
  return (
    <span data-focus-light="" aria-hidden="true">
      <span data-fl-look="0" />
      <span data-fl-look="1" />
      <span data-fl-look="2" />
      <span data-fl-look="3" />
      <svg
        data-fl-look="rays"
        focusable="false"
        aria-hidden="true"
        style={
          {
            '--fl-reach-filter-s': `url(#${reachPhone})`,
            '--fl-reach-filter-l': `url(#${reachTablet})`,
          } as React.CSSProperties
        }
      >
        <defs>
          {/* The fade outward from the box's edge (phone and tablet reaches) */}
          <filter id={reachPhone} filterUnits="userSpaceOnUse" {...REGION}>
            <feGaussianBlur stdDeviation="30" />
          </filter>
          <filter id={reachTablet} filterUnits="userSpaceOnUse" {...REGION}>
            <feGaussianBlur stdDeviation="45" />
          </filter>
          {/* The rays' own softness */}
          <filter id={soft} filterUnits="userSpaceOnUse" {...REGION}>
            <feGaussianBlur stdDeviation="5" />
          </filter>
          <mask id={mask} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" {...REGION}>
            <rect data-fl-reach="" width="100%" height="100%" rx="14" fill="none" stroke="#fff" />
            <rect width="100%" height="100%" rx="14" fill="#000" />
          </mask>
        </defs>
        <g mask={`url(#${mask})`}>
          <svg x="50%" y="50%" overflow="visible">
            <path data-fl-ray="" d={RAYS_PATH} filter={`url(#${soft})`} />
          </svg>
        </g>
      </svg>
      <span data-fl-look="halo" />
    </span>
  )
}
