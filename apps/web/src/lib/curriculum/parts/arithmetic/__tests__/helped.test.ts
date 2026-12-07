/**
 * A try's `hadHelp` and its `helpedTerms` from one record (practice-kinds
 * A54): `hadHelp` is the machine's word OR any number help was used on, so it
 * is never false beside a non-empty list, and nothing true before turns false.
 */
import { describe, expect, it } from 'vitest'
import { hadHelpOf, helpedOnSendOf } from '../helped'

describe('helpedOnSendOf (A52)', () => {
  it('the numbers whose help reached its target, and the one help is on as the try goes', () => {
    expect(helpedOnSendOf(undefined)).toEqual([])
    expect(helpedOnSendOf([2])).toEqual([2])
    expect(helpedOnSendOf([2], 1)).toEqual([1, 2])
    expect(helpedOnSendOf([1], 1)).toEqual([1])
  })
})

describe('hadHelpOf (A54)', () => {
  it('the machine idle but a number helped (3 + 5 + 2 moved on by a key): true', () => {
    expect(hadHelpOf(false, [2])).toBe(true)
  })

  it('the machine says help (carried over on the same item), no number in this try: true', () => {
    expect(hadHelpOf(true, [])).toBe(true)
  })

  it('neither: false', () => {
    expect(hadHelpOf(false, [])).toBe(false)
  })

  it('never false beside a non-empty list', () => {
    for (const machine of [false, true]) {
      for (const list of [[0], [1], [1, 2], [0, 19]]) {
        expect(hadHelpOf(machine, list)).toBe(true)
      }
    }
  })
})
