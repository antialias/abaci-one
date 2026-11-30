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
  it('registers abacus, visualization, linear, each its own mastery mode, and Flash, Listening, Friends, Counting by and Times tables, none (K8, K10, K9, CB9, multiply-divide T14)', () => {
    expect(registeredPresentations().map((p) => [p.id, p.masteryMode])).toEqual([
      ['abacus', 'abacus'],
      ['visualization', 'visualization'],
      ['linear', 'linear'],
      ['flash_anzan', null],
      ['listening', null],
      ['static', 'read_abacus'],
      ['quickfire', null],
      ['chain', null],
      ['quickfire', null],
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

describe('Times tables (multiply-divide T17)', () => {
  it('its tries pace themselves (autoPause false, no host rule): out of every pace reader', () => {
    expect(
      isSelfPacedTry({ payload: { kind: 'times_tables', presentation: 'quickfire', level: 6 } })
    ).toBe(true)
    const own = registeredPresentations().filter((p) => p.label === 'Times tables')
    expect(own.map((p) => [p.id, p.autoPause, p.masteryMode])).toEqual([['quickfire', false, null]])
  })
})
