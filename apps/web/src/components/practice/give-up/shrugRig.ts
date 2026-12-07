/**
 * The shrugging character's rig (A48): its parts as numbers, a pose as a
 * set of targets for them, and the drawing they make. Pure and client-safe.
 *
 * Every part moves on its own spring toward its pose's target
 * (`stepRig`): the hands and arms with a little spring in them, the eyes,
 * brows, mouth and the motion ticks eased (critically damped); into the
 * look, the calm moment, the hands drop slower and settle with no bounce.
 * A hand is a solid thing: it keeps one shape and one handedness in every
 * pose and only travels and turns with its arm (never scaled, flattened or
 * flipped). A new pose mid-move only changes the targets, so the motion
 * bends from where the parts are, at the speed they have: nothing jumps and
 * no picture is swapped. The drawing (`drawingOf`) is plain SVG attributes
 * (paths, a transform attribute, cx/cy), the same in every browser engine:
 * no CSS transforms on SVG (WebKit's `transform-origin` and `transform-box`
 * differ), no path morphing in CSS (WebKit has no CSS `d`).
 *
 * Units are CSS px: the body is the 48 px square of Watch again (A43), its
 * top left at 0,0. The right arm is drawn here; the left is the same drawing
 * mirrored about the body's middle (x = 24), from its own numbers.
 */

export type ShrugPose = 'shrug' | 'bigger' | 'up' | 'look'

export const SHRUG_POSES: readonly ShrugPose[] = ['shrug', 'bigger', 'up', 'look']

/** The body's side and corner radius, as Watch again's button (A43) */
export const BODY = 48

/** One arm and hand, in the right arm's frame */
export interface ArmParams {
  /** The wrist */
  x: number
  y: number
  /** The hand's direction, degrees clockwise from pointing straight out */
  angle: number
  /** How far the arm bows from a straight line (px; positive bows up/inward) */
  bend: number
}

/** Every moving part's number */
export interface RigParams {
  right: ArmParams
  left: ArmParams
  /** Both pupils' offset from the eye's middle (negative x: toward the answer) */
  pupilX: number
  pupilY: number
  /** 1 open, 0 closed (two small arcs) */
  eyes: number
  /** The brows' rise (negative is up) and their inner ends' extra rise */
  browLift: number
  browTilt: number
  /** The brows shown: 1, or 0 hidden (eyes squeezed shut) */
  brows: number
  /** The mouth's half width and half height: a flat line, or a small round "o" */
  mouthW: number
  mouthH: number
  /** The motion ticks by the hands: 0 none, 1 shown */
  ticks: number
}

const arm = (x: number, y: number, angle: number, bend: number): ArmParams => ({
  x,
  y,
  angle,
  bend,
})

/** Each pose's targets (`states.png`, at the real size of the screen) */
export const POSE_PARAMS: Record<ShrugPose, RigParams> = {
  // Hands beside the body's upper half, palms up; eyes up and toward the
  // answer; brows a little raised; a flat mouth
  shrug: {
    right: arm(51, 24.5, -14, 0),
    left: arm(51, 24.5, -14, 0),
    pupilX: -1.7,
    pupilY: -2,
    eyes: 1,
    browLift: -0.8,
    browTilt: 1,
    brows: 1,
    mouthW: 4.6,
    mouthH: 0,
    ticks: 0,
  },
  // Higher, the hands turned further up, brows high, the ticks showing; no
  // wider than the shrug, so it never reaches over the answer nor past the
  // card's edge on the narrowest phone (A48, the pad showing)
  bigger: {
    right: arm(51, 17, -40, -1.5),
    left: arm(51, 17, -40, -1.5),
    pupilX: -1.5,
    pupilY: -2.4,
    eyes: 1,
    browLift: -3,
    browTilt: 1.3,
    brows: 1,
    mouthW: 4.6,
    mouthH: 0,
    ticks: 1,
  },
  // Flung up above the body; eyes closed; a small "o"
  up: {
    right: arm(53, 3, -74, -4),
    left: arm(53, 3, -74, -4),
    pupilX: -1.7,
    pupilY: -2,
    eyes: 0,
    browLift: -2,
    browTilt: 0.3,
    brows: 0,
    mouthW: 1,
    mouthH: 1.4,
    ticks: 0,
  },
  // Lowered at its sides, hanging down and out (the hands turned there
  // with the arms, so the thumbs are on the outer side); both pupils fully toward the answer; a small "o"
  look: {
    right: arm(52, 32, 56, 1.5),
    left: arm(52, 32, 56, 1.5),
    pupilX: -2.5,
    pupilY: 0.3,
    eyes: 1,
    browLift: -1.3,
    browTilt: 0.7,
    brows: 1,
    mouthW: 1,
    mouthH: 1.4,
    ticks: 0,
  },
}

/** The numbers in a fixed order, and how each one moves */
const KEYS = [
  'right.x',
  'right.y',
  'right.angle',
  'right.bend',
  'left.x',
  'left.y',
  'left.angle',
  'left.bend',
  'pupilX',
  'pupilY',
  'eyes',
  'browLift',
  'browTilt',
  'brows',
  'mouthW',
  'mouthH',
  'ticks',
] as const
type Key = (typeof KEYS)[number]

/** Stiffness and damping per second²: the hands springy (the left a touch later), the face eased */
interface Spring {
  stiffness: number
  damping: number
}
const RIGHT_HAND: Spring = { stiffness: 320, damping: 21 }
const LEFT_HAND: Spring = { stiffness: 280, damping: 20 }
const EASED: Spring = { stiffness: 240, damping: 31 }
/** Into the look: the hands drop calmly, about 0.35 s, and stop without a bounce (critically damped) */
const CALM_RIGHT: Spring = { stiffness: 150, damping: 24.5 }
const CALM_LEFT: Spring = { stiffness: 135, damping: 23.2 }

function springsOf(right: Spring, left: Spring): Spring[] {
  return KEYS.map((k) => (k.startsWith('right.') ? right : k.startsWith('left.') ? left : EASED))
}
/** Each part's spring, by the pose it moves to */
const SPRINGS: Record<ShrugPose, Spring[]> = {
  shrug: springsOf(RIGHT_HAND, LEFT_HAND),
  bigger: springsOf(RIGHT_HAND, LEFT_HAND),
  up: springsOf(RIGHT_HAND, LEFT_HAND),
  look: springsOf(CALM_RIGHT, CALM_LEFT),
}

function read(p: RigParams, key: Key): number {
  const [a, b] = key.split('.') as [keyof RigParams, keyof ArmParams | undefined]
  return b ? (p[a] as ArmParams)[b] : (p[a] as number)
}

function paramsOf(values: readonly number[]): RigParams {
  const v = (key: Key) => values[KEYS.indexOf(key)]
  const side = (s: 'right' | 'left') =>
    arm(v(`${s}.x`), v(`${s}.y`), v(`${s}.angle`), v(`${s}.bend`))
  return {
    right: side('right'),
    left: side('left'),
    pupilX: v('pupilX'),
    pupilY: v('pupilY'),
    eyes: v('eyes'),
    browLift: v('browLift'),
    browTilt: v('browTilt'),
    brows: v('brows'),
    mouthW: v('mouthW'),
    mouthH: v('mouthH'),
    ticks: v('ticks'),
  }
}

/** The rig's moving state: where each number is, how fast it moves, where it is going and on which springs */
export interface Rig {
  at: number[]
  speed: number[]
  target: number[]
  springs: Spring[]
}

/** A rig at rest in a pose */
export function rigAt(pose: ShrugPose): Rig {
  const at = KEYS.map((k) => read(POSE_PARAMS[pose], k))
  return { at, speed: at.map(() => 0), target: [...at], springs: SPRINGS[pose] }
}

/** Aim every part at a pose, from wherever it is and at the speed it has */
export function aimRig(rig: Rig, pose: ShrugPose): void {
  rig.target = KEYS.map((k) => read(POSE_PARAMS[pose], k))
  rig.springs = SPRINGS[pose]
}

/** Put every part at its target at once (reduced motion) */
export function settleRig(rig: Rig): void {
  rig.at = [...rig.target]
  rig.speed = rig.at.map(() => 0)
}

/** The longest step the springs take at once: a slow frame is cut into these */
const MAX_STEP_S = 1 / 120
/** Close enough, and slow enough, to stop */
const REST = 0.004

/**
 * Move the rig on by `dt` seconds (semi-implicit Euler, in steps of at most
 * 1/120 s). Returns true while anything still moves; at rest every part is
 * put exactly on its target.
 */
export function stepRig(rig: Rig, dt: number): boolean {
  let left = Math.min(Math.max(dt, 0), 0.1)
  while (left > 0) {
    const h = Math.min(left, MAX_STEP_S)
    left -= h
    for (let i = 0; i < KEYS.length; i++) {
      const { stiffness, damping } = rig.springs[i]
      const pull = -stiffness * (rig.at[i] - rig.target[i]) - damping * rig.speed[i]
      rig.speed[i] += pull * h
      rig.at[i] += rig.speed[i] * h
    }
  }
  const moving = rig.at.some(
    (x, i) => Math.abs(x - rig.target[i]) > REST || Math.abs(rig.speed[i]) > REST
  )
  if (!moving) settleRig(rig)
  return moving
}

/** The rig's numbers now */
export function rigParams(rig: Rig): RigParams {
  return paramsOf(rig.at)
}

// ---------------------------------------------------------------------------
// The drawing

const f = (n: number) => (Math.abs(n) < 1e-4 ? '0' : n.toFixed(2).replace(/\.?0+$/, ''))
const pt = (x: number, y: number) => `${f(x)} ${f(y)}`

/** Where an arm leaves the body (hidden behind it), right arm's frame */
const SHOULDER = { x: 42, y: 29 }

/** The mitten, its wrist at 0,0, pointing along +x, the thumb up (-y), near the wrist */
export const MITTEN_PATH =
  'M0 -3.8C2.2 -4.2 4.3 -4.1 5.9 -3.7C5.1 -6.2 6 -9.6 8.5 -9.6C10.9 -9.6 11.2 -6.6 10.7 -4.1' +
  'C13.3 -5.1 17.6 -5.4 20.3 -3.4C23 -1.4 22.7 3.1 19 4.9C14.6 7 6.6 6.8 2.4 5' +
  'C0.4 4.2 -1.2 2.4 -1.2 0.4C-1.2 -1.6 -0.9 -3.3 0 -3.8Z'

/** The mitten's size against the body's (the pictures' hands are about half its width) */
const HAND_SCALE = 1.2

/** The two motion ticks, near a raised hand (right arm's frame, from the wrist) */
export const TICKS_PATH = 'M3.2 -16.6Q6.6 -18.4 9 -15.6M5.6 -13.6Q7.8 -14.6 9.2 -12.8'

/** The arm: shoulder to wrist, bowed by `bend` */
function armPathOf(a: ArmParams): string {
  const dx = a.x - SHOULDER.x
  const dy = a.y - SHOULDER.y
  const length = Math.hypot(dx, dy) || 1
  // The normal on the arm's up side
  const nx = dy / length
  const ny = -dx / length
  const cx = SHOULDER.x + dx / 2 + nx * a.bend
  const cy = SHOULDER.y + dy / 2 + ny * a.bend
  return `M${pt(SHOULDER.x, SHOULDER.y)}Q${pt(cx, cy)} ${pt(a.x, a.y)}`
}

/** The hand: carried and turned by its arm, one size, never squashed or flipped */
function handTransformOf(a: ArmParams): string {
  return `translate(${pt(a.x, a.y)}) rotate(${f(a.angle)}) scale(${f(HAND_SCALE)})`
}

function ticksTransformOf(a: ArmParams, shown: number): string {
  const s = 0.8 + 0.5 * Math.max(0, Math.min(1, shown))
  return `translate(${pt(a.x, a.y)}) scale(${f(s)})`
}

/** The eyes' middles, half width and half height */
export const EYES = {
  leftX: 15.8,
  rightX: 32.2,
  y: 22.4,
  rx: 4.5,
  ry: 5.1,
} as const
const PUPIL_R = 2.3
const K = 0.5523

interface Curve {
  /** start, then each cubic's three points */
  start: [number, number]
  cubics: [number, number, number, number, number, number][]
}

function lerpCurve(a: Curve, b: Curve, t: number): Curve {
  const l = (x: number, y: number) => x + (y - x) * t
  return {
    start: [l(a.start[0], b.start[0]), l(a.start[1], b.start[1])],
    cubics: a.cubics.map((c, i) => c.map((v, j) => l(v, b.cubics[i][j])) as Curve['cubics'][0]),
  }
}

/** An arch from (-rx, c) through (0, -h) to (rx, c), as two cubics */
function arch(rx: number, c: number, h: number): Curve {
  return {
    start: [-rx, c],
    cubics: [
      [-rx, c - K * (c + h), -K * rx, -h, 0, -h],
      [K * rx, -h, rx, c - K * (c + h), rx, c],
    ],
  }
}

function reversed(c: Curve): Curve {
  const points: [number, number][] = [c.start]
  for (const q of c.cubics) points.push([q[0], q[1]], [q[2], q[3]], [q[4], q[5]])
  points.reverse()
  const cubics: Curve['cubics'] = []
  for (let i = 1; i < points.length; i += 3) {
    cubics.push([...points[i], ...points[i + 1], ...points[i + 2]] as Curve['cubics'][0])
  }
  return { start: points[0], cubics }
}

const OPEN_TOP = arch(EYES.rx, 0, EYES.ry)
const OPEN_BOTTOM = reversed(arch(EYES.rx, 0, -EYES.ry))
/** The closed eye: a small arc, a little flatter than the open eye's top */
const CLOSED = arch(EYES.rx * 0.92, 1, EYES.ry * 0.5)
const CLOSED_BACK = reversed(CLOSED)

function curveD(c: Curve, cx: number, cy: number, move: boolean): string {
  const head = move ? `M${pt(c.start[0] + cx, c.start[1] + cy)}` : ''
  return (
    head +
    c.cubics
      .map(
        (q) =>
          `C${pt(q[0] + cx, q[1] + cy)} ${pt(q[2] + cx, q[3] + cy)} ${pt(q[4] + cx, q[5] + cy)}`
      )
      .join('')
  )
}

/** An eye's outline at `open` (1 open, 0 two arcs over each other: one arc) */
function eyePathOf(cx: number, open: number): string {
  const o = Math.max(0, Math.min(1, open))
  const top = lerpCurve(CLOSED, OPEN_TOP, o)
  const bottom = lerpCurve(CLOSED_BACK, OPEN_BOTTOM, o)
  return `${curveD(top, cx, EYES.y, true)}${curveD(bottom, cx, EYES.y, false)}Z`
}

/** A brow above the eye at `cx`; `inward` is +1 when the body's middle is to the right */
function browPathOf(cx: number, inward: 1 | -1, lift: number, tilt: number): string {
  const y = 13.2 + lift
  const inner = { x: cx + inward * 3.7, y: y - tilt * 0.9 }
  const outer = { x: cx - inward * 3.7, y: y + tilt * 0.9 }
  const control = { x: cx + inward * 0.4, y: y - 3.2 }
  return `M${pt(outer.x, outer.y)}Q${pt(control.x, control.y)} ${pt(inner.x, inner.y)}`
}

/** The mouth: an ellipse of half width `w`, half height `h` (0: a flat line) */
function mouthPathOf(w: number, h: number): string {
  const cx = 24
  const cy = 33.2
  const hw = Math.max(0, w)
  const hh = Math.max(0, h)
  return (
    `M${pt(cx - hw, cy)}` +
    `C${pt(cx - hw, cy - K * hh)} ${pt(cx - K * hw, cy - hh)} ${pt(cx, cy - hh)}` +
    `C${pt(cx + K * hw, cy - hh)} ${pt(cx + hw, cy - K * hh)} ${pt(cx + hw, cy)}` +
    `C${pt(cx + hw, cy + K * hh)} ${pt(cx + K * hw, cy + hh)} ${pt(cx, cy + hh)}` +
    `C${pt(cx - K * hw, cy + hh)} ${pt(cx - hw, cy + K * hh)} ${pt(cx - hw, cy)}Z`
  )
}

/** Every moving part's attributes, by the part's name */
export interface RigDrawing {
  rightArm: string
  leftArm: string
  rightHand: string
  leftHand: string
  rightTicks: string
  leftTicks: string
  ticksOpacity: string
  browsOpacity: string
  leftEye: string
  rightEye: string
  leftPupil: { cx: string; cy: string }
  rightPupil: { cx: string; cy: string }
  leftBrow: string
  rightBrow: string
  mouth: string
}

export function drawingOf(p: RigParams): RigDrawing {
  const shown = Math.max(0, Math.min(1, p.ticks))
  return {
    rightArm: armPathOf(p.right),
    leftArm: armPathOf(p.left),
    rightHand: handTransformOf(p.right),
    leftHand: handTransformOf(p.left),
    rightTicks: ticksTransformOf(p.right, shown),
    leftTicks: ticksTransformOf(p.left, shown),
    ticksOpacity: f(shown),
    browsOpacity: f(Math.max(0, Math.min(1, p.brows))),
    leftEye: eyePathOf(EYES.leftX, p.eyes),
    rightEye: eyePathOf(EYES.rightX, p.eyes),
    leftPupil: { cx: f(EYES.leftX + p.pupilX), cy: f(EYES.y + p.pupilY) },
    rightPupil: { cx: f(EYES.rightX + p.pupilX), cy: f(EYES.y + p.pupilY) },
    leftBrow: browPathOf(EYES.leftX, 1, p.browLift, p.browTilt),
    rightBrow: browPathOf(EYES.rightX, -1, p.browLift, p.browTilt),
    mouth: mouthPathOf(p.mouthW, p.mouthH),
  }
}

export { PUPIL_R }
