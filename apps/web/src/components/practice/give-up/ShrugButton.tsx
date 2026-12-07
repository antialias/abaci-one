'use client'

/**
 * The give-up button (A48): a small character that shrugs. A real
 * `<button>` the size of Watch again (A43), its body a rounded square drawn
 * in slate on a light fill, its mitten hands sticking out past the outline
 * on both sides, so the gesture reads from the silhouette. It knows nothing
 * of the screen it sits on: the screen chooses its `pose`.
 *
 * Moving between poses is one continuous motion of the parts (`shrugRig`):
 * each part springs or eases from where it is toward the new pose, written
 * straight onto the SVG's attributes frame by frame while anything moves
 * (no React render per frame, no animation frame at rest). Under
 * `prefers-reduced-motion` the parts go to the new pose at once.
 *
 * The drawing overflows the button (the hands); the `<svg>` has no border
 * radius and no `foreignObject` (WebKit clips both), and nothing on it is a
 * CSS transform.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { css } from '../../../../styled-system/css'
import {
  aimRig,
  BODY,
  drawingOf,
  MITTEN_PATH,
  PUPIL_R,
  type RigDrawing,
  rigAt,
  rigParams,
  type ShrugPose,
  settleRig,
  stepRig,
  TICKS_PATH,
} from './shrugRig'

export type { ShrugPose } from './shrugRig'

/** The drawing's box around the body (the hands' reach), in px from the body's top left */
const VIEW = { x: -34, y: -30, width: BODY + 68, height: BODY + 52 }

interface Ink {
  line: string
  fill: string
  eye: string
  pupil: string
  hand: string
}
const LIGHT: Ink = {
  line: '#334155', // slate.700
  fill: '#f1f5f9', // slate.100
  eye: '#ffffff',
  pupil: '#334155',
  hand: '#f8d5bb',
}
const DARK: Ink = {
  line: '#cbd5e1', // slate.300
  fill: '#334155', // slate.700
  eye: '#f1f5f9',
  pupil: '#1e293b',
  hand: '#e2b593',
}

export interface ShrugButtonProps {
  pose: ShrugPose
  onClick: () => void
  isDark: boolean
  /** Shown but not live (its moments after a tap): no tap is taken */
  disabled?: boolean
  className?: string
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

type PartName = keyof Omit<RigDrawing, 'leftPupil' | 'rightPupil' | 'ticksOpacity' | 'browsOpacity'>

/** Write a drawing onto the parts (the attributes React rendered first) */
function paint(parts: Map<string, SVGElement>, d: RigDrawing) {
  const set = (name: string, attr: string, value: string) =>
    parts.get(name)?.setAttribute(attr, value)
  for (const name of ['rightArm', 'leftArm'] as const) {
    set(`${name}.outline`, 'd', d[name])
    set(`${name}.skin`, 'd', d[name])
  }
  for (const name of ['rightHand', 'leftHand', 'rightTicks', 'leftTicks'] as const) {
    set(name, 'transform', d[name])
  }
  set('rightTicks', 'opacity', d.ticksOpacity)
  set('leftTicks', 'opacity', d.ticksOpacity)
  set('brows', 'opacity', d.browsOpacity)
  for (const name of ['leftEye', 'rightEye'] as const) {
    set(`${name}.white`, 'd', d[name])
    set(`${name}.clip`, 'd', d[name])
    set(`${name}.line`, 'd', d[name])
  }
  for (const name of ['leftPupil', 'rightPupil'] as const) {
    set(name, 'cx', d[name].cx)
    set(name, 'cy', d[name].cy)
  }
  for (const name of ['leftBrow', 'rightBrow', 'mouth'] as const satisfies readonly PartName[]) {
    set(name, 'd', d[name])
  }
}

export function ShrugButton({ pose, onClick, isDark, disabled, className }: ShrugButtonProps) {
  // The first drawing, rendered once; every later one is painted
  const [first] = useState(() => drawingOf(rigParams(rigAt(pose))))
  const rig = useRef(rigAt(pose))
  const parts = useRef(new Map<string, SVGElement>())
  const frame = useRef<number | null>(null)
  const ink = isDark ? DARK : LIGHT
  const id = `shrug-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  const part = (name: string) => (el: SVGElement | null) => {
    if (el) parts.current.set(name, el)
    else parts.current.delete(name)
  }

  // A new pose: aim the parts at it from where they are, and run the
  // springs until everything rests (reduced motion: there at once)
  useLayoutEffect(() => {
    const r = rig.current
    aimRig(r, pose)
    const noFrames = typeof window === 'undefined' || typeof requestAnimationFrame !== 'function'
    if (prefersReducedMotion() || noFrames) {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
      settleRig(r)
      paint(parts.current, drawingOf(rigParams(r)))
      return
    }
    if (frame.current !== null) return
    let last: number | null = null
    const tick = (now: number) => {
      const dt = last === null ? 1 / 60 : (now - last) / 1000
      last = now
      const moving = stepRig(r, dt)
      paint(parts.current, drawingOf(rigParams(r)))
      frame.current = moving ? requestAnimationFrame(tick) : null
    }
    frame.current = requestAnimationFrame(tick)
  }, [pose])

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
    },
    []
  )

  const side = (s: 'right' | 'left') => {
    const armName = s === 'right' ? 'rightArm' : 'leftArm'
    const hand = s === 'right' ? 'rightHand' : 'leftHand'
    const ticks = s === 'right' ? 'rightTicks' : 'leftTicks'
    return {
      arm: (
        <>
          <path
            ref={part(`${armName}.outline`)}
            d={first[armName]}
            fill="none"
            stroke={ink.line}
            strokeWidth={6.4}
            strokeLinecap="round"
          />
          <path
            ref={part(`${armName}.skin`)}
            d={first[armName]}
            fill="none"
            stroke={ink.hand}
            strokeWidth={3.4}
            strokeLinecap="round"
          />
        </>
      ),
      hand: (
        <>
          <g ref={part(ticks)} transform={first[ticks]} opacity={first.ticksOpacity}>
            <path
              d={TICKS_PATH}
              fill="none"
              stroke={ink.line}
              strokeWidth={1.4}
              strokeLinecap="round"
            />
          </g>
          <g ref={part(hand)} transform={first[hand]}>
            <path
              d={MITTEN_PATH}
              fill={ink.hand}
              stroke={ink.line}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
          </g>
        </>
      ),
    }
  }
  const right = side('right')
  const left = side('left')
  // The left arm is the right one's drawing mirrored about the body's middle
  const mirror = `matrix(-1 0 0 1 ${BODY} 0)`

  return (
    <button
      type="button"
      data-action="give-up"
      data-pose={pose}
      aria-label="I give up"
      onClick={onClick}
      disabled={disabled}
      className={`${css({
        position: 'relative',
        display: 'block',
        width: '48px',
        height: '48px',
        padding: 0,
        border: 'none',
        background: 'transparent',
        cursor: 'pointer',
        borderRadius: '12px',
        WebkitTapHighlightColor: 'transparent',
        _disabled: { cursor: 'default' },
        _focusVisible: {
          outline: '3px solid',
          outlineColor: isDark ? 'blue.300' : 'blue.500',
          outlineOffset: '3px',
        },
      })}${className ? ` ${className}` : ''}`}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        width={VIEW.width}
        height={VIEW.height}
        viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.width} ${VIEW.height}`}
        style={{
          position: 'absolute',
          left: `${VIEW.x}px`,
          top: `${VIEW.y}px`,
          overflow: 'visible',
          pointerEvents: 'none',
        }}
      >
        <defs>
          <clipPath id={`${id}-left-eye`}>
            <path ref={part('leftEye.clip')} d={first.leftEye} />
          </clipPath>
          <clipPath id={`${id}-right-eye`}>
            <path ref={part('rightEye.clip')} d={first.rightEye} />
          </clipPath>
        </defs>
        {/* The arms come from behind the body */}
        <g transform={mirror}>{left.arm}</g>
        {right.arm}
        <rect
          x={1}
          y={1}
          width={BODY - 2}
          height={BODY - 2}
          rx={11}
          fill={ink.fill}
          stroke={ink.line}
          strokeWidth={2}
        />
        {(['leftEye', 'rightEye'] as const).map((eye) => {
          const pupil = eye === 'leftEye' ? 'leftPupil' : 'rightPupil'
          return (
            <g key={eye}>
              <path ref={part(`${eye}.white`)} d={first[eye]} fill={ink.eye} />
              <g clipPath={`url(#${id}-${eye === 'leftEye' ? 'left' : 'right'}-eye)`}>
                <circle
                  ref={part(pupil)}
                  cx={first[pupil].cx}
                  cy={first[pupil].cy}
                  r={PUPIL_R}
                  fill={ink.pupil}
                />
              </g>
              <path
                ref={part(`${eye}.line`)}
                d={first[eye]}
                fill="none"
                stroke={ink.line}
                strokeWidth={1.3}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          )
        })}
        <g ref={part('brows')} opacity={first.browsOpacity}>
          {(['leftBrow', 'rightBrow'] as const).map((brow) => (
            <path
              key={brow}
              ref={part(brow)}
              d={first[brow]}
              fill="none"
              stroke={ink.line}
              strokeWidth={1.6}
              strokeLinecap="round"
            />
          ))}
        </g>
        <path
          ref={part('mouth')}
          data-part="mouth"
          d={first.mouth}
          fill={ink.line}
          stroke={ink.line}
          strokeWidth={1.6}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <g transform={mirror}>{left.hand}</g>
        {right.hand}
      </svg>
    </button>
  )
}
