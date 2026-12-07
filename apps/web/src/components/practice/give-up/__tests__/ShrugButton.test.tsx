/**
 * The give-up character (A48): a real button in each pose; its parts move
 * from where they are (no jump, a retarget bends the motion) and settle on
 * the pose; under reduced motion a pose is there at once; the pupils never
 * look at the viewer; and the pose moments (a bigger shrug once per item
 * on a stall, up then a look once given up).
 */
import { act, fireEvent, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ShrugButton } from '../ShrugButton'
import { aimRig, drawingOf, POSE_PARAMS, rigAt, rigParams, SHRUG_POSES, stepRig } from '../shrugRig'
import { BIGGER_MS, UP_MS, useShrugMoments } from '../useShrugMoments'

const button = () => document.querySelector<HTMLButtonElement>('[data-action="give-up"]')!
const mouthD = () => button().querySelector('[data-part="mouth"]')?.getAttribute('d')

let frames: FrameRequestCallback[] = []
let now = 0
function runFrames(n: number, dt = 1000 / 60) {
  for (let i = 0; i < n; i++) {
    const due = frames
    frames = []
    now += dt
    for (const f of due) f(now)
  }
}
function reducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduce && query.includes('reduce'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  )
}

beforeEach(() => {
  frames = []
  now = 0
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
    frames.push(f)
    return frames.length
  })
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = []
  })
  reducedMotion(false)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('ShrugButton', () => {
  it.each(SHRUG_POSES)('is a real button in the %s pose', (pose) => {
    const onClick = vi.fn()
    render(<ShrugButton pose={pose} onClick={onClick} isDark={false} />)
    const b = button()
    expect(b.tagName).toBe('BUTTON')
    expect(b.type).toBe('button')
    expect(b.getAttribute('data-pose')).toBe(pose)
    expect(b.getAttribute('aria-label')).toBe('I give up')
    expect(b.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    // No foreignObject (WebKit clips it), no CSS transform on the drawing
    expect(b.querySelector('foreignObject')).toBeNull()
    fireEvent.click(b)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('disabled: shown, takes no tap', () => {
    const onClick = vi.fn()
    render(<ShrugButton pose="look" onClick={onClick} isDark={false} disabled />)
    fireEvent.click(button())
    expect(onClick).not.toHaveBeenCalled()
  })

  it('moves to a new pose over frames, from where it is, and settles on it', () => {
    const { rerender } = render(<ShrugButton pose="shrug" onClick={() => {}} isDark={false} />)
    const shrugMouth = drawingOf(POSE_PARAMS.shrug).mouth
    const upMouth = drawingOf(POSE_PARAMS.up).mouth
    expect(mouthD()).toBe(shrugMouth)
    rerender(<ShrugButton pose="up" onClick={() => {}} isDark={false} />)
    expect(button().getAttribute('data-pose')).toBe('up')
    // Not there at once: the parts move
    expect(mouthD()).toBe(shrugMouth)
    runFrames(3)
    expect(mouthD()).not.toBe(shrugMouth)
    expect(mouthD()).not.toBe(upMouth)
    runFrames(120)
    expect(mouthD()).toBe(upMouth)
    // At rest no frame is asked for
    expect(frames).toHaveLength(0)
  })

  it('reduced motion: a new pose is there at once, with no frames', () => {
    reducedMotion(true)
    const { rerender } = render(<ShrugButton pose="shrug" onClick={() => {}} isDark />)
    rerender(<ShrugButton pose="look" onClick={() => {}} isDark />)
    expect(mouthD()).toBe(drawingOf(POSE_PARAMS.look).mouth)
    expect(frames).toHaveLength(0)
  })
})

describe('the rig', () => {
  it('a pose change mid-move keeps every part where it is and at its speed', () => {
    const rig = rigAt('shrug')
    aimRig(rig, 'up')
    for (let i = 0; i < 6; i++) stepRig(rig, 1 / 60)
    const at = [...rig.at]
    const speed = [...rig.speed]
    aimRig(rig, 'look')
    expect(rig.at).toEqual(at)
    expect(rig.speed).toEqual(speed)
    // A millisecond moves each part a tiny way, at the speed it had: no jump
    stepRig(rig, 1 / 1000)
    for (let i = 0; i < at.length; i++) expect(Math.abs(rig.at[i] - at[i])).toBeLessThan(0.5)
  })

  it('settles exactly on the pose', () => {
    const rig = rigAt('bigger')
    aimRig(rig, 'look')
    let moving = true
    for (let i = 0; i < 600 && moving; i++) moving = stepRig(rig, 1 / 60)
    expect(moving).toBe(false)
    expect(rigParams(rig)).toEqual(POSE_PARAMS.look)
  })

  it('a hand never flattens or flips: in every move, both ways, and on a retarget mid-move', () => {
    // A hand is a solid thing: it keeps its shape and handedness and only
    // travels and turns with its arm. Its transform's scale is the same
    // positive number on both axes in every frame of every move
    const scales = new Set<string>()
    const check = (rig: ReturnType<typeof rigAt>) => {
      const d = drawingOf(rigParams(rig))
      for (const hand of [d.rightHand, d.leftHand]) {
        const m = /scale\(([^ )]+)(?: ([^)]+))?\)/.exec(hand)
        expect(m, hand).not.toBeNull()
        const sx = Number(m![1])
        const sy = m![2] === undefined ? sx : Number(m![2])
        expect(sy, hand).toBe(sx)
        expect(sx, hand).toBeGreaterThan(0)
        scales.add(m![0])
      }
    }
    for (const from of SHRUG_POSES) {
      for (const to of SHRUG_POSES) {
        if (from === to) continue
        const rig = rigAt(from)
        check(rig)
        aimRig(rig, to)
        let moving = true
        for (let i = 0; i < 600 && moving; i++) {
          moving = stepRig(rig, 1 / 120)
          check(rig)
        }
        // And a change of mind partway, to each other pose
        for (const then of SHRUG_POSES) {
          const again = rigAt(from)
          aimRig(again, to)
          for (let i = 0; i < 12; i++) stepRig(again, 1 / 120)
          aimRig(again, then)
          for (let i = 0; i < 600 && stepRig(again, 1 / 120); i++) check(again)
          check(again)
        }
      }
    }
    // One size of hand, everywhere
    expect(scales.size).toBe(1)
  })

  it('the pupils never look at the viewer: always toward the answer (left)', () => {
    for (const pose of SHRUG_POSES) expect(POSE_PARAMS[pose].pupilX).toBeLessThanOrEqual(-1.2)
    // Fully toward it in the look
    expect(POSE_PARAMS.look.pupilX).toBe(Math.min(...SHRUG_POSES.map((p) => POSE_PARAMS[p].pupilX)))
  })

  it('up closes the eyes; the others keep them open', () => {
    expect(POSE_PARAMS.up.eyes).toBe(0)
    for (const pose of ['shrug', 'bigger', 'look'] as const) expect(POSE_PARAMS[pose].eyes).toBe(1)
  })
})

describe('the pose moments', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('a stall: bigger for a moment, then back; once per item', () => {
    const { result, rerender } = renderHook((p) => useShrugMoments(p), {
      initialProps: { itemKey: 'a', stalled: false, gaveUp: false },
    })
    expect(result.current).toBe('shrug')
    rerender({ itemKey: 'a', stalled: true, gaveUp: false })
    expect(result.current).toBe('bigger')
    // The cue's end (a key pressed) does not cut it short
    rerender({ itemKey: 'a', stalled: false, gaveUp: false })
    expect(result.current).toBe('bigger')
    act(() => {
      vi.advanceTimersByTime(BIGGER_MS)
    })
    expect(result.current).toBe('shrug')
    rerender({ itemKey: 'a', stalled: true, gaveUp: false })
    expect(result.current).toBe('shrug')
    // A new item may shrug bigger again
    rerender({ itemKey: 'b', stalled: false, gaveUp: false })
    rerender({ itemKey: 'b', stalled: true, gaveUp: false })
    expect(result.current).toBe('bigger')
  })

  it('given up: up at once, then the look; a new item starts at the shrug', () => {
    const { result, rerender } = renderHook((p) => useShrugMoments(p), {
      initialProps: { itemKey: 'a', stalled: false, gaveUp: false },
    })
    rerender({ itemKey: 'a', stalled: false, gaveUp: true })
    expect(result.current).toBe('up')
    act(() => {
      vi.advanceTimersByTime(UP_MS - 1)
    })
    expect(result.current).toBe('up')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toBe('look')
    rerender({ itemKey: 'b', stalled: false, gaveUp: false })
    expect(result.current).toBe('shrug')
  })
})
