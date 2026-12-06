'use client'

/**
 * A stretch drawn as a trail (A39 D1–D4, the owner's sketches 7 and 8):
 * the start in a blue box, a hop per addition with its signed term, the
 * stops between, and the amber box at the end where the kid's digits go.
 * The kid's screen and the watcher draw it alike. It lays out with
 * `layoutTrail` and draws in one SVG on the sketches' 346-wide grid; the
 * abacus picture (the app's own drawing) hangs under it: the start's,
 * or after a wrong try the right number's, with the tick beside it. On the
 * kid's screen the picture is the answer pad's (A46) and only its dashed
 * line stays here.
 */

import { type AbacusCustomStyles, AbacusReact, useAbacusConfig } from '@soroban/abacus-react'
import { forwardRef, type ReactNode, type Ref, useId } from 'react'
import { css } from '../../../../../../styled-system/css'
import { layoutTrail, nodeAt, TRAIL_WIDTH, type TrailInput, type TrailNode } from './trailLayout'
import { ITS_SET, WHAT_DOES_IT_SHOW } from './words'

const W = TRAIL_WIDTH

/** The sketches' colours, and their dark-card counterparts */
const LOOKS = {
  light: {
    blue: { fill: '#dbeafe', stroke: '#3b82f6', text: '#1e3a8a' },
    green: { fill: '#dcfce7', stroke: '#16a34a', text: '#166534' },
    grey: { fill: '#f1f5f9', stroke: '#94a3b8', text: '#475569' },
    arc: '#64748b',
    pill: '#ffffff',
    pillText: '#1f2937',
    hotText: '#b45309',
    empty: { fill: '#ffffff', stroke: '#cbd5e1' },
    endFill: '#fffbeb',
    endText: '#111827',
    ring: '#fde68a',
    pipTodo: '#e2e8f0',
    pipText: '#94a3b8',
  },
  dark: {
    blue: { fill: '#1e3a8a', stroke: '#60a5fa', text: '#dbeafe' },
    green: { fill: '#14532d', stroke: '#4ade80', text: '#dcfce7' },
    grey: { fill: '#334155', stroke: '#94a3b8', text: '#e2e8f0' },
    arc: '#94a3b8',
    pill: '#1f2937',
    pillText: '#f3f4f6',
    hotText: '#fcd34d',
    empty: { fill: '#1f2937', stroke: '#475569' },
    endFill: '#422006',
    endText: '#fef3c7',
    ring: '#92400e',
    pipTodo: '#475569',
    pipText: '#94a3b8',
  },
} as const
const AMBER = '#f59e0b'
/** The room under the trail for a picture's dashed line */
const PICTURE_LINE = 22
const MARK = '#2563eb'
const RED = '#dc2626'

/**
 * How the trail stands:
 * - `typing`: the box takes digits (`typed`); a check-in on the way puts
 *   the marker at `here` and lights the hops still to go
 * - `right`: every stop filled, green, the box ticked; past the end
 *   (`beyond`), the extra hops small in amber under the box, the marker
 *   under the kid's number
 * - `held`: after a wrong try, every stop filled, the right number in the
 *   box, the kid's number struck by it
 */
export type TrailState =
  | { state: 'typing'; typed: string; here?: number }
  | { state: 'right'; beyond?: Beyond }
  | { state: 'held'; typed: number }

/**
 * A right try a hop or few past the end (A39 as amended): the hops past
 * it, signed, and the value after each; the last is where the kid is
 */
export interface Beyond {
  terms: readonly number[]
  values: readonly number[]
}

export interface TrailProps extends TrailInput {
  /** The value at each offset of the stretch, 0 (its start) … hops (its end) */
  values: readonly number[]
  trail: TrailState
  /** The picture under the trail: the start's, the right number's when held, or none */
  picture: 'start' | 'held' | null
  /** The pictures' rods */
  columns: number
  isDark: boolean
  /** The tick beside the held picture (the kid's screen; the watcher has none) */
  onTick?: () => void
  tickDisabled?: boolean
  /** The tick, for the view to focus */
  tickRef?: Ref<HTMLButtonElement>
  /**
   * The picture is drawn in the answer pad's keys' place, its ✓ the pad's
   * (the kid's screen, A46): the trail keeps the picture's dashed line and
   * draws neither the picture nor the tick
   */
  pictureInPad?: boolean
}

/** A number in a circle of radius r: its font, shrunk to fit */
const fitFont = (text: string, base: number, room: number) =>
  Math.min(base, (room / Math.max(1, text.length)) * 1.7)

/** The rods and the bar on a dark card (as Read the abacus's picture) */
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

/** A number on the abacus, drawn read-only in the kid's own abacus style, no numerals */
export function CountingPicture({
  value,
  columns,
  isDark,
}: {
  value: number
  columns: number
  isDark: boolean
}) {
  const appConfig = useAbacusConfig()
  return (
    <div
      data-element="counting-picture-abacus"
      data-value={value}
      data-columns={columns}
      className={css({
        display: 'flex',
        justifyContent: 'center',
        '& svg': { display: 'block', width: 'auto', height: 'auto', maxWidth: '100%' },
      })}
    >
      <div className={css({ '& svg': { maxHeight: 'var(--counting-picture-h)' } })}>
        <AbacusReact
          value={value}
          columns={columns}
          beadShape={appConfig.beadShape}
          colorScheme={appConfig.colorScheme}
          hideInactiveBeads={appConfig.hideInactiveBeads}
          customStyles={isDark ? ON_DARK : undefined}
          scaleFactor={2}
          interactive={false}
          showNumbers={false}
          animated={false}
        />
      </div>
    </div>
  )
}

/** The faint tiny abacus in the empty box: "the number on your abacus goes here" (two rods at 0) */
function Ghost({ cx, cy, color }: { cx: number; cy: number; color: string }) {
  const s = 0.26
  const w = 100 * s
  const h = 159 * s
  const bead = (x: number, y: number) =>
    `${x - 15},${y} ${x},${y - 8.5} ${x + 15},${y} ${x},${y + 8.5}`
  return (
    <g opacity={0.45} transform={`translate(${cx - w / 2},${cy - h / 2}) scale(${s})`}>
      <rect
        x={1}
        y={1}
        width={98}
        height={157}
        rx={8}
        fill="none"
        stroke={color}
        strokeWidth={2.5}
      />
      {[31, 69].map((x) => (
        <g key={x}>
          <line x1={x} y1={5} x2={x} y2={154} stroke={AMBER} strokeWidth={3.5} />
          <polygon points={bead(x, 15)} fill="#64748b" />
          {[0, 1, 2, 3].map((j) => (
            <polygon key={j} points={bead(x, 58 + (j + 1) * 19)} fill="#64748b" />
          ))}
        </g>
      ))}
      <rect x={3} y={41.5} width={94} height={5} fill={color} />
    </g>
  )
}

/** The round blue tick: "it's set", after a wrong try */
export const TickButton = forwardRef<
  HTMLButtonElement,
  { onClick: () => void; disabled?: boolean }
>(function TickButton({ onClick, disabled }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      data-action="counting-set"
      aria-label={ITS_SET}
      onClick={onClick}
      disabled={disabled}
      className={css({
        flexShrink: 0,
        width: '54px',
        height: '54px',
        borderRadius: '50%',
        border: 'none',
        display: 'grid',
        placeItems: 'center',
        cursor: 'pointer',
        backgroundColor: 'blue.600',
        color: 'white',
        _hover: { backgroundColor: 'blue.700' },
        _focusVisible: { outline: '3px solid', outlineColor: 'blue.300', outlineOffset: '2px' },
        _disabled: { cursor: 'not-allowed', opacity: 0.6 },
      })}
    >
      <svg viewBox="0 0 54 54" width="54" height="54" aria-hidden="true">
        <path
          d="M 16 28 l 8 8 l 15 -17"
          fill="none"
          stroke="currentColor"
          strokeWidth={5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
})

/**
 * The hops past the end of a right try (A39 as amended), small and amber
 * under the end box: from the box down to the first, then on to the right,
 * the last (the kid's number) right under the box with the marker below.
 * Drawn under the trail's own box, so nothing of the trail moves.
 */
function BeyondHops({
  beyond,
  x,
  top,
  small,
  look,
  arrow,
}: {
  beyond: Beyond
  x: number
  top: number
  small: boolean
  look: (typeof LOOKS)['light' | 'dark']
  arrow: string
}) {
  const p = beyond.values.length
  const r = small ? 11 : 13
  const gap = small ? 32 : 38
  const y = top + (small ? 30 : 36)
  const xs = beyond.values.map((_, k) => x - gap * (p - 1 - k))
  return (
    <g data-element="counting-beyond" data-at={beyond.values[p - 1]} data-hops={p}>
      {xs.map((nx, k) => {
        const from = k === 0 ? { x, y: top + 3 } : { x: xs[k - 1] + r, y: y - 2 }
        const to = k === 0 ? { x: nx, y: y - r - 2 } : { x: nx - r - 1, y: y - 2 }
        const path =
          k === 0
            ? `M ${from.x} ${from.y} Q ${(from.x + to.x) / 2 - 6} ${(from.y + to.y) / 2} ${to.x} ${to.y}`
            : `M ${from.x} ${from.y} Q ${(from.x + to.x) / 2} ${y - 18} ${to.x} ${to.y}`
        const term = beyond.terms[k]
        const label = term < 0 ? `−${Math.abs(term)}` : `+${term}`
        const text = String(beyond.values[k])
        return (
          <g key={nx} data-element="counting-beyond-hop" data-term={term}>
            <path d={path} fill="none" stroke={AMBER} strokeWidth={2} markerEnd={arrow} />
            <text
              x={k === 0 ? Math.min(from.x, to.x) - 8 : (from.x + to.x) / 2}
              y={k === 0 ? (from.y + to.y) / 2 + 4 : y - 16}
              textAnchor={k === 0 ? 'end' : 'middle'}
              fontSize={small ? 10 : 11.5}
              fontWeight={800}
              fill={look.hotText}
            >
              {label}
            </text>
            <circle cx={nx} cy={y} r={r} fill={look.endFill} stroke={AMBER} strokeWidth={2} />
            <text
              x={nx}
              y={y + 4}
              textAnchor="middle"
              fontSize={fitFont(text, small ? 10.5 : 12, r * 2 - 2)}
              fontWeight={800}
              fill={look.hotText}
            >
              {text}
            </text>
          </g>
        )
      })}
      <polygon
        data-element="counting-marker"
        data-at={beyond.values[p - 1]}
        points={`${x - 8},${y + r + 15} ${x + 8},${y + r + 15} ${x},${y + r + 4}`}
        fill={MARK}
      />
    </g>
  )
}

export const Trail = forwardRef<SVGGElement, TrailProps>(function Trail(
  {
    terms,
    running,
    pips,
    values,
    trail,
    picture,
    columns,
    isDark,
    onTick,
    tickDisabled,
    tickRef,
    pictureInPad = false,
  },
  answerRef
) {
  const look = isDark ? LOOKS.dark : LOOKS.light
  const id = useId().replace(/:/g, '')
  const layout = layoutTrail({ terms, running, pips })
  const small = layout.small
  const r = small ? 12 : 17
  const n = layout.hops
  const end = values[n]
  const here = trail.state === 'typing' ? trail.here : undefined
  const done = trail.state !== 'typing'

  const startNode = layout.nodes[0]
  const endNode = layout.nodes[layout.nodes.length - 1]
  const pictureNode = picture === 'start' ? startNode : picture === 'held' ? endNode : null
  // Room under the trail for the picture's dashed line
  const connector = pictureNode ? PICTURE_LINE : 0
  const height = layout.height + connector
  const bottom = layout.top + height

  const stopLook =
    trail.state === 'right' ? look.green : trail.state === 'held' ? look.grey : look.blue
  const startLook = stopLook

  const sw0 = small ? 40 : 58
  const sh = small ? 36 : 50
  const ew0 = small ? 46 : 66
  const eh = small ? 40 : 56

  const drawNode = (node: TrailNode) => {
    const { x, y } = node
    if (node.kind === 'join') {
      return <circle key={`j${node.offset}`} cx={x} cy={y} r={3.5} fill={look.empty.stroke} />
    }
    if (node.kind === 'start') {
      const text = String(values[0])
      const w = Math.max(sw0, text.length * (small ? 11 : 15) + 16)
      return (
        <g key="start" data-element="counting-trail-start" data-value={values[0]}>
          <rect
            x={x - w / 2}
            y={y - sh / 2}
            width={w}
            height={sh}
            rx={10}
            fill={startLook.fill}
            stroke={startLook.stroke}
            strokeWidth={2.5}
          />
          <text
            x={x}
            y={y + (small ? 6 : 9)}
            textAnchor="middle"
            fontSize={small ? 18 : 26}
            fontWeight={800}
            fill={startLook.text}
          >
            {text}
          </text>
        </g>
      )
    }
    if (node.kind === 'end') {
      const shown = trail.state === 'typing' ? trail.typed : String(end)
      const w = Math.max(ew0, shown.length * (small ? 12 : 16) + 18)
      const right = trail.state === 'right'
      return (
        <g
          key="end"
          ref={answerRef}
          data-element="counting-answer"
          data-verdict={right ? 'correct' : trail.state === 'held' ? 'incorrect' : 'none'}
          aria-label={WHAT_DOES_IT_SHOW}
          tabIndex={-1}
          className={css({ outline: 'none' })}
        >
          {!right && (
            <rect
              x={x - w / 2 - 4}
              y={y - eh / 2 - 4}
              width={w + 8}
              height={eh + 8}
              rx={14}
              fill="none"
              stroke={look.ring}
              strokeWidth={4}
            />
          )}
          <rect
            x={x - w / 2}
            y={y - eh / 2}
            width={w}
            height={eh}
            rx={11}
            fill={right ? look.green.fill : look.endFill}
            stroke={right ? look.green.stroke : AMBER}
            strokeWidth={3}
          />
          {shown.length > 0 ? (
            <text
              data-element="counting-answer-digits"
              x={x}
              y={y + (small ? 7 : 10)}
              textAnchor="middle"
              fontSize={small ? 19 : 28}
              fontWeight={800}
              fill={right ? look.green.text : look.endText}
            >
              {shown}
            </text>
          ) : (
            <>
              <Ghost cx={x - (small ? 6 : 8)} cy={y} color={look.endText} />
              <line
                x1={x + (small ? 12 : 16)}
                y1={y - 13}
                x2={x + (small ? 12 : 16)}
                y2={y + 13}
                stroke={look.endText}
                strokeWidth={2}
              />
            </>
          )}
          {right && (
            <g data-element="counting-right-badge">
              <circle cx={x + w / 2 - 2} cy={y - eh / 2 + 2} r={11} fill="#16a34a" />
              <path
                d={`M ${x + w / 2 - 7} ${y - eh / 2 + 2} l 4 4 l 7 -8`}
                fill="none"
                stroke="#fff"
                strokeWidth={2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          )}
        </g>
      )
    }
    // A stop: filled with its value once reached (a check-in on the way) or once done
    const filled = done || (here !== undefined && node.offset <= here)
    if (filled) {
      const fill = here !== undefined && !done ? look.blue : stopLook
      const text = String(values[node.offset])
      return (
        <g key={`s${node.offset}`} data-element="counting-stop" data-filled="true">
          <circle cx={x} cy={y} r={r + 1} fill={fill.fill} stroke={fill.stroke} strokeWidth={2.2} />
          <text
            x={x}
            y={y + (small ? 4.5 : 5.5)}
            textAnchor="middle"
            fontSize={fitFont(text, small ? 12 : 15.5, small ? 21 : 30)}
            fontWeight={800}
            fill={fill.text}
          >
            {text}
          </text>
        </g>
      )
    }
    return (
      <circle
        key={`s${node.offset}`}
        data-element="counting-stop"
        data-filled="false"
        cx={x}
        cy={y}
        r={r - 4}
        fill={look.empty.fill}
        stroke={look.empty.stroke}
        strokeWidth={2.2}
      />
    )
  }

  // The marker under the stop the kid checked in at; over the dots when the zoomed trail hides it
  let marker: ReactNode = null
  if (here !== undefined && !done) {
    const node = nodeAt(layout, here)
    const hidden = !node && layout.gap
    const x = node ? node.x : layout.gap ? layout.gap.midX : 0
    const y = node ? node.y : layout.gap ? layout.gap.y : 0
    const below = node?.kind === 'start' ? sh / 2 : r
    marker = (
      <g data-element="counting-marker" data-at={values[here]}>
        {hidden && (
          <g data-element="counting-marker-value">
            <rect
              x={x - (String(values[here]).length * 8 + 12) / 2}
              y={y - 12}
              width={String(values[here]).length * 8 + 12}
              height={24}
              rx={12}
              fill={look.blue.fill}
              stroke={look.blue.stroke}
              strokeWidth={2.2}
            />
            <text
              x={x}
              y={y + 4.5}
              textAnchor="middle"
              fontSize={12}
              fontWeight={800}
              fill={look.blue.text}
            >
              {values[here]}
            </text>
          </g>
        )}
        <polygon
          points={`${x - 9},${y + below + 16} ${x + 9},${y + below + 16} ${x},${y + below + 4}`}
          fill={MARK}
        />
      </g>
    )
  }

  const beyond = trail.state === 'right' ? trail.beyond : undefined
  const pictureValue = picture === 'held' ? end : values[0]
  const struck = trail.state === 'held' ? String(trail.typed) : null

  return (
    <div
      data-component="counting-trail"
      // The box the kid sees, for the reward's place (A45): the item's
      // container keeps the track's height when a right trail closes up
      data-focus-box=""
      data-hops={n}
      data-rows={layout.rows}
      data-zoomed={layout.zoomed}
      data-state={trail.state}
      // The width sideways reads the trail's height with room for a
      // picture's line, picture or not, so it never changes within a stretch
      style={{ ['--trail-aspect' as string]: W / (layout.height + PICTURE_LINE) }}
      className={css({
        containerType: 'inline-size',
        width: '100%',
        maxWidth: '30rem',
        // A phone held sideways: the trail as wide as its height allows,
        // so the whole of it, answer box and all, is on screen beside the
        // keypad (D13)
        '@media (max-height: 500px)': {
          maxWidth: 'min(30rem, calc((100dvh - 150px) * var(--trail-aspect)))',
        },
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      })}
    >
      <svg
        viewBox={`0 ${layout.top} ${W} ${height}`}
        width="100%"
        aria-hidden={false}
        className={css({ display: 'block', flexShrink: 0, overflow: 'visible' })}
        style={{ fontFamily: 'inherit' }}
      >
        <defs>
          <marker
            id={`${id}a`}
            viewBox="0 0 10 10"
            refX={7}
            refY={5}
            markerWidth={7}
            markerHeight={7}
            orient="auto"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill={look.arc} />
          </marker>
          <marker
            id={`${id}h`}
            viewBox="0 0 10 10"
            refX={7}
            refY={5}
            markerWidth={5}
            markerHeight={5}
            orient="auto"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill={AMBER} />
          </marker>
        </defs>

        {layout.pips.map((p, i) => (
          <g key={`p${i}`} data-element="counting-pip" data-state={p.state}>
            <rect
              x={p.x}
              y={p.y}
              width={26}
              height={10}
              rx={5}
              fill={p.state === 'done' ? '#22c55e' : p.state === 'here' ? AMBER : look.pipTodo}
            />
            <text
              x={p.x + 13}
              y={p.y + 22}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={p.state === 'here' ? 800 : 500}
              fill={p.state === 'here' ? look.hotText : look.pipText}
            >
              {p.label}
            </text>
          </g>
        ))}

        {layout.turn && (
          <path
            d={layout.turn}
            fill="none"
            stroke={look.empty.stroke}
            strokeWidth={2.2}
            strokeDasharray="4 5"
            strokeLinecap="round"
          />
        )}

        {pictureNode && (
          <line
            x1={pictureNode.x}
            y1={pictureNode.y + (picture === 'start' ? sh / 2 + 4 : eh / 2 + 8)}
            x2={pictureNode.x}
            y2={bottom - 2}
            stroke={picture === 'held' ? '#fcd34d' : '#93c5fd'}
            strokeWidth={2.5}
            strokeDasharray="3 5"
            strokeLinecap="round"
          />
        )}

        {layout.arcs.map((a) => {
          const hot = here !== undefined && !done && a.offset > here
          const fs = small ? 13 : 17
          const pw = (small ? 9 : 11) * a.label.length + 8
          return (
            <g key={`h${a.offset}`} data-element="counting-hop" data-lit={hot} data-term={a.term}>
              <path
                d={a.path}
                fill="none"
                stroke={hot ? AMBER : look.arc}
                strokeWidth={hot ? 4 : 2.2}
                strokeLinecap="round"
                markerEnd={`url(#${id}${hot ? 'h' : 'a'})`}
              />
              <rect
                x={a.pillX - pw / 2}
                y={a.pillY - (fs + 6) / 2}
                width={pw}
                height={fs + 6}
                rx={(fs + 6) / 2}
                fill={look.pill}
                stroke={hot ? AMBER : look.arc}
                strokeWidth={hot ? 2 : 1.2}
              />
              <text
                x={a.pillX}
                y={a.pillY + fs * 0.36}
                textAnchor="middle"
                fontSize={fs}
                fontWeight={800}
                fill={hot ? look.hotText : look.pillText}
              >
                {a.label}
              </text>
            </g>
          )
        })}

        {layout.gap?.dots.map((x) => (
          <circle key={`d${x}`} cx={x} cy={layout.gap?.y} r={2.6} fill={look.arc} />
        ))}

        {layout.nodes.map(drawNode)}
        {marker}

        {beyond && beyond.values.length > 0 && (
          <BeyondHops
            beyond={beyond}
            x={endNode.x}
            top={endNode.y + eh / 2}
            small={small}
            look={look}
            arrow={`url(#${id}h)`}
          />
        )}

        {struck !== null && (
          <g data-element="counting-struck" data-value={struck}>
            <text
              x={endNode.x - 38}
              y={endNode.y + eh / 2 + 22}
              textAnchor="middle"
              fontSize={19}
              fontWeight={700}
              fill={RED}
            >
              {struck}
            </text>
            <line
              x1={endNode.x - 38 - struck.length * 5.6}
              y1={endNode.y + eh / 2 + 15.5}
              x2={endNode.x - 38 + struck.length * 5.6}
              y2={endNode.y + eh / 2 + 15.5}
              stroke={RED}
              strokeWidth={2}
            />
          </g>
        )}
      </svg>

      {picture && !pictureInPad && (
        <div
          data-element="counting-picture-row"
          data-picture={picture}
          className={css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: picture === 'start' ? 'flex-start' : 'flex-end',
            gap: '0.5rem',
            minHeight: 0,
            // The sketch's 4-unit margin from the card's edge
            paddingX: '1.2cqw',
          })}
        >
          {picture === 'held' && (
            <div
              className={css({
                flex: '1 1 0',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
              })}
            >
              {onTick && <TickButton ref={tickRef} onClick={onTick} disabled={tickDisabled} />}
            </div>
          )}
          <div
            data-element="counting-picture"
            data-value={pictureValue}
            className={css({
              flexShrink: 0,
              padding: '1.5cqw',
              borderRadius: '12px',
              border: '2.5px solid',
              backgroundColor: isDark ? 'gray.900' : 'white',
              // A picture of `columns` rods: the sketch's 38 a rod, 24 more, at 0.92
              width: 'var(--counting-picture-w)',
            })}
            style={{
              borderColor: picture === 'held' ? '#fcd34d' : '#93c5fd',
              ['--counting-picture-w' as string]: `${(((columns * 38 + 24) * 0.92 + 16) / W) * 100}cqw`,
              ['--counting-picture-h' as string]: 'min(46cqw, 24dvh)',
            }}
          >
            <CountingPicture value={pictureValue} columns={columns} isDark={isDark} />
          </div>
        </div>
      )}
    </div>
  )
})
