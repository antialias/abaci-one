/**
 * The level the panel shows (A30, K7): a level nudged in this visit is named
 * by the kind's labels when it lists them, else only the kid's own level has
 * a label.
 */
import { describe, expect, it } from 'vitest'
import { shownLevel } from '../PartPanel'
import type { PartView } from '../plan-view'

const labels = [
  '1 column',
  '2 columns',
  '3 columns',
  '4 columns',
  '4 columns, 2 s',
  '4 columns, 1 s',
]

function view(settings: unknown, withLabels: boolean): PartView {
  return {
    key: 'read_abacus:static',
    part: { kind: 'read_abacus', presentation: 'static', share: 1, gameAfter: true, settings },
    offer: {
      level: { level: 2, of: 6, label: '2 columns', ...(withLabels ? { labels } : {}) },
    } as PartView['offer'],
    name: 'Read the abacus',
    emoji: '👀',
    minutes: 2,
    sitsOut: null,
  } as PartView
}

const before = { parts: [] }
const nudged = { level: { level: 4, at: '2026-11-28T10:00:00.000Z' } }

describe('shownLevel', () => {
  it("the kid's own level, with its label", () => {
    expect(shownLevel(view(undefined, true), before)).toEqual({
      level: 2,
      of: 6,
      label: '2 columns',
    })
  })

  it('a level nudged in this visit takes its label from the kind', () => {
    expect(shownLevel(view(nudged, true), before)).toEqual({ level: 4, of: 6, label: '4 columns' })
  })

  it('a kind without labels shows a nudged level unnamed', () => {
    expect(shownLevel(view(nudged, false), before)).toEqual({ level: 4, of: 6, label: null })
  })

  it("carries the kind's cap and its line, and nothing when the kind gives none (multiply-divide §3.4)", () => {
    const capped = (settings: unknown) => {
      const v = view(settings, true)
      return {
        ...v,
        offer: {
          level: { ...v.offer!.level!, max: 4, note: 'Levels past 4 need a wider abacus.' },
        },
      } as PartView
    }
    expect(shownLevel(capped(undefined), before)).toEqual({
      level: 2,
      of: 6,
      label: '2 columns',
      max: 4,
      note: 'Levels past 4 need a wider abacus.',
    })
    // A level chosen in this visit shows no note: the note is about the server's level
    expect(shownLevel(capped(nudged), before)).toEqual({
      level: 4,
      of: 6,
      label: '4 columns',
      max: 4,
    })
    // A level chosen above the cap is one the server will not build: its own level stands
    const above = { level: { level: 5, at: '2026-11-28T10:00:00.000Z' } }
    expect(shownLevel(capped(above), before)).toEqual({
      level: 2,
      of: 6,
      label: '2 columns',
      max: 4,
      note: 'Levels past 4 need a wider abacus.',
    })
    expect(Object.keys(shownLevel(view(undefined, true), before)!)).toEqual([
      'level',
      'of',
      'label',
    ])
  })

  it("a refetch of /offers mid-visit: the note returns only once the server's level is the one chosen", () => {
    // The start screen keeps the plan it first read as `initialPlan` and takes
    // each refetch's kinds: the nudge stays this visit's either way
    const refetched = (level: number) =>
      ({
        ...view(nudged, true),
        offer: {
          level: { level, of: 6, label: labels[level - 1], labels, note: `At ${level}.` },
        } as unknown as PartView['offer'],
      }) as PartView
    // The refetch landed before the nudge was saved: the server still says 2
    expect(shownLevel(refetched(2), before)).toEqual({ level: 4, of: 6, label: '4 columns' })
    // After the save the server reads the nudge: its note is about level 4
    expect(shownLevel(refetched(4), before)).toEqual({
      level: 4,
      of: 6,
      label: '4 columns',
      note: 'At 4.',
    })
  })
})
