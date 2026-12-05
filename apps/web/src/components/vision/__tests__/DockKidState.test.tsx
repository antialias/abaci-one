/**
 * The docked camera's states as the kid sees them: one picture each, with a caption only for
 * grown-ups.
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  DockKidPicture,
  type DockKidState,
  deskDockState,
  phoneDockState,
  type ReaderState,
  readerState,
} from '../DockKidState'

const phone = {
  phoneConnected: true,
  hasPicture: true,
  reader: 'loaded' as ReaderState,
  hasAbacusFrame: true,
  counted: true,
}

describe('phoneDockState', () => {
  it.each<[Partial<typeof phone>, DockKidState]>([
    [{}, 'reading'],
    [{ counted: false }, 'looking'],
    [{ hasAbacusFrame: false, counted: false }, 'looking'],
    [{ reader: 'none' }, 'no-model'],
    [{ reader: 'loading' }, 'loading'],
    [{ hasPicture: false, hasAbacusFrame: false }, 'waiting'],
    [{ phoneConnected: false }, 'asleep'],
  ])('%o is %s', (change, state) => {
    expect(phoneDockState({ ...phone, ...change })).toBe(state)
  })
})

describe('deskDockState', () => {
  it('waits for a tap, then loads or has no model, looks, reads', () => {
    expect(deskDockState({ needsTap: true, reader: 'loaded', calibrated: true })).toBe('tap')
    expect(deskDockState({ needsTap: false, reader: 'loading', calibrated: true })).toBe('loading')
    expect(deskDockState({ needsTap: false, reader: 'none', calibrated: true })).toBe('no-model')
    expect(deskDockState({ needsTap: false, reader: 'loaded', calibrated: false })).toBe('looking')
    expect(deskDockState({ needsTap: false, reader: 'loaded', calibrated: true })).toBe('reading')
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
  ])('%s is a picture with a label, and its words are small', (state) => {
    const { container } = render(<DockKidPicture state={state} />)
    const picture = container.querySelector('[data-kid-state]')!
    expect(picture.getAttribute('data-kid-state')).toBe(state)
    expect(picture.getAttribute('role')).toBe('img')
    expect(picture.getAttribute('aria-label')).toBeTruthy()
    // The first thing shown is an emoji picture, not a word
    const icon = picture.firstElementChild!.textContent!
    expect(icon).toMatch(/\p{Extended_Pictographic}/u)
    expect(icon).not.toMatch(/[A-Za-z]/)
  })
})
