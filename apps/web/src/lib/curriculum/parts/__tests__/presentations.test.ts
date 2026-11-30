/**
 * The registered presentations (practice-kinds plan §1.1, §3.1, K1b).
 */

import { describe, expect, it } from 'vitest'
import type { SessionPart } from '@/db/schema/session-plans'
import { arithmeticPresentations } from '../arithmetic/presentations'
import {
  findPresentation,
  isSelfPacedTry,
  masteryModeOf,
  registeredPresentations,
} from '../presentations'

const part = (type: SessionPart['type'], useAbacus: boolean) =>
  ({ partNumber: 1, type, useAbacus }) as SessionPart

describe('arithmetic presentations', () => {
  it('registers abacus, visualization, linear, each its own mastery mode, and Flash, Listening, Friends and Counting by, none (K8, K10, K9, CB9)', () => {
    expect(registeredPresentations().map((p) => [p.id, p.masteryMode])).toEqual([
      ['abacus', 'abacus'],
      ['visualization', 'visualization'],
      ['linear', 'linear'],
      ['flash_anzan', null],
      ['listening', null],
      ['static', 'read_abacus'],
      ['quickfire', null],
      ['chain', null],
      ['abacus', null],
    ])
  })

  it('needsPhysicalAbacus follows §1.1: abacus yes, visualization no, linear = part.useAbacus', () => {
    const needs = (id: string, p: SessionPart) =>
      arithmeticPresentations.get(id)?.needsPhysicalAbacus(p)
    expect(needs('abacus', part('abacus', true))).toBe(true)
    expect(needs('visualization', part('visualization', false))).toBe(false)
    expect(needs('linear', part('linear', true))).toBe(true)
    expect(needs('linear', part('linear', false))).toBe(false)
  })

  it("an id no registry knows is its own mode; a registered one, the presentation's", () => {
    expect(findPresentation('read_abacus.flash')).toBeUndefined()
    expect(masteryModeOf('read_abacus.flash')).toBe('read_abacus.flash')
    expect(masteryModeOf('linear')).toBe('linear')
  })
})

describe('a try of its own kind (multiply-divide T17)', () => {
  it("a Divide try is self-paced through its own presentation's autoPause, though arithmetic also has an `abacus`", () => {
    expect(isSelfPacedTry({ payload: { kind: 'divide', presentation: 'abacus' } })).toBe(true)
    // Arithmetic's abacus, by its kind or by an id alone, is as it was
    expect(isSelfPacedTry({ payload: { kind: 'arithmetic', presentation: 'abacus' } })).toBe(false)
    expect(isSelfPacedTry({ payload: { presentation: 'abacus' } })).toBe(false)
    // A kind no registry knows reads the id across every kind
    expect(isSelfPacedTry({ payload: { kind: 'newer', presentation: 'quickfire' } })).toBe(true)
  })
})
