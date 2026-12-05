'use client'

/**
 * The reward (A45): one crisp white-gold sparkle, four long points with short
 * rays between, centred just under the problem's bottom edge for about
 * 450 ms, then gone. Placed from the problem's rectangle at the verdict and
 * drawn over the page, so it does not ride the problem's slide-off. Under
 * `prefers-reduced-motion` it fades without scaling (`FocusLight.css`).
 */

import { createPortal } from 'react-dom'
import type { Sparkle } from './useFocusLight'

/** The four long points and the four short rays, on a 32 px square */
const POINTS =
  'M16 0 L18 13.2 L32 16 L18 18.8 L16 32 L14 18.8 L0 16 L14 13.2 Z'
const RAYS = 'M16 16 L24.5 7.5 M16 16 L24.5 24.5 M16 16 L7.5 24.5 M16 16 L7.5 7.5'

export function RewardSparkle({
  sparkle,
  onDone,
}: {
  sparkle: Sparkle | null
  onDone: () => void
}) {
  if (!sparkle || typeof document === 'undefined') return null
  return createPortal(
    <div
      key={sparkle.key}
      data-component="reward-sparkle"
      aria-hidden="true"
      onAnimationEnd={onDone}
      style={{ left: sparkle.x, top: sparkle.y }}
    >
      <svg width="32" height="32" viewBox="0 0 32 32" role="presentation">
        <defs>
          <radialGradient id="reward-sparkle-fill" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="45%" stopColor="#fff7d6" />
            <stop offset="100%" stopColor="#f5c542" />
          </radialGradient>
        </defs>
        <path d={RAYS} stroke="#f7d774" strokeWidth="1.2" strokeLinecap="round" />
        <path d={POINTS} fill="url(#reward-sparkle-fill)" stroke="#e9b528" strokeWidth="0.6" />
        <circle cx="16" cy="16" r="2.2" fill="#ffffff" />
      </svg>
    </div>,
    document.body
  )
}
