/**
 * Shared session-fact extractors for song share surfaces.
 *
 * Factored out of `app/observe/[token]/opengraph-image.tsx` so the OG image,
 * the public `/song/[code]` page, and the lyric annotation engine all derive
 * session facts from one place (never fork).
 *
 * These are pure helpers over a session plan's `parts` and a session song's
 * `promptInput.currentSession` — safe to call from server components, route
 * handlers, and `next/og` images. A part's problems are read through its
 * kind (`items()`, `itemFacts`; practice-kinds K5b), never its slots.
 */

import { partItemFactsOf } from '@/lib/curriculum/observer-report'

/**
 * Subset of a stored `SongPromptInput.currentSession` (the song's snapshot).
 * Views state the session's numbers from the session report, not from here
 * (Phase 4e); a reader of this shape gets the snapshot the song was written from.
 */
export interface SessionStats {
  /** Since 4e first-try accuracy; before 4e accuracy over counted tries */
  accuracy: number
  /** Since 4e problems attempted; before 4e counted tries */
  problemsDone: number
  problemsTotal: number
  bestCorrectStreak: number
  partTypes: string[]
  /**
   * Planned minutes, on inputs stored before 4e only: songs since carry
   * `activeMinutes` instead, so this reads `undefined` for them.
   */
  durationMinutes: number
  /** Since 4e: minutes spent answering (report active time) */
  activeMinutes?: number
  skillsPracticed: string[]
}

export interface SessionProblem {
  terms: number[]
  answer: number
  /** How the terms combine (`ItemFacts.operator`); absent = `+` */
  operator?: '×' | '÷'
  /** A division's remainder; absent = none */
  remainder?: number
}

/** Format a skill key like "basic.directAddition" into "Direct Addition". */
export function formatSkill(skill: string): string {
  const name = skill.includes('.') ? skill.split('.').pop()! : skill
  return name
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (s) => s.toUpperCase())
    .replace(/^\+/, 'Plus ')
    .trim()
}

/** Extract sample problems from session plan `parts`, through each part's kind. */
export function extractProblems(parts: unknown): SessionProblem[] {
  if (!Array.isArray(parts)) return []
  const problems: SessionProblem[] = []
  for (const part of parts) {
    for (const { facts } of partItemFactsOf(part)) {
      if (facts) {
        problems.push({
          terms: facts.operands,
          answer: facts.answer,
          ...(facts.operator ? { operator: facts.operator } : {}),
          ...(facts.remainder !== undefined ? { remainder: facts.remainder } : {}),
        })
      }
    }
  }
  return problems
}

/**
 * Format a problem as a string like "13 + 11 + 10 = 34", "23 × 4 = 92" or
 * "86 ÷ 4 = 21 r 2" (a remainder of 0 is not written).
 */
export function formatProblem(p: SessionProblem): string {
  const remainder = p.remainder ? ` r ${p.remainder}` : ''
  return `${p.terms.join(` ${p.operator ?? '+'} `)} = ${p.answer}${remainder}`
}
