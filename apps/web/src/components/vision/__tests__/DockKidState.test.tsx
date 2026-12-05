/**
 * The docked camera's states as the kid sees them: one picture each, with a caption only for
 * grown-ups.
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  DockKidPicture,
  type DockKidState,
  dockKidState,
  type ReaderState,
  readerState,
} from '../DockKidState'

const on = {
  needsTap: false,
  cameraFailed: false,
  connected: true,
  hasPicture: true,
  reader: 'loaded' as ReaderState,
  hasAbacusFrame: true,
  counted: true,
}

describe('dockKidState (the phone and the desk camera alike)', () => {
  it.each<[Partial<typeof on>, DockKidState]>([
    [{}, 'reading'],
    [{ counted: false }, 'looking'],
    [{ hasAbacusFrame: false, counted: false }, 'looking'],
    [{ reader: 'none' }, 'no-model'],
    [{ reader: 'loading' }, 'loading'],
    [{ hasPicture: false, hasAbacusFrame: false }, 'waiting'],
    [{ connected: false }, 'asleep'],
    [{ connected: false, hasPicture: false }, 'asleep'],
    [{ cameraFailed: true, connected: false, hasPicture: false }, 'no-camera'],
    [{ needsTap: true, connected: false, hasPicture: false }, 'tap'],
    [{ needsTap: true, cameraFailed: true }, 'tap'],
  ])('%o is %s', (change, state) => {
    expect(dockKidState({ ...on, ...change })).toBe(state)
  })
})

describe('readerState', () => {
  it('is "none" only when the reader is known to be none or unavailable', () => {
    expect(readerState({ isModelLoaded: true, isModelUnavailable: false })).toBe('loaded')
    expect(readerState({ isModelLoaded: false, isModelUnavailable: false })).toBe('loading')
    expect(readerState({ isModelLoaded: false })).toBe('loading')
    expect(readerState({ isModelLoaded: false, isModelUnavailable: true })).toBe('none')
  })
})

describe('DockKidPicture', () => {
  it.each<DockKidState>([
    'waiting',
    'asleep',
    'loading',
    'no-model',
    'looking',
    'reading',
    'tap',
    'no-camera',
  ])('%s is a picture with a label, and its words are small', (state) => {
    for (const camera of ['phone', 'desk'] as const) {
      const { container, unmount } = render(<DockKidPicture state={state} camera={camera} />)
      const picture = container.querySelector('[data-kid-state]')!
      expect(picture.getAttribute('data-kid-state')).toBe(state)
      expect(picture.getAttribute('role')).toBe('img')
      expect(picture.getAttribute('aria-label')).toBeTruthy()
      // The first thing shown is an emoji picture, not a word
      const icon = picture.firstElementChild!.textContent!
      expect(icon).toMatch(/\p{Extended_Pictographic}/u)
      expect(icon).not.toMatch(/[A-Za-z]/)
      unmount()
    }
  })

  it('shows a camera, not a phone, for the desk camera asleep', () => {
    const { container } = render(<DockKidPicture state="asleep" camera="desk" />)
    const icon = container.querySelector('[data-kid-state]')!.firstElementChild!.textContent!
    expect(icon).toContain('📷')
    expect(icon).not.toContain('📱')
  })
})
