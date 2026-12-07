/**
 * Made-up kids for the report's tests: histories built in code, shaped as the
 * `session_plans` rows store them (and as the tool's JSONL carries them:
 * times in seconds, the stored JSON round-tripped). No real data.
 */

import type { StoredSession } from '../answers'

export type Pres = 'abacus' | 'visualization' | 'linear' | 'flash_anzan' | 'read_the_abacus'

export interface AnswerSpec {
  pres: Pres
  right?: boolean
  help?: boolean
  skills?: string[]
  /** Seconds a number (default 3) */
  spn?: number
  /** Raw response time in ms (wins over `spn`) */
  ms?: number
  terms?: number
  /** The pad's record: none (absent), clean, or one refused digit */
  entry?: 'clean' | 'refused'
  /** A row from before 2026-11-25: no kind, round, partIndex stamps */
  legacy?: boolean
  /** A Flash try's per-number ms (default 1500) */
  perTermMs?: number
  kind?: 'first' | 'retry' | 'do_over'
  round?: number
  practiceOnly?: boolean
  voided?: boolean
  idleCapped?: boolean
}

export interface SessionSpec {
  id?: string
  /** Seconds since the epoch the session finished */
  at: number
  status?: string
  answers: AnswerSpec[]
}

export const DAY = 86400
/** 2026-01-05 12:00 UTC */
export const START = Date.UTC(2026, 0, 5, 12) / 1000

export const dayOfSeconds = (s: number) => new Date(s * 1000).toISOString().slice(0, 10)

let sessionSeq = 0

/** One stored session, as the database row holds it */
export function session(spec: SessionSpec): StoredSession {
  sessionSeq++
  const id = spec.id ?? `made-up-session-${String(sessionSeq).padStart(4, '0')}`
  const presOrder: Pres[] = []
  for (const a of spec.answers) if (!presOrder.includes(a.pres)) presOrder.push(a.pres)
  const slotsOf = new Map<Pres, number>()
  const parts = presOrder.map((pres, i) => {
    const count = spec.answers.filter((a) => a.pres === pres).length
    return {
      partNumber: i + 1,
      type: pres,
      presentation: pres,
      format: pres === 'linear' ? 'linear' : 'vertical',
      useAbacus: pres === 'abacus',
      estimatedMinutes: 5,
      ...(pres === 'flash_anzan' ? { pacing: { perTermMs: 1500 } } : {}),
      slots: Array.from({ length: count }, (_, index) => ({
        slotId: `p${i + 1}-s${index}`,
        index,
        purpose: 'focus',
        constraints: {},
        problem: { terms: [1, 2], answer: 3, skillsRequired: [] },
      })),
    }
  })
  const results = spec.answers.map((a, n) => {
    const partIndex = presOrder.indexOf(a.pres)
    const slotIndex = slotsOf.get(a.pres) ?? 0
    slotsOf.set(a.pres, slotIndex + 1)
    const terms = a.terms ?? 2
    const termList = Array.from({ length: terms }, (_, k) => k + 1)
    const answer = termList.reduce((x, y) => x + y, 0)
    const right = a.right ?? true
    const kind = a.kind ?? 'first'
    const round = a.round ?? (kind === 'retry' ? 1 : 0)
    const payload: Record<string, unknown> = { kind: 'arithmetic' }
    if (a.pres === 'flash_anzan') {
      payload.presentation = 'flash_anzan'
      payload.pacing = { perTermMs: a.perTermMs ?? 1500 }
    }
    if (a.entry === 'clean') payload.entry = { refused: [], backspaces: 0 }
    if (a.entry === 'refused') {
      payload.entry = { refused: [{ step: 0, after: '', digit: '7' }], backspaces: 1 }
    }
    const row: Record<string, unknown> = {
      slotId: `p${partIndex + 1}-s${slotIndex}`,
      partNumber: partIndex + 1,
      slotIndex,
      problem: { terms: termList, answer, skillsRequired: a.skills ?? [] },
      studentAnswer: right ? answer : answer + 1,
      isCorrect: right,
      responseTimeMs: a.ms ?? Math.round((a.spn ?? 3) * terms * 1000),
      skillsExercised: a.skills ?? [],
      usedOnScreenAbacus: false,
      timestamp: new Date((spec.at - 600 + n) * 1000).toISOString(),
      hadHelp: a.help ?? false,
      incorrectAttempts: right ? 0 : 1,
      payload,
    }
    if (a.idleCapped) row.wasIdleCapped = true
    if (a.voided) row.voided = true
    if (a.legacy) {
      if (kind === 'retry') {
        row.isRetry = true
        row.epochNumber = round
      }
      if (kind === 'do_over') row.isManualRedo = true
    } else {
      row.tryId = `${id}-try-${n}`
      row.kind = kind
      row.round = round
      row.partIndex = partIndex
      row.practiceOnly = a.practiceOnly ?? false
    }
    return row
  })
  return JSON.parse(
    JSON.stringify({
      id,
      playerId: 'made-up-kid-0001',
      status: spec.status ?? 'completed',
      createdAt: spec.at - 1800,
      startedAt: spec.at - 1200,
      completedAt: spec.at,
      parts,
      results,
    })
  ) as StoredSession
}

/** A seeded generator (mulberry32): the same history every run */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Eight everyday moves, from the app's skill ids */
export const MOVES = [
  'basic.directAddition',
  'basic.heavenBead',
  'basic.simpleCombinations',
  'basic.directSubtraction',
  'fiveComplements.4=5-1',
  'fiveComplements.3=5-2',
  'tenComplements.9=10-1',
  'tenComplements.8=10-2',
] as const

export interface KidSpec {
  seed: number
  sessions: number
  /** Days between sessions */
  every?: number
  /** The share right of a sum, given the session's number and the sum's moves */
  rate: (sessionIndex: number, skills: readonly string[]) => number
  /** Seconds a number on Abacus sums */
  spn?: number
  abacus?: number
  visualize?: number
  linear?: number
  flash?: number
  flashPerTermMs?: number
  /** The pad's record on Abacus and Visualize tries (default clean) */
  entry?: (sessionIndex: number) => 'clean' | undefined
  /** Moves each A/V sum exercises: two of `MOVES`, or this one in some share of sums */
  hardMove?: { skill: string; share: number }
  start?: number
}

/** A kid's history from a spec */
export function kid(spec: KidSpec): StoredSession[] {
  const rnd = seeded(spec.seed)
  const out: StoredSession[] = []
  const start = spec.start ?? START
  const easyMoves = MOVES.filter((m) => m !== spec.hardMove?.skill)
  for (let s = 0; s < spec.sessions; s++) {
    const answers: AnswerSpec[] = []
    const add = (pres: Pres, n: number) => {
      for (let k = 0; k < n; k++) {
        let skills: string[] = []
        if (pres === 'abacus' || pres === 'visualization') {
          const a = easyMoves[Math.floor(rnd() * easyMoves.length)]
          let b = easyMoves[Math.floor(rnd() * easyMoves.length)]
          if (b === a) b = easyMoves[(easyMoves.indexOf(a) + 1) % easyMoves.length]
          skills = [a, b]
          if (spec.hardMove && rnd() < spec.hardMove.share) skills = [a, spec.hardMove.skill]
        }
        const right = rnd() < spec.rate(s, skills)
        answers.push({
          pres,
          right,
          skills,
          spn: pres === 'abacus' ? (spec.spn ?? 3) * (0.8 + 0.4 * rnd()) : 3,
          entry:
            pres === 'abacus' || pres === 'visualization'
              ? spec.entry
                ? spec.entry(s)
                : 'clean'
              : undefined,
          perTermMs: spec.flashPerTermMs,
        })
      }
    }
    add('abacus', spec.abacus ?? 12)
    add('visualization', spec.visualize ?? 8)
    add('linear', spec.linear ?? 6)
    add('flash_anzan', spec.flash ?? 4)
    out.push(session({ at: start + s * (spec.every ?? 2) * DAY, answers }))
  }
  return out
}

/** The made-up kids of the brief */
export const KIDS = {
  steadyAccurate: () => kid({ seed: 1, sessions: 30, rate: () => 0.93 }),
  offDays: () => kid({ seed: 2, sessions: 30, rate: (s) => (s % 4 === 3 ? 0.3 : 0.97) }),
  stuckOnOneMove: () =>
    kid({
      seed: 3,
      sessions: 30,
      hardMove: { skill: 'tenComplements.7=10-3', share: 0.2 },
      rate: (_s, skills) => (skills.includes('tenComplements.7=10-3') ? 0.4 : 0.95),
    }),
  slow: () => kid({ seed: 4, sessions: 30, rate: () => 0.9, spn: 12 }),
  brandNew: () =>
    kid({ seed: 5, sessions: 2, rate: () => 0.9, abacus: 3, visualize: 2, linear: 3, flash: 2 }),
  /** 25 sessions, then nothing for two months */
  stoppedTwoMonths: () => kid({ seed: 6, sessions: 25, rate: () => 0.9 }),
}
