/**
 * The docked camera's states as the kid sees them: one picture each, with a caption only for
 * grown-ups.
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DockKidPicture, type DockKidState, deskDockState, phoneDockState } from '../DockKidState'

const phone = {
  phoneConnected: true,
  hasPicture: true,
  modelLoaded: true,
  hasAbacusFrame: true,
  counted: true,
}

describe('phoneDockState', () => {
  it.each<[Partial<typeof phone>, DockKidState]>([
    [{}, 'reading'],
    [{ counted: false }, 'looking'],
    [{ hasAbacusFrame: false, counted: false }, 'looking'],
    [{ modelLoaded: false }, 'no-model'],
    [{ hasPicture: false, hasAbacusFrame: false }, 'waiting'],
    [{ phoneConnected: false }, 'asleep'],
  ])('%o is %s', (change, state) => {
    expect(phoneDockState({ ...phone, ...change })).toBe(state)
  })
})

describe('deskDockState', () => {
  it('waits for a tap, then has no model, looks, reads', () => {
    expect(deskDockState({ needsTap: true, modelLoaded: true, calibrated: true })).toBe('tap')
    expect(deskDockState({ needsTap: false, modelLoaded: false, calibrated: true })).toBe(
      'no-model'
    )
    expect(deskDockState({ needsTap: false, modelLoaded: true, calibrated: false })).toBe(
      'looking'
    )
    expect(deskDockState({ needsTap: false, modelLoaded: true, calibrated: true })).toBe('reading')
  })
})

describe('DockKidPicture', () => {
  it.each<DockKidState>(['waiting', 'asleep', 'no-model', 'looking', 'reading', 'tap'])(
    '%s is a picture with a label, and its words are small',
    (state) => {
      const { container } = render(<DockKidPicture state={state} />)
      const picture = container.querySelector('[data-kid-state]')!
      expect(picture.getAttribute('data-kid-state')).toBe(state)
      expect(picture.getAttribute('role')).toBe('img')
      expect(picture.getAttribute('aria-label')).toBeTruthy()
      // The first thing shown is an emoji picture, not a word
      const icon = picture.firstElementChild!.textContent!
      expect(icon).toMatch(/\p{Extended_Pictographic}/u)
      expect(icon).not.toMatch(/[A-Za-z]/)
    }
  )
})
