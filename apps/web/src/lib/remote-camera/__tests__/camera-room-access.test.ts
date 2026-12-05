/**
 * @vitest-environment node
 *
 * Who may use a remote-camera pairing: the pure decisions the socket handlers act on.
 */
import { describe, expect, it } from 'vitest'
import {
  isPhoneOf,
  isViewerOf,
  mayJoinAsPhone,
  phoneTokenMatches,
  REMOTE_CAMERA_REFUSAL,
  subscribeDecision,
  subscribeNeedsAdminCheck,
} from '../camera-room-access'
import { phoneTokenFromHash, phoneUrlFor } from '../phone-token'

describe('camera-room-access', () => {
  describe('subscribe', () => {
    const made = { createdBy: 'parent-a' }
    const old = {}

    it('admits the maker', () => {
      expect(subscribeDecision(made, 'parent-a', false)).toBe('admit')
    })
    it('admits an admin who is not the maker', () => {
      expect(subscribeDecision(made, 'admin', true)).toBe('admit')
    })
    it('refuses anyone else, and an anonymous socket', () => {
      expect(subscribeDecision(made, 'stranger', false)).toBe('refuse')
      expect(subscribeDecision(made, null, false)).toBe('refuse')
      expect(subscribeDecision(made, null, true)).toBe('refuse')
    })
    it('refuses a pairing that is gone', () => {
      expect(subscribeDecision(null, 'parent-a', true)).toBe('refuse')
    })
    it('a pairing from before its maker was kept: the first signed-in or guest subscriber adopts it', () => {
      expect(subscribeDecision(old, 'guest-user', false)).toBe('adopt')
      expect(subscribeDecision(old, null, false)).toBe('refuse')
    })
    it('asks whether the viewer is an admin only when the viewer is not the maker', () => {
      expect(subscribeNeedsAdminCheck(made, 'parent-a')).toBe(false)
      expect(subscribeNeedsAdminCheck(made, 'someone')).toBe(true)
      expect(subscribeNeedsAdminCheck(made, null)).toBe(false)
      expect(subscribeNeedsAdminCheck(old, 'someone')).toBe(false)
      expect(subscribeNeedsAdminCheck(null, 'someone')).toBe(false)
    })
  })

  describe('join (the phone)', () => {
    const closed = { phoneToken: 'the-token' }

    it('admits the phone with the pairing token', () => {
      expect(mayJoinAsPhone(closed, 'the-token')).toBe(true)
    })
    it('refuses a missing, wrong or odd token', () => {
      for (const token of [undefined, null, '', 'the-toke', 'the-token!', 42, { t: 1 }]) {
        expect(mayJoinAsPhone(closed, token)).toBe(false)
      }
    })
    it('a pairing from before tokens admits a phone with none (or any)', () => {
      expect(mayJoinAsPhone({}, undefined)).toBe(true)
      expect(mayJoinAsPhone({}, 'whatever')).toBe(true)
    })
    it('refuses a pairing that is gone', () => {
      expect(mayJoinAsPhone(null, 'the-token')).toBe(false)
    })
    it('compares tokens of any length without throwing', () => {
      expect(phoneTokenMatches('short', 'a much longer token than that')).toBe(false)
      expect(phoneTokenMatches('same', 'same')).toBe(true)
    })
  })

  describe('relays', () => {
    it('frame and torch-state: only the socket that joined as this pairing’s phone', () => {
      expect(isPhoneOf({ remoteCameraSessionId: 'p1' }, 'p1')).toBe(true)
      expect(isPhoneOf({ remoteCameraSessionId: 'p1' }, 'p2')).toBe(false)
      expect(isPhoneOf({}, 'p1')).toBe(false)
      expect(isPhoneOf({ remoteCameraSessionId: 'p1' }, undefined)).toBe(false)
    })
    it('set-mode and set-torch: only a socket admitted by subscribe', () => {
      expect(isViewerOf({ remoteCameraViews: new Set(['p1']) }, 'p1')).toBe(true)
      expect(isViewerOf({ remoteCameraViews: new Set(['p1']) }, 'p2')).toBe(false)
      expect(isViewerOf({ remoteCameraSessionId: 'p1' }, 'p1')).toBe(false)
      expect(isViewerOf({}, 'p1')).toBe(false)
    })
  })

  it('a refusal reads as the words an old kid’s screen matches, with its code', () => {
    expect(REMOTE_CAMERA_REFUSAL).toEqual({
      error: 'Invalid or expired session',
      code: 'refused',
    })
  })

  describe('the token in the URL fragment', () => {
    it('reads it from the hash, with or without the #', () => {
      expect(phoneTokenFromHash('#abc_-1')).toBe('abc_-1')
      expect(phoneTokenFromHash('abc')).toBe('abc')
      expect(phoneTokenFromHash('')).toBeNull()
      expect(phoneTokenFromHash('#')).toBeNull()
      expect(phoneTokenFromHash(undefined)).toBeNull()
      expect(phoneTokenFromHash('#%E0%A4%A')).toBeNull()
    })
    it('round-trips through the phone URL', () => {
      const url = new URL(phoneUrlFor('https://abaci.example', 'pair-1', 'tok/+=x'))
      expect(url.pathname).toBe('/remote-camera/pair-1')
      expect(url.search).toBe('')
      expect(phoneTokenFromHash(url.hash)).toBe('tok/+=x')
      expect(phoneUrlFor('https://abaci.example', 'pair-1', null)).toBe(
        'https://abaci.example/remote-camera/pair-1'
      )
    })
  })
})
