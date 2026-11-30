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
  masteryModeOf,
  presentationLabelOf,
  registeredPresentations,
} from '../presentations'
import { partKinds } from '../registry'

const part = (type: SessionPart['type'], useAbacus: boolean) =>
  ({ partNumber: 1, type, useAbacus }) as SessionPart

describe('arithmetic presentations', () => {
  it('registers every presentation with its mastery mode, in registry order', () => {
    expect(registeredPresentations().map((p) => [p.id, p.masteryMode])).toEqual([
      // One id a line: each kind adds its own
      ['abacus', 'abacus'],
      ['visualization', 'visualization'],
      ['linear', 'linear'],
      ['flash_anzan', null],
      ['listening', null],
      ['static', 'read_abacus'],
      ['quickfire', null],
      ['chain', null],
      ['tables', null],
      ['multiply', null],
      ['divide', null],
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

  it("Multiply's own id: self-paced, its own label, no mastery mode (T17)", () => {
    expect(isSelfPacedTry({ payload: { kind: 'multiply', presentation: 'multiply' } })).toBe(true)
    expect(isSelfPacedTry({ payload: { kind: 'arithmetic', presentation: 'abacus' } })).toBe(false)
    expect(presentationLabelOf('multiply')).toMatchObject({ label: 'Multiply', registered: true })
    expect(masteryModeOf('multiply')).toBeNull()
  })
})

describe('presentation ids are unique across kinds (multiply-divide D1, amended 2026-11-30)', () => {
  it('no presentation id is registered by two kinds: readers look a presentation up by id alone', () => {
    const owner = new Map<string, string>()
    const clashes: string[] = []
    for (const kind of partKinds.values()) {
      for (const id of kind.presentations.keys()) {
        const first = owner.get(id)
        if (first !== undefined)
          clashes.push(`"${id}" is registered by both ${first} and ${kind.id}`)
        else owner.set(id, kind.id)
      }
    }
    expect(clashes, clashes.join('; ')).toEqual([])
    const ids = registeredPresentations().map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('Times tables (multiply-divide T17)', () => {
  it('its tries pace themselves (autoPause false, no host rule): out of every pace reader', () => {
    expect(
      isSelfPacedTry({ payload: { kind: 'times_tables', presentation: 'tables', level: 6 } })
    ).toBe(true)
    const own = registeredPresentations().filter((p) => p.label === 'Times tables')
    expect(own.map((p) => [p.id, p.autoPause, p.masteryMode])).toEqual([['tables', false, null]])
  })

  it('the ordinary id lookup names it: the label, and a sat-out part', () => {
    expect(presentationLabelOf('tables').label).toBe('Times tables')
    expect(
      describeSkippedPart({
        type: 'tables' as SkippedPart['type'],
        key: 'times_tables:tables',
        reason: 'off',
      })
    ).toBe('Times tables skipped — turned off')
  })
})
