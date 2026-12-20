// no-inflow-notices — a notice may change what it says, never where a control
// is (owner, 2026-12-20, for the whole app).
//
// A box dropped between two controls breaks that rule the moment it can come,
// go or change length on its own: everything below it moves, on a timer, under
// the pointer. The studio's two ways of drawing such a box are `<StudioNotice>`
// and the `notice()` style fragment, so this test counts both, per file, against
// the list below — and the list only shrinks.
//
// A notice has three homes that move nothing (see RailSlots.tsx):
//   - a `StatusLine` that is always there
//   - a fixed slot on the control it is about (`StudioSelect`'s `aside`)
//   - a `NoticeLayer` above the rail, with `NoticeItem`s inside it
//
// What this cannot see: a box built from raw styles, or a block that appears
// under a condition without either helper. It closes the easy door, which is the
// one a tired afternoon reaches for; review still has to watch the others.
//
// To use one of the two helpers in a new place you must add a line here, with
// the reason it moves no control. That is the point.

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const components = join(here, '..', '..')
const DIRS = [join(components, 'studio'), join(components, 'create', 'abacus')]

/** The helpers' own definitions. */
const DEFINITIONS = ['studio/StudioNotice.tsx', 'studio/theme.ts']

/**
 * Every use that is left, and why it is still there. Each line is a debt except
 * where it says otherwise; delete a line when its file is clean, never add to a
 * count.
 */
const KNOWN: Record<string, { count: number; why: string }> = {
  'create/abacus/FabricationErrorBoundary.tsx': {
    count: 1,
    why: 'ALLOWED: it replaces a crashed rail outright — there is no control left beside it to move',
  },
  'create/abacus/PrintPanel.tsx': {
    count: 1,
    why: 'debt: the "no loaded filament" block in the print section (print-section slice)',
  },
  'create/abacus/ParkedJobCard.tsx': {
    count: 2,
    why: 'debt: a parked job’s reason, in the jobs list (print-section slice: one-line rows + Details)',
  },
  'create/abacus/KitPlatePreview.tsx': {
    count: 1,
    why: 'debt: the kit plate’s failure note (print-section slice)',
  },
  'create/abacus/JobProgress.tsx': {
    count: 2,
    why: 'debt: a job’s stage note and failure, in its row (print-section slice: one-line rows + Details)',
  },
  'create/abacus/JobNotices.tsx': {
    count: 1,
    why: 'debt: a job’s notices, in the jobs list (print-section slice: one-line rows + Details)',
  },
  'create/abacus/ModularSeamPanel.tsx': {
    count: 1,
    why: 'debt: the joint-fit verdict under its slider (print-section slice: a slot beside the slider)',
  },
}

/** `<StudioNotice`, or a call of the style fragment under the name it was
 *  imported by — bare or spread (`...notice(`), but not some other object's
 *  method (`logger.notice(`) */
function useOf(names: readonly string[]): RegExp {
  return new RegExp(`<StudioNotice\\b|(?<![\\w$])(?<![\\w$)\\]]\\.)(?:${names.join('|')})\\(`, 'g')
}

/** the names the fragment goes by in a file: `notice`, plus any `notice as x` */
function fragmentNames(text: string): string[] {
  return ['notice', ...[...text.matchAll(/\bnotice\s+as\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1])]
}

function count(text: string): number {
  const stripped = code(text)
  return stripped.match(useOf(fragmentNames(stripped)))?.length ?? 0
}

function sources(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f) && !/\.(test|stories)\.tsx?$/.test(f))
    .map((f) => join(dir, f))
}

/** strip comments, so prose about `notice()` is not counted as a use of it */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
}

function uses(): Record<string, number> {
  const found: Record<string, number> = {}
  for (const dir of DIRS) {
    for (const file of sources(dir)) {
      const rel = file
        .slice(components.length + 1)
        .split('\\')
        .join('/')
      if (DEFINITIONS.includes(rel)) continue
      const n = count(readFileSync(file, 'utf8'))
      if (n > 0) found[rel] = n
    }
  }
  return found
}

describe('no notice is placed between controls', () => {
  const found = uses()

  it('has no in-flow notice outside the known list', () => {
    const fresh = Object.keys(found).filter((file) => !(file in KNOWN))
    expect(
      fresh,
      `in-flow notice in a new place: ${fresh.join(', ')}. Use a StatusLine, a fixed slot on the control, or a NoticeLayer (studio/RailSlots.tsx says why).`
    ).toEqual([])
  })

  it('no known file has grown another one', () => {
    for (const [file, { count }] of Object.entries(KNOWN)) {
      expect(found[file] ?? 0, `${file} has more in-flow notices than it did`).toBeLessThanOrEqual(
        count
      )
    }
  })

  it('the list is kept honest: a file that is clean is taken off it', () => {
    const stale = Object.entries(KNOWN)
      .filter(([file, { count }]) => (found[file] ?? 0) < count)
      .map(([file]) => file)
    expect(stale, `clean now — lower or remove in KNOWN: ${stale.join(', ')}`).toEqual([])
  })

  it('every entry says why it is there', () => {
    for (const [file, { why }] of Object.entries(KNOWN)) {
      expect(why.length, `${file} needs a reason`).toBeGreaterThan(20)
    }
  })

  it('counts a use and skips a mention (the scanner itself)', () => {
    expect(count('// the notice() fragment\nconst a = 1')).toBe(0)
    expect(count('/* <StudioNotice> */ const a = 1')).toBe(0)
    expect(count('const u = "https://x.test/a" // notice(')).toBe(0)
    expect(count('style={notice("warn")}')).toBe(1)
    expect(count('<StudioNotice tone="warn" />')).toBe(1)
    // spread into a larger style — how most of the studio writes it
    expect(count('style={{ ...notice("danger"), gap: 10 }}')).toBe(1)
    // imported under another name
    expect(
      count('import { notice as noticeStyle } from "x"\nconst s = { ...noticeStyle("warn") }')
    ).toBe(1)
    // a method named notice on something else is not the fragment
    expect(count('logger.notice("x")')).toBe(0)
    expect(count('this.log().notice("x")')).toBe(0)
  })
})
