/**
 * The sample the golden plan tests run by default (`golden-plan.test.ts`,
 * `golden-plan-ramp.test.ts`): a stride over each case list, offset by the
 * profile's index, every sampled line looked up in the recording. Each test
 * file's top comment says what its sample covers; `GOLDEN_PLAN_FULL=1` runs
 * the whole matrix instead, the only mode that can write a recording.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'

/** `GOLDEN_PLAN_FULL=1`: the whole matrix against the recordings */
export const GOLDEN_PLAN_FULL = process.env.GOLDEN_PLAN_FULL === '1'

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
