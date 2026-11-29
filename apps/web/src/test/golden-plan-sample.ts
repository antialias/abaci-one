/**
 * The sample the golden plan tests run by default (`golden-plan.test.ts`,
 * `golden-plan-ramp.test.ts`): a stride over each case list, offset by the
 * profile's index, plus every case for the profiles whose recorded lines
 * vary along what the file is about; every sampled line is looked up in the
 * recording. Each test
 * file's top comment says what its sample covers; `GOLDEN_PLAN_FULL=1` runs
 * the whole matrix instead, the only mode that can write a recording.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * `GOLDEN_PLAN_FULL=1`: the whole matrix against the recordings. Unset or
 * empty is the sample; any other value is refused, so a `true` cannot
 * quietly run the sample.
 */
export const GOLDEN_PLAN_FULL = fullModeOf(process.env.GOLDEN_PLAN_FULL)

function fullModeOf(value: string | undefined): boolean {
  if (value === undefined || value === '') return false
  if (value === '1') return true
  throw new Error(
    `GOLDEN_PLAN_FULL=${JSON.stringify(value)}: use GOLDEN_PLAN_FULL=1 for the full matrix, or leave it unset (or empty) for the sample`
  )
}

/**
 * Hands the event loop back to the test runner; call it once per profile.
 * The planner runs on a synchronous database, so a matrix loop is one
 * unbroken chain of microtasks: until the test ends the worker cannot read
 * the runner's replies, and a reply left unread for 60 s fails the run with
 * `Timeout calling "onTaskUpdate"` and no test reported. A body takes that
 * long on a busy machine (the ramp matrix takes 60 s on a quiet one).
 */
export function yieldToRunner(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

/** What a sampled line is compared with when the recording has no line for it */
export const MISSING = '<missing>'

/** A recording (`__snapshots__/<file>`) read only: its line for each (profile, key) */
export function readRecording(file: string): Map<string, Map<string, string>> {
  const byProfile = new Map<string, Map<string, string>>()
  let current: Map<string, string> | undefined
  const text = readFileSync(path.join(__dirname, '__snapshots__', file), 'utf8')
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) {
      current = new Map()
      byProfile.set(line.slice(3), current)
    } else if (line !== '') {
      const at = line.indexOf(' → ')
      if (!current || at < 0) throw new Error(`${file}: unreadable line ${JSON.stringify(line)}`)
      current.set(line.slice(0, at), line.slice(at + ' → '.length))
    }
  }
  return byProfile
}

/**
 * The cases the profile at `profileIndex` runs: those whose index i has
 * i ≡ profileIndex (mod stride). A stride no larger than the number of
 * profiles covers every case; pick one that shares no factor with a cycle of
 * the case list, so each profile's cases spread over that cycle.
 */
export function sampleOf<T>(
  cases: readonly T[],
  profileIndex: number,
  stride: number,
  profileCount: number
): T[] {
  if (stride > profileCount) throw new Error('a stride over the profile count skips cases')
  return cases.filter((_, i) => i % stride === profileIndex % stride)
}

/**
 * The profiles of a recording whose lines pass `test`, in recording order. A
 * rule that selects no profile is an error: it would test nothing.
 */
export function profilesWhere(
  recording: Map<string, Map<string, string>>,
  rule: string,
  test: (lines: Map<string, string>) => boolean
): Set<string> {
  const selected = new Set([...recording].filter(([, lines]) => test(lines)).map(([p]) => p))
  if (selected.size === 0) throw new Error(`no profile in the recording has ${rule}`)
  return selected
}
