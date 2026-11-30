/**
 * The registered presentations (practice-kinds plan §1.1, §3.1, K1b).
 */

import { describe, expect, it } from 'vitest'
import type { SessionPart, SkippedPart } from '@/db/schema/session-plans'
import { describeSkippedPart } from '../../skipped-parts'
import { arithmeticPresentations } from '../arithmetic/presentations'
import {
  findPresentation,
  isSelfPacedTry,
  kindPresentationLabelOf,
  masteryModeOf,
  presentationLabelOf,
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

describe('a presentation named through its kind (two kinds share `quickfire`)', () => {
  it('each kind names its own; an unknown kind or id falls back to the id lookup', () => {
    expect(kindPresentationLabelOf('times_tables', 'quickfire').label).toBe('Times tables')
    expect(kindPresentationLabelOf('friends', 'quickfire').label).toBe('Friends of 5 and 10')
    expect(kindPresentationLabelOf(undefined, 'abacus')).toEqual(presentationLabelOf('abacus'))
    expect(kindPresentationLabelOf('arithmetic', 'abacus', 'pause')).toEqual(
      presentationLabelOf('abacus', 'pause')
    )
    expect(kindPresentationLabelOf('nope', 'abacus')).toEqual(presentationLabelOf('abacus'))
  })

  it('a sat-out part is named by its key', () => {
    expect(
      describeSkippedPart({
        type: 'quickfire' as SkippedPart['type'],
        key: 'times_tables:quickfire',
        reason: 'off',
      })
    ).toBe('Times tables skipped — turned off')
    expect(describeSkippedPart({ type: 'abacus', reason: 'too-short' })).toBe(
      `${presentationLabelOf('abacus').label} skipped — too short`
    )
  })
})
