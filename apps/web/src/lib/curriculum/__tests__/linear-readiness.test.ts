import { describe, expect, it } from 'vitest'
import { getCategorySkillIds, getFullSkillId } from '@/constants/skillCategories'
import {
  assessLinearEntry,
  DEFAULT_LINEAR_ENTRY_POLICY,
  type LinearEntryAssessment,
} from '@/lib/curriculum/linear-entry-policy'
import type { ProblemResultWithContext } from '@/lib/curriculum/session-planner'
import type { SkillReadinessResult } from '@/lib/curriculum/skill-readiness'
import {
  ALL_STAGED_SKILL_IDS,
  computeFrontierRank,
  deriveLinearReadyFromEvidence,
  deriveLinearReadySkills,
  explainLinearReadiness,
  explainLinearReadinessFromEvidence,
  groupLinearReadyByCategory,
  type SkillEvidence,
  stageRank,
} from '../linear-readiness'
import { historyTryOf } from '@/test/fixtures/history-try'

// Real catalog ids so the tests exercise the true stage model, not a stand-in.
const CAT = {
  basic: getCategorySkillIds('basic'),
  five: getCategorySkillIds('fiveComplements'),
  ten: getCategorySkillIds('tenComplements'),
  fiveSub: getCategorySkillIds('fiveComplementsSub'),
  tenSub: getCategorySkillIds('tenComplementsSub'),
}
const CASCADING_CARRY = getFullSkillId('advanced', 'cascadingCarry')
const CASCADING_BORROW = getFullSkillId('advanced', 'cascadingBorrow')

const MASTERED: SkillEvidence = { isSolid: true, opportunities: 5 }
const WEAK: SkillEvidence = { isSolid: false, opportunities: 5 }
const UNPRACTICED: SkillEvidence = { isSolid: true, opportunities: 0 } // 0-opp "non-blocking" default

/** Every staged skill starts unpracticed; callers mark specific ones. */
function baseEvidence(): Map<string, SkillEvidence> {
  const m = new Map<string, SkillEvidence>()
  for (const id of ALL_STAGED_SKILL_IDS) m.set(id, UNPRACTICED)
  return m
}
function set(m: Map<string, SkillEvidence>, ids: string[], e: SkillEvidence) {
  for (const id of ids) m.set(id, e)
}

const noVeto = new Set<string>()

describe('stageRank', () => {
  it('orders the curriculum, splitting advanced by operation', () => {
    expect(stageRank(CAT.basic[0])).toBe(0)
    expect(stageRank(CAT.five[0])).toBe(1)
    expect(stageRank(CAT.ten[0])).toBe(2)
    expect(stageRank(CASCADING_CARRY)).toBe(3)
    expect(stageRank(CAT.fiveSub[0])).toBe(4)
    expect(stageRank(CAT.tenSub[0])).toBe(5)
    expect(stageRank(CASCADING_BORROW)).toBe(6)
    expect(stageRank('not.a.real.skill')).toBeNull()
  })
})

describe('computeFrontierRank', () => {
  it('pure beginner (nothing practiced) → frontier 0', () => {
    expect(computeFrontierRank(baseEvidence())).toBe(0)
  })

  it('basic mastered, rest untouched → frontier 1', () => {
    const ev = baseEvidence()
    set(ev, CAT.basic, MASTERED)
    expect(computeFrontierRank(ev)).toBe(1)
  })

  it('cascading stages never block the frontier', () => {
    const ev = baseEvidence()
    set(ev, [...CAT.basic, ...CAT.five, ...CAT.ten], MASTERED)
    // cascadingCarry (stage 3) NEVER practiced, subtraction untouched
    expect(computeFrontierRank(ev)).toBe(4) // frontier sailed past the exempt stage 3
  })

  it('MUST-FIX: a partially-explored stage is NOT vacuously mastered', () => {
    const ev = baseEvidence()
    set(ev, [...CAT.basic, ...CAT.five], MASTERED)
    // only 3 of 9 tenComplements have real evidence; the other 6 remain unpracticed
    set(ev, CAT.ten.slice(0, 3), MASTERED)
    // Without the opportunities>0 requirement the unpracticed 6 would read as "solid"
    // and vault the whole stage. The fix holds the frontier at 2.
    expect(computeFrontierRank(ev)).toBe(2)
  })

  it('a weak (practiced-but-not-solid) skill stops the frontier at its stage', () => {
    const ev = baseEvidence()
    set(ev, CAT.basic, MASTERED)
    set(ev, [CAT.five[0]], WEAK)
    set(ev, CAT.five.slice(1), MASTERED)
    expect(computeFrontierRank(ev)).toBe(1)
  })

  it('fully consolidated child → frontier reaches the top (7)', () => {
    const ev = baseEvidence()
    set(
      ev,
      [
        ...CAT.basic,
        ...CAT.five,
        ...CAT.ten,
        CASCADING_CARRY,
        ...CAT.fiveSub,
        ...CAT.tenSub,
        CASCADING_BORROW,
      ],
      MASTERED
    )
    expect(computeFrontierRank(ev)).toBe(7)
  })
})

describe('deriveLinearReadyFromEvidence', () => {
  const allActive = new Set(ALL_STAGED_SKILL_IDS)

  it('owner milestone: addition graduates when the child crosses into subtraction-with-regrouping', () => {
    const ev = baseEvidence()
    set(ev, [...CAT.basic, ...CAT.five, ...CAT.ten, CASCADING_CARRY], MASTERED)
    set(ev, CAT.fiveSub, WEAK) // just became active, still in progress
    const active = new Set([...CAT.basic, ...CAT.five, ...CAT.ten, CASCADING_CARRY, ...CAT.fiveSub])
    const ready = deriveLinearReadyFromEvidence({
      evidenceBySkill: ev,
      activeSkillIds: active,
      vetoedCategories: noVeto,
    })
    expect([...ready].sort()).toEqual(
      [...CAT.basic, ...CAT.five, ...CAT.ten, CASCADING_CARRY].sort()
    )
  })

  it('mid-category child: mastered-but-mid-stage skills do NOT graduate', () => {
    const ev = baseEvidence()
    set(ev, [...CAT.basic, ...CAT.five], MASTERED)
    set(ev, CAT.ten.slice(0, 3), MASTERED) // partial tenComplements
    const ready = deriveLinearReadyFromEvidence({
      evidenceBySkill: ev,
      activeSkillIds: allActive,
      vetoedCategories: noVeto,
    })
    for (const id of CAT.ten) expect(ready.has(id)).toBe(false)
    expect(ready.has(CAT.basic[0])).toBe(true)
    expect(ready.has(CAT.five[0])).toBe(true)
  })

  it('cascading past the frontier still needs its own evidence to enter the pool', () => {
    const ev = baseEvidence()
    set(ev, [...CAT.basic, ...CAT.five, ...CAT.ten], MASTERED)
    // cascadingCarry (rank 3) is below the frontier (4) but was never practiced
    const ready = deriveLinearReadyFromEvidence({
      evidenceBySkill: ev,
      activeSkillIds: allActive,
      vetoedCategories: noVeto,
    })
    expect(ready.has(CASCADING_CARRY)).toBe(false)
    expect(ready.has(CAT.ten[0])).toBe(true)
  })

  it('a stray active downstream skill cannot pull the frontier forward (Edge 3)', () => {
    const ev = baseEvidence()
    set(ev, CAT.basic, MASTERED)
    set(ev, [CAT.five[0]], MASTERED) // fiveComplements only partial → stage 1 incomplete
    set(ev, [CAT.tenSub[0]], MASTERED) // a stray subtraction skill got drilled in a tutorial
    const active = new Set([...CAT.basic, ...CAT.five, CAT.tenSub[0]])
    const ready = deriveLinearReadyFromEvidence({
      evidenceBySkill: ev,
      activeSkillIds: active,
      vetoedCategories: noVeto,
    })
    expect(ready.has(CAT.tenSub[0])).toBe(false)
    for (const id of CAT.basic) expect(ready.has(id)).toBe(true)
    expect(ready.has(CAT.five[0])).toBe(false) // rank 1, not below frontier 1
  })

  it('a per-category veto keeps that category off number sentences', () => {
    const ev = baseEvidence()
    set(ev, [...CAT.basic, ...CAT.five, ...CAT.ten, CASCADING_CARRY], MASTERED)
    set(ev, CAT.fiveSub, WEAK)
    const active = new Set([...CAT.basic, ...CAT.five, ...CAT.ten, CASCADING_CARRY])
    const ready = deriveLinearReadyFromEvidence({
      evidenceBySkill: ev,
      activeSkillIds: active,
      vetoedCategories: new Set(['tenComplements']),
    })
    for (const id of CAT.ten) expect(ready.has(id)).toBe(false)
    expect(ready.has(CAT.basic[0])).toBe(true)
    expect(ready.has(CASCADING_CARRY)).toBe(true)
  })

  it("MUST-FIX: respects the teacher's manual 'none' (off means off)", () => {
    const ev = baseEvidence()
    set(ev, [...CAT.basic, ...CAT.five, ...CAT.ten, CASCADING_CARRY], MASTERED)
    set(ev, CAT.fiveSub, WEAK)
    const offSkill = CAT.ten[0]
    // offSkill is mastered + past the frontier, but the teacher turned it off (absent from active)
    const active = new Set([...CAT.basic, ...CAT.five, ...CAT.ten.slice(1), CASCADING_CARRY])
    const ready = deriveLinearReadyFromEvidence({
      evidenceBySkill: ev,
      activeSkillIds: active,
      vetoedCategories: noVeto,
    })
    expect(ready.has(offSkill)).toBe(false)
    expect(ready.has(CAT.ten[1])).toBe(true)
  })

  it('pure beginner → nothing graduates', () => {
    const ready = deriveLinearReadyFromEvidence({
      evidenceBySkill: baseEvidence(),
      activeSkillIds: allActive,
      vetoedCategories: noVeto,
    })
    expect(ready.size).toBe(0)
  })
})

describe('deriveLinearReadySkills (adapter)', () => {
  it('MUST-FIX: classic mode / empty history / undefined BKT → empty, no crash', () => {
    const result = deriveLinearReadySkills({
      skillMastery: [
        { skillId: CAT.basic[0], practiceLevel: 'visual' },
        { skillId: CAT.five[0], practiceLevel: 'abacus' },
        { skillId: CAT.ten[0], practiceLevel: 'none' },
      ],
      problemHistory: [],
      bktResults: undefined,
      vetoedCategories: noVeto,
    })
    expect(result.size).toBe(0)
  })
})

describe('groupLinearReadyByCategory', () => {
  it('buckets skill ids by their category', () => {
    const grouped = groupLinearReadyByCategory([CAT.basic[0], CAT.five[0], CAT.five[1]])
    expect(grouped.get('basic')).toEqual([CAT.basic[0]])
    expect(grouped.get('fiveComplements')?.sort()).toEqual([CAT.five[0], CAT.five[1]].sort())
    expect(grouped.has('tenComplements')).toBe(false)
  })
})

describe('explainLinearReadinessFromEvidence', () => {
  it('names the frontier stage and counts how many of its skills are solid', () => {
    const m = baseEvidence()
    set(m, CAT.basic.slice(0, 2), MASTERED)
    set(m, CAT.basic.slice(2), WEAK)
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set(CAT.basic),
      vetoedCategories: noVeto,
    })
    expect(x.frontier).toMatchObject({
      rank: 0,
      category: 'basic',
      name: 'Basic Skills',
      solidCount: 2,
      total: CAT.basic.length,
    })
    expect(x.frontier?.skillIds).toEqual(CAT.basic)
    expect(x.readySkillIds.size).toBe(0)
    expect(x.readyBeforeVetoSkillIds.size).toBe(0)
  })

  it('keeps the pre-veto ready set so callers can tell "vetoed" from "not ready"', () => {
    const m = baseEvidence()
    set(m, CAT.basic, MASTERED)
    set(m, CAT.five, WEAK)
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set([...CAT.basic, ...CAT.five]),
      vetoedCategories: new Set(['basic']),
    })
    expect(x.frontier?.rank).toBe(1)
    expect([...x.readyBeforeVetoSkillIds].sort()).toEqual([...CAT.basic].sort())
    expect(x.readySkillIds.size).toBe(0)
    // Same evidence, no veto → the ready set matches the legacy derivation
    expect(
      explainLinearReadinessFromEvidence({
        evidenceBySkill: m,
        activeSkillIds: new Set([...CAT.basic, ...CAT.five]),
        vetoedCategories: noVeto,
      }).readySkillIds
    ).toEqual(
      deriveLinearReadyFromEvidence({
        evidenceBySkill: m,
        activeSkillIds: new Set([...CAT.basic, ...CAT.five]),
        vetoedCategories: noVeto,
      })
    )
  })

  it('frontier is null once every non-exempt stage is solid', () => {
    const m = baseEvidence()
    for (const ids of Object.values(CAT)) set(m, ids, MASTERED)
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set(CAT.basic),
      vetoedCategories: noVeto,
    })
    expect(x.frontier).toBeNull()
    expect(x.frontierSkills).toEqual([])
  })
})

describe('explainLinearReadiness (adapter)', () => {
  it('empty history → Basic Skills frontier at 0 solid, with a readiness row per frontier skill', () => {
    const x = explainLinearReadiness({
      skillMastery: CAT.basic.map((skillId) => ({ skillId, practiceLevel: 'abacus' as const })),
      problemHistory: [],
      bktResults: undefined,
      vetoedCategories: noVeto,
    })
    expect(x.frontier).toMatchObject({ category: 'basic', solidCount: 0, total: CAT.basic.length })
    expect(x.readySkillIds.size).toBe(0)
    expect(x.frontierSkills.map((d) => d.skillId)).toEqual(CAT.basic)
    for (const d of x.frontierSkills) {
      expect(d.stageRank).toBe(0)
      expect(d.readiness.dimensions.volume.opportunities).toBe(0)
      expect(d.readiness.dimensions.volume.met).toBe(false)
    }
  })
})

// ---------------------------------------------------------------------------
// Frontier vs membership split (entry policy, 2026-09)
// ---------------------------------------------------------------------------

/** Mastered and practiced enough to move the frontier, but not accurate enough to be a member. */
const SETTLING: SkillEvidence = { isSolid: false, advancesFrontier: true, opportunities: 5 }

function readinessFor(skillId: string): SkillReadinessResult {
  return {
    skillId,
    isSolid: false,
    dimensions: {
      mastery: { met: true, pKnown: 0.97, confidence: 0.8 },
      volume: { met: true, opportunities: 40, sessionCount: 6 },
      speed: { met: false, medianSecondsPerTerm: 9 },
      consistency: {
        met: false,
        recentAccuracy: 0.8,
        lastFiveAllCorrect: false,
        recentHelpCount: 0,
      },
    },
  }
}

function entryFor(skillId: string, ready: boolean): LinearEntryAssessment {
  return {
    skillId,
    ready,
    advancesFrontier: true,
    opportunities: 40,
    mastery: { met: true, pKnown: 0.97 },
    volume: { met: true, opportunities: 40, sessionCount: 6, minOpportunities: 20 },
    accuracy: {
      met: ready,
      recentAccuracy: ready ? 0.93 : 0.8,
      windowFilled: 15,
      windowSize: 15,
      minAccuracy: 0.85,
      cleanStreak: false,
    },
    speed: { rule: 'off', met: true, secondsPerTerm: null, maxSecondsPerTerm: 5 },
  }
}

describe('advancesFrontier vs isSolid', () => {
  it('a settling skill lets the frontier move past its stage without joining the ready set', () => {
    const m = baseEvidence()
    set(m, CAT.basic, MASTERED)
    m.set(CAT.basic[0], SETTLING)
    expect(computeFrontierRank(m)).toBe(1)
    const ready = deriveLinearReadyFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set(CAT.basic),
      vetoedCategories: noVeto,
    })
    expect(ready.has(CAT.basic[0])).toBe(false)
    for (const id of CAT.basic.slice(1)) expect(ready.has(id)).toBe(true)
  })

  it('legacy evidence without advancesFrontier falls back to isSolid', () => {
    const m = baseEvidence()
    set(m, CAT.basic, MASTERED)
    m.set(CAT.basic[0], WEAK)
    expect(computeFrontierRank(m)).toBe(0)
  })

  it('the frontier summary counts advancing skills, not members', () => {
    const m = baseEvidence()
    set(m, CAT.basic, MASTERED)
    set(m, CAT.basic.slice(0, 2), SETTLING)
    m.set(CAT.basic[2], WEAK)
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set(CAT.basic),
      vetoedCategories: noVeto,
    })
    expect(x.frontier).toMatchObject({ rank: 0, solidCount: CAT.basic.length - 1 })
  })
})

describe('pendingSkills', () => {
  it('lists practiced skills below the frontier that are not yet members, with their entry verdict', () => {
    const m = baseEvidence()
    set(m, CAT.basic, MASTERED)
    set(m, CAT.basic.slice(0, 2), SETTLING)
    set(m, CAT.five, MASTERED)
    m.set(CAT.five[0], SETTLING)
    const active = new Set([...CAT.basic, ...CAT.five, ...CAT.ten])
    const readinessBySkill = new Map(
      [...CAT.basic, ...CAT.five].map((id) => [id, readinessFor(id)] as const)
    )
    const entryBySkill = new Map(
      [...CAT.basic, ...CAT.five].map(
        (id) => [id, entryFor(id, !m.get(id)!.isSolid === false)] as const
      )
    )
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: active,
      vetoedCategories: noVeto,
      readinessBySkill,
      entryBySkill,
    })
    expect(x.frontier?.rank).toBe(2)
    const expected = [...CAT.basic.slice(0, 2)].sort((a, b) => a.localeCompare(b))
    expect(x.pendingSkills.map((d) => d.skillId)).toEqual([...expected, CAT.five[0]])
    expect(x.pendingSkills.map((d) => d.stageRank)).toEqual([0, 0, 1])
    expect(x.pendingSkills[0].entry).toEqual(entryBySkill.get(x.pendingSkills[0].skillId))
    for (const d of x.pendingSkills) expect(x.readySkillIds.has(d.skillId)).toBe(false)
  })

  it('excludes unpracticed, ready, and above-frontier skills', () => {
    const m = baseEvidence()
    set(m, CAT.basic, MASTERED)
    m.set(CAT.five[0], SETTLING) // above the frontier (stage 1 not complete)
    const readinessBySkill = new Map(
      [...CAT.basic, ...CAT.five].map((id) => [id, readinessFor(id)] as const)
    )
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set([...CAT.basic, ...CAT.five]),
      vetoedCategories: noVeto,
      readinessBySkill,
    })
    expect(x.frontier?.rank).toBe(1)
    expect(x.pendingSkills).toEqual([])
  })

  it('a vetoed category still shows its members as ready-before-veto, not pending', () => {
    const m = baseEvidence()
    set(m, CAT.basic, MASTERED)
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set(CAT.basic),
      vetoedCategories: new Set(['basic']),
      readinessBySkill: new Map(CAT.basic.map((id) => [id, readinessFor(id)] as const)),
    })
    expect(x.readySkillIds.size).toBe(0)
    expect(x.readyBeforeVetoSkillIds.size).toBe(CAT.basic.length)
    expect(x.pendingSkills).toEqual([])
  })
})

describe('explainLinearReadiness (policy pass-through)', () => {
  it('attaches an entry verdict to every frontier row', () => {
    const x = explainLinearReadiness({
      skillMastery: CAT.basic.map((skillId) => ({ skillId, practiceLevel: 'abacus' as const })),
      problemHistory: [],
      bktResults: undefined,
      vetoedCategories: noVeto,
    })
    for (const d of x.frontierSkills) {
      expect(d.entry).toMatchObject({ skillId: d.skillId, ready: false, advancesFrontier: false })
      expect(d.entry?.speed.rule).toBe('off')
    }
    expect(x.pendingSkills).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Learned skills (multiply-divide §4, the readout of 2026-11-30)
// ---------------------------------------------------------------------------

describe('learnedSkillIds', () => {
  it('a skill mastered and well practised but under the recent accuracy is learned, not ready', () => {
    // The readout's kid: pKnown 0.995 over 800 opportunities, 0.53 on the problems holding it
    const m = baseEvidence()
    set(m, CAT.basic, { isSolid: false, advancesFrontier: true, opportunities: 800 })
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set(CAT.basic),
      vetoedCategories: noVeto,
    })
    expect(x.readyBeforeVetoSkillIds.size).toBe(0)
    expect([...x.learnedSkillIds].sort()).toEqual([...CAT.basic].sort())
  })

  it('whatever the stage or the frontier; never a skill out of practice, unpracticed or unmastered', () => {
    const m = baseEvidence()
    // Frontier stuck at basic (one weak), yet a ten-complement is learned
    set(m, CAT.basic, MASTERED)
    m.set(CAT.basic[0], WEAK)
    m.set(CAT.ten[0], SETTLING)
    m.set(CAT.ten[1], SETTLING)
    m.set(CAT.five[0], UNPRACTICED)
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set([...CAT.basic, CAT.ten[0], CAT.five[0]]),
      vetoedCategories: noVeto,
    })
    expect(computeFrontierRank(m)).toBe(0)
    expect([...x.learnedSkillIds].sort()).toEqual([...CAT.basic.slice(1), CAT.ten[0]].sort())
  })

  it('contains the ready set on the default policy, whatever the history', () => {
    let slot = 0
    const tryOf = (skillId: string, isCorrect: boolean): ProblemResultWithContext => {
      slot++
      const timestamp = new Date(Date.UTC(2026, 8, 1) - slot * 60_000)
      return historyTryOf(
        {
          sessionId: `s${slot}`,
          partNumber: 1,
          slotIndex: slot,
          slotId: `slot-${slot}`,
          problem: { terms: [1, 2], answer: 3, skillsRequired: [skillId] },
          studentAnswer: isCorrect ? 3 : 4,
          isCorrect,
          responseTimeMs: 6_000,
          skillsExercised: [skillId],
          usedOnScreenAbacus: false,
          timestamp,
          hadHelp: false,
          incorrectAttempts: 0,
          sessionCompletedAt: timestamp,
        },
        'abacus'
      )
    }
    const readiness = (skillId: string, mastery: boolean, volume: boolean) =>
      ({
        ...readinessFor(skillId),
        dimensions: {
          ...readinessFor(skillId).dimensions,
          mastery: { met: mastery, pKnown: mastery ? 0.97 : 0.5, confidence: 0.8 },
          volume: { met: volume, opportunities: 40, sessionCount: 6 },
        },
      }) as SkillReadinessResult
    const m = baseEvidence()
    set(m, [...CAT.basic, ...CAT.five], MASTERED)
    const skills = [...CAT.ten, ...CAT.fiveSub]
    skills.forEach((skillId, i) => {
      const history = Array.from({ length: 15 }, (_, k) => tryOf(skillId, k >= (i % 3) * 4))
      const entry = assessLinearEntry(
        skillId,
        history,
        readiness(skillId, i % 2 === 0, i % 5 !== 0),
        DEFAULT_LINEAR_ENTRY_POLICY
      )
      m.set(skillId, {
        isSolid: entry.ready,
        advancesFrontier: entry.advancesFrontier,
        opportunities: entry.opportunities,
      })
    })
    const x = explainLinearReadinessFromEvidence({
      evidenceBySkill: m,
      activeSkillIds: new Set([...CAT.basic, ...CAT.five, ...skills]),
      vetoedCategories: noVeto,
    })
    expect(x.readyBeforeVetoSkillIds.size).toBeGreaterThan(0)
    for (const id of x.readyBeforeVetoSkillIds) expect(x.learnedSkillIds.has(id), id).toBe(true)
    // And some learned skill is not ready: the sets differ
    expect(x.learnedSkillIds.size).toBeGreaterThan(x.readyBeforeVetoSkillIds.size)
  })
})
