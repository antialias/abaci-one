/**
 * The report's reading of a "Make it the focus" session (A57), on made-up
 * sessions: no real data.
 */

import { describe, expect, it } from 'vitest'
import type { FocusRequestTracePart } from '../../plan/trace'
import { readLean } from '../lean'
import { type AnswerSpec, START, session } from './made-up-kids'

const MOVE = 'tenComplements.6=10-4'

function part(
  type: string,
  leaned: boolean,
  reason?: FocusRequestTracePart['reason']
): FocusRequestTracePart {
  return {
    part: `arithmetic:${type}`,
    type,
    sessionParts: [1],
    leaned,
    ...(reason ? { reason } : {}),
    targetedSlots: 0,
    slotsUsingMove: 0,
    slots: 0,
  }
}

/** A made-up session with the plan's record of a request */
function withRecord(answers: AnswerSpec[], parts: FocusRequestTracePart[] | null, status?: string) {
  return {
    ...session({ at: START, answers, ...(status ? { status } : {}) }),
    summary: {
      composition: {
        version: 1,
        ...(parts
          ? {
              focusRequest: {
                id: 'req-1',
                skillId: MOVE,
                requestedBy: 'made-up-grown-up',
                requestedAt: '2026-01-05T08:00:00.000Z',
                parts,
              },
            }
          : {}),
      },
    },
  }
}

describe('readLean (A57)', () => {
  it('counts, in the leaning parts only, the first tries that needed the move and those right', () => {
    const lean = readLean(
      withRecord(
        [
          { pres: 'abacus', skills: [MOVE, 'basic.directAddition'], right: true },
          { pres: 'abacus', skills: [MOVE], right: false },
          { pres: 'abacus', skills: [MOVE], right: true, help: true },
          { pres: 'abacus', skills: ['basic.heavenBead'], right: true },
          { pres: 'abacus', skills: [MOVE], kind: 'retry', right: true },
          { pres: 'visualization', skills: [MOVE], right: true },
        ],
        [part('abacus', true), part('visualization', false, 'not-open')]
      )
    )
    expect(lean).toEqual({
      id: 'req-1',
      skillId: MOVE,
      leaned: true,
      parts: [
        { part: 'arithmetic:abacus', type: 'abacus', leaned: true },
        {
          part: 'arithmetic:visualization',
          type: 'visualization',
          leaned: false,
          reason: 'not-open',
        },
      ],
      // The retry is not a first try; with help is not right; Visualize did not lean
      tries: { answered: 4, neededMove: 3, neededMoveRight: 1 },
    })
  })

  it('a session that could not lean says so, with no tries to count', () => {
    const lean = readLean(
      withRecord(
        [
          { pres: 'abacus', skills: [MOVE], right: true },
          { pres: 'read_the_abacus', right: true },
        ],
        [
          part('abacus', false, 'not-open'),
          part('read_the_abacus', false, 'kind-cannot-lean'),
          part('visualization', false, 'no-focus-slots'),
        ]
      )
    )
    expect(lean?.leaned).toBe(false)
    expect(lean?.parts.map((p) => p.reason)).toEqual([
      'not-open',
      'kind-cannot-lean',
      'no-focus-slots',
    ])
    expect(lean?.tries).toEqual({ answered: 0, neededMove: 0, neededMoveRight: 0 })
  })

  it('a plan made with no request reads as none; an unfinished session has no tries yet', () => {
    expect(readLean(withRecord([{ pres: 'abacus', skills: [MOVE] }], null))).toBeNull()
    const unfinished = readLean(
      withRecord([{ pres: 'abacus', skills: [MOVE] }], [part('abacus', true)], 'in_progress')
    )
    expect(unfinished?.leaned).toBe(true)
    expect(unfinished?.tries).toBeNull()
  })
})
