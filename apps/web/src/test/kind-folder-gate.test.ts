/**
 * The kind-folder gates (practice-kinds plan of record §4 K4, S1, S9).
 *
 * 1. **A kind's folder is its own.** No file outside `parts/<kind>/` imports
 *    from it, but the registries and the exemptions listed below, each with
 *    its reason and the phase that removes it. The gate asserts every
 *    exemption still imports the folder, so the list only shrinks and a new
 *    one is a visible diff.
 * 2. **A kind's server half is safe to load anywhere.** `parts/<kind>/server.ts`
 *    reaches no `.tsx` and nothing under `src/db/` at runtime (type-only
 *    imports are erased): the seed-bundle hazard and the client-bundle hazard.
 * 3. **The planner registry is server-side** (K6a-2): only
 *    `generateSessionPlan`'s module, `plan/offers.ts` (which the `/offers`
 *    route and MCP call) and the dev route import it at runtime, and no
 *    `'use client'` module reaches it, a kind's `planner.ts` or `plan.ts`
 *    through any chain of runtime imports. Server by convention, not by
 *    `import 'server-only'` (§8 A31 (2)): the package is not installed, and
 *    the unit tests load `session-planner.ts` under plain Node. The registry
 *    reaches neither `session-planner.ts` (no cycle) nor anything the seed
 *    script cannot load. Its checkers are tested on planted sources.
 *
 * An exemption marked `typeOnly` may import its modules only with
 * `import type` (erased at runtime).
 *
 * Tests, stories and test fixtures are out of scope: they reach into a kind
 * by design.
 */

import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const SRC = path.resolve(__dirname, '..')
const PARTS = 'lib/curriculum/parts'
/**
 * Folders of `parts/` that are not kinds: `soroban` is the leaf Times tables,
 * Multiply and Divide share (multiply-divide D13), imported by kinds, never
 * importing one
 */
const NOT_KINDS = new Set(['cursor', '__tests__', 'soroban'])
/** The registries: the one place a kind is named (`registry.ts`; K5 adds the browser one, K6a the planner one) */
const REGISTRIES = new Set([
  `${PARTS}/registry.ts`,
  `${PARTS}/browser-registry.ts`,
  `${PARTS}/planner-registry.ts`,
])
const PLANNER_REGISTRY = `${PARTS}/planner-registry.ts`
/** Who may import the planner registry (K6a) */
const PLANNER_IMPORTERS = [
  /^lib\/curriculum\/session-planner\.ts$/,
  /^lib\/curriculum\/plan\/offers\.ts$/,
  /^app\/api\/debug\/practice-session\/route\.ts$/,
]

/**
 * Files outside a kind's folder that import it today: each with the folder
 * modules it may import (by `src`-relative path, no extension) and why, and
 * when it stops (§8 A16). An exempt file that imports any other folder module
 * fails the gate, as does an exemption whose import is gone.
 */
const A = `${PARTS}/arithmetic`
const FOLDER_EXEMPT: Record<string, { modules: string[]; why: string; typeOnly?: true }> = {
  [`${PARTS}/legacy-wire.ts`]: {
    modules: [`${A}/legacy-wire`],
    why: "the legacy wire's seam: record/record_redo bodies are arithmetic's (retired by an owner decision, K14)",
  },
  'db/schema/session-plan-normalize.ts': {
    modules: [`${A}/server`, `${A}/state`],
    why: "the normalizer derives old rows' envelopes with arithmetic's state and evidence (pre-K1 rows, K14)",
  },
  'db/schema/session-plan-helpers.ts': {
    modules: [`${A}/state`, `${A}/config/complexity-budgets`, `${A}/config/slot-distribution`],
    why: "arithmetic's part state of a stored plan (K5 readers); DEFAULT_PLAN_CONFIG carries arithmetic's planning tables (K6a-2 moved them; the plan config splits when a second kind plans)",
  },
  // Arithmetic's planning tables (K6a-2 moved them from lib/curriculum/config/, R7)
  'db/schema/session-plans.ts': {
    modules: [`${A}/config/term-count-scaling`],
    why: "a stored slot's term-count explanation is arithmetic's type (type only; K6a-2)",
    typeOnly: true,
  },
  'lib/curriculum/comfort-level.ts': {
    modules: [`${A}/config/term-count-scaling`],
    why: "the comfort level explains arithmetic's term counts (type only; K6a-2)",
    typeOnly: true,
  },
  'utils/skillComplexity.ts': {
    modules: [`${A}/config/complexity-budgets`],
    why: "the skill-cost calculator's default budgets are arithmetic's (K6a-2)",
  },
  'app/admin/practice-config/PracticeConfigClient.tsx': {
    modules: [`${A}/config/term-count-scaling`],
    why: "the admin page tunes arithmetic's term-count scaling (K6a-2; no phase removes it)",
  },
  'app/api/settings/practice-config/route.ts': {
    modules: [`${A}/config/term-count-scaling`],
    why: "the admin route validates arithmetic's term-count scaling (K6a-2; no phase removes it)",
  },
  'hooks/usePracticeConfig.ts': {
    modules: [`${A}/config/term-count-scaling`],
    why: "the admin config hook's type is arithmetic's term-count scaling (type only; K6a-2)",
    typeOnly: true,
  },
  'components/practice/StartPracticeModalContext.tsx': {
    modules: [`${A}/config/term-count-scaling`],
    why: "the start screen's term-count range for arithmetic's estimate (K6a-2, K6b; arithmetic's max-terms selector moved into its folder)",
  },
  'constants/practiceTypes.ts': {
    modules: [`${A}/presentations`],
    why: "K3's view over arithmetic's presentations (K6a's composer)",
  },
  'app/api/classrooms/[classroomId]/presence/active-sessions/route.ts': {
    modules: [`${A}/session-view`],
    why: "the presence list's slot index (K5's observer view)",
  },
  'app/api/curriculum/[playerId]/sessions/plans/[planId]/route.ts': {
    modules: [`${A}/session-view`],
    why: "the plan route's slot index in its broadcast and trace (K5's observer view)",
  },
  'app/practice/[studentId]/PracticeClient.tsx': {
    modules: [`${A}/session-view`],
    why: "arithmetic's session view (K5, the shell)",
  },
  'components/practice/AnnotatedProblem.tsx': {
    modules: [`${A}/browser/LinearProblem`],
    why: "arithmetic's equation view in the history card (K5a-2 moved it; K5b's TryCard makes this arithmetic's card body)",
  },

  'components/practice/PlanReview.tsx': {
    modules: [`${A}/result-view`],
    why: "arithmetic's slots for the plan review (K5)",
  },

  'app/api/debug/practice-session/route.ts': {
    modules: [
      `${A}/presentations/flash-anzan/dials`,
      `${A}/presentations/flash-anzan/levels`,
      `${A}/presentations/listening/levels`,
      `${A}/presentations/listening/planner`,
    ],
    why: "the debug route (an admin's, in production too) builds a Listening part at a chosen level, past the standing gate, for e2e and photos, and checks a seeded session's level against its ladder (K10); it seeds a Flash session's run on the dials, for e2e and photos (A47)",
  },

  'components/vision/ProblemVideoPlayer.tsx': {
    modules: [`${A}/browser/VerticalProblem`],
    why: 'the problem drawn over a vision replay (K5a-2 moved it; K5b reads answerText)',
  },
  // A shared view (§8 A20): marketing pages draw arithmetic's VerticalProblem.
  // No phase removes these; they stay until the owner decides where it lives.
  'components/blog/heroes/BlameDistributionHero.tsx': {
    modules: [`${A}/browser/VerticalProblem`],
    why: "a blog hero draws arithmetic's problem (shared view, A20; no phase removes it)",
  },
  'components/blog/heroes/VisionBeforeAfter.tsx': {
    modules: [`${A}/browser/VerticalProblem`],
    why: "a blog hero draws arithmetic's problem (shared view, A20; no phase removes it)",
  },
  'components/page-spots/PracticeShowcase.tsx': {
    modules: [`${A}/browser/VerticalProblem`],
    why: "a landing-page spot draws arithmetic's problem (shared view, A20; no phase removes it)",
  },
}

/**
 * A file's second exemption, for a second folder and its own reason: the
 * gate allows and checks it as it does the file's first
 */
const FOLDER_EXEMPT_ALSO: Record<string, { modules: string[]; why: string }> = {
  'app/api/debug/practice-session/route.ts': {
    modules: [
      // One module a line: each kind adds its own
      `${PARTS}/arithmetic/planner`,
      `${PARTS}/counting-by/planner`,
      `${PARTS}/times-tables/planner`,
      `${PARTS}/multiply/planner`,
      `${PARTS}/divide/planner`,
    ],
    why: "the debug route builds a kind's part at a chosen level, past the standing gate and the flag, for e2e and photos, through that kind's planner's own build",
  },
}

/** The folder modules a file may import: its exemption's and its second's */
const exemptModules = (file: string): string[] => [
  ...(FOLDER_EXEMPT[file]?.modules ?? []),
  ...(FOLDER_EXEMPT_ALSO[file]?.modules ?? []),
]

// ============================================================================
// Reading imports
// ============================================================================

interface ImportRef {
  spec: string
  /** Erased at compile time: `import type`, every name `type`, or `export type … from` */
  typeOnly: boolean
  line: number
}

/** Every module a source file names: static imports and re-exports, `import()`, `require()`. */
function importsOf(fileName: string, source: string): ImportRef[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true)
  const out: ImportRef[] = []
  const lineOf = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause
      const named = clause?.namedBindings
      const allNamedTypes =
        !!named &&
        ts.isNamedImports(named) &&
        named.elements.length > 0 &&
        named.elements.every((e) => e.isTypeOnly)
      const typeOnly = !!clause && (clause.isTypeOnly || (!clause.name && allNamedTypes))
      out.push({ spec: node.moduleSpecifier.text, typeOnly, line: lineOf(node) })
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const clause = node.exportClause
      const allTypes =
        !!clause &&
        ts.isNamedExports(clause) &&
        clause.elements.length > 0 &&
        clause.elements.every((e) => e.isTypeOnly)
      out.push({
        spec: node.moduleSpecifier.text,
        typeOnly: node.isTypeOnly || allTypes,
        line: lineOf(node),
      })
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      out.push({ spec: node.arguments[0].text, typeOnly: false, line: lineOf(node) })
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

/** The `src`-relative path a specifier names (unresolved), or null for a package. */
function targetOf(fromRelative: string, spec: string): string | null {
  if (spec.startsWith('@/')) return spec.slice(2)
  if (spec.startsWith('.')) {
    return path.posix.normalize(path.posix.join(path.posix.dirname(fromRelative), spec))
  }
  return null
}

/** The file a `src`-relative target resolves to, or null. */
function resolveFile(target: string): string | null {
  const candidates = [
    target,
    `${target}.ts`,
    `${target}.tsx`,
    `${target}/index.ts`,
    `${target}/index.tsx`,
  ]
  for (const c of candidates) {
    const full = path.join(SRC, c)
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return c
  }
  return null
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue
      sourceFiles(full, out)
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      out.push(full)
    }
  }
  return out
}

const rel = (full: string) => path.relative(SRC, full).split(path.sep).join('/')
const isTestFile = (relative: string) =>
  relative.startsWith('test/') ||
  /(^|\/)__tests__\//.test(relative) ||
  /\.(test|spec|stories)\.tsx?$/.test(relative)

const read = (relative: string) => fs.readFileSync(path.join(SRC, relative), 'utf8')

function kindFolders(): string[] {
  return fs
    .readdirSync(path.join(SRC, PARTS), { withFileTypes: true })
    .filter((d) => d.isDirectory() && !NOT_KINDS.has(d.name))
    .map((d) => `${PARTS}/${d.name}`)
}

// ============================================================================
// The checks, as functions of sources (so a planted source can fail them)
// ============================================================================

/** The imports of `relative` into a kind folder it is not in, as `line:spec`. */
function folderReach(relative: string, source: string, kinds: string[]): string[] {
  return folderImports(relative, source, kinds).map(({ spec, line }) => `${line}:${spec}`)
}

/** The same imports with the module each names (`src`-relative, no extension). */
function folderImports(relative: string, source: string, kinds: string[]) {
  return importsOf(relative, source)
    .map((i) => ({ ...i, target: targetOf(relative, i.spec) }))
    .filter(
      (i): i is typeof i & { target: string } =>
        i.target !== null &&
        kinds.some(
          (dir) =>
            (i.target === dir || i.target!.startsWith(`${dir}/`)) && !relative.startsWith(`${dir}/`)
        )
    )
    .map((i) => ({ ...i, target: i.target.replace(/\.tsx?$/, '').replace(/\/index$/, '') }))
}

/**
 * What a server half reaches at runtime that it must not: a `.tsx`, or a
 * module under `src/db/`. Follows runtime imports (type-only ones are
 * erased) through `src`; `read` supplies sources so a test can plant one.
 */
function serverHazards(
  entry: string,
  readSource: (relative: string) => string,
  resolve: (target: string) => string | null = resolveFile
): string[] {
  const hazards: string[] = []
  const seen = new Set<string>()
  const walk = (file: string, via: string[]) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const { spec, typeOnly } of importsOf(file, readSource(file))) {
      if (typeOnly) continue
      const target = targetOf(file, spec)
      if (target === null) continue
      const trail = [...via, spec].join(' -> ')
      if (target === 'db' || target.startsWith('db/')) {
        hazards.push(`@/db: ${trail}`)
        continue
      }
      const resolved = resolve(target)
      if (resolved === null) continue
      if (resolved.endsWith('.tsx')) {
        hazards.push(`.tsx: ${trail}`)
        continue
      }
      walk(resolved, [...via, spec])
    }
  }
  walk(entry, [entry])
  return hazards
}

/** What the planner-registry gate finds wrong in a set of sources. */
function plannerRegistryProblems(sources: Record<string, string>): string[] {
  const problems: string[] = []
  for (const [relative, source] of Object.entries(sources)) {
    if (relative === PLANNER_REGISTRY || isTestFile(relative)) continue
    const reaches = importsOf(relative, source).some(({ spec, typeOnly }) => {
      if (typeOnly) return false
      const target = targetOf(relative, spec)
      return target !== null && resolvesTo(target, PLANNER_REGISTRY)
    })
    if (reaches && !PLANNER_IMPORTERS.some((re) => re.test(relative))) {
      problems.push(`${relative}: imports the planner registry`)
    }
  }
  return problems
}

const resolvesTo = (target: string, file: string) =>
  target === file || `${target}.ts` === file || `${target}.tsx` === file

/** The planner side no browser module may reach: the registry, a kind's planner and plan. */
const isPlannerSide = (file: string) =>
  file === PLANNER_REGISTRY || new RegExp(`^${PARTS}/[^/]+/(planner|plan)\\.ts$`).test(file)

const directiveOf = (source: string) =>
  /^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/))*\s*['"](use client|use server)['"]/.exec(source)?.[1]

/**
 * Every runtime chain from a `'use client'` module to the planner side,
 * one per client module (its first), as `client -> spec -> …`. Follows
 * runtime imports only (type-only ones are erased) through `src`, as
 * `serverHazards` does; a `'use server'` module is a boundary (the client
 * gets a reference, not the module). `files` lists the modules to start
 * from; `read` and `resolve` supply sources so a test can plant one.
 */
function clientPlannerReach(
  files: readonly string[],
  readSource: (relative: string) => string,
  resolve: (target: string) => string | null = resolveFile
): string[] {
  /** file → the first chain from it to the planner side, or null (memoized) */
  const reach = new Map<string, string[] | null>()
  const onStack = new Set<string>()
  const chainFrom = (file: string): string[] | null => {
    if (reach.has(file)) return reach.get(file)!
    if (onStack.has(file)) return null
    onStack.add(file)
    let found: string[] | null = null
    for (const { spec, typeOnly } of importsOf(file, readSource(file))) {
      if (typeOnly) continue
      const target = targetOf(file, spec)
      if (target === null) continue
      const resolved = resolve(target)
      if (resolved === null) continue
      if (isPlannerSide(resolved)) {
        found = [spec]
        break
      }
      if (directiveOf(readSource(resolved)) === 'use server') continue
      const rest = chainFrom(resolved)
      if (rest) {
        found = [spec, ...rest]
        break
      }
    }
    onStack.delete(file)
    reach.set(file, found)
    return found
  }
  const problems: string[] = []
  for (const file of files) {
    if (isTestFile(file) || directiveOf(readSource(file)) !== 'use client') continue
    const chain = chainFrom(file)
    if (chain) problems.push([file, ...chain].join(' -> '))
  }
  return problems
}

/** Runtime imports of an exemption marked `typeOnly` into its modules, as `file line:spec`. */
function typeOnlyBreaches(relative: string, source: string, kinds: string[]): string[] {
  if (!FOLDER_EXEMPT[relative]?.typeOnly) return []
  return folderImports(relative, source, kinds)
    .filter((i) => !i.typeOnly)
    .map((i) => `${relative} ${i.line}:${i.spec}`)
}

// ============================================================================
// The gates
// ============================================================================

describe('kind-folder gate: a kind folder is imported only by the registries and listed exemptions', () => {
  it('fails on a planted import (relative and aliased, static and dynamic)', () => {
    const kinds = [`${PARTS}/arithmetic`]
    const planted = [
      "import { x } from '@/lib/curriculum/parts/arithmetic/state'",
      "import type { Y } from '../lib/curriculum/parts/arithmetic/session-view'",
      "const m = await import('@/lib/curriculum/parts/arithmetic')",
      "export { z } from '@/lib/curriculum/parts/arithmetic/server'",
      "import { k } from '@/lib/curriculum/parts/kind'",
      "import { c } from '@/lib/curriculum/parts/cursor/retry-rounds'",
    ].join('\n')
    expect(folderReach('hooks/planted.ts', planted, kinds)).toEqual([
      '1:@/lib/curriculum/parts/arithmetic/state',
      '2:../lib/curriculum/parts/arithmetic/session-view',
      '3:@/lib/curriculum/parts/arithmetic',
      '4:@/lib/curriculum/parts/arithmetic/server',
    ])
    // Inside the folder, the folder is its own
    expect(
      folderReach(`${PARTS}/arithmetic/browser.tsx`, "import { a } from './state'", kinds)
    ).toEqual([])
  })

  it('fails on a runtime import from an exemption marked type only', () => {
    const kinds = [`${PARTS}/arithmetic`]
    const runtime =
      "import { parseTermCountScaling } from '@/lib/curriculum/parts/arithmetic/config/term-count-scaling'"
    expect(typeOnlyBreaches('hooks/usePracticeConfig.ts', runtime, kinds)).toEqual([
      'hooks/usePracticeConfig.ts 1:@/lib/curriculum/parts/arithmetic/config/term-count-scaling',
    ])
    expect(
      typeOnlyBreaches(
        'hooks/usePracticeConfig.ts',
        runtime.replace('import {', 'import type {'),
        kinds
      )
    ).toEqual([])
    // An exemption not marked type only may import at runtime
    expect(
      typeOnlyBreaches(
        'utils/skillComplexity.ts',
        "import { X } from '@/lib/curriculum/parts/arithmetic/config/complexity-budgets'",
        kinds
      )
    ).toEqual([])
  })

  it('no production file reaches into a kind folder but the registries and the exemptions', () => {
    const kinds = kindFolders()
    expect(kinds).toContain(`${PARTS}/arithmetic`)
    const offenders: string[] = []
    const imported = new Map<string, Set<string>>()
    let scanned = 0
    for (const full of sourceFiles(SRC)) {
      const relative = rel(full)
      if (isTestFile(relative)) continue
      scanned++
      const hits = folderImports(relative, read(relative), kinds)
      if (hits.length === 0 || REGISTRIES.has(relative)) continue
      imported.set(relative, new Set(hits.map((h) => h.target)))
      const allowed = exemptModules(relative)
      for (const hit of hits) {
        if (!allowed.includes(hit.target)) offenders.push(`${relative} ${hit.line}:${hit.spec}`)
      }
    }
    expect(scanned).toBeGreaterThan(500)
    expect(offenders).toEqual([])
    // An exemption marked type only imports its modules with `import type`
    const breaches = Object.keys(FOLDER_EXEMPT).flatMap((file) =>
      typeOnlyBreaches(file, read(file), kinds)
    )
    expect(breaches).toEqual([])
    expect(Object.values(FOLDER_EXEMPT).filter((e) => e.typeOnly)).toHaveLength(3)
    // Each exemption still imports each module it names: a fixed import leaves the list
    const stale = [...Object.keys(FOLDER_EXEMPT), ...Object.keys(FOLDER_EXEMPT_ALSO)].flatMap(
      (file) =>
        exemptModules(file)
          .filter((m) => !imported.get(file)?.has(m))
          .map((m) => `${file} -> ${m}`)
    )
    expect(stale).toEqual([])
    // 13, and the seven readers of arithmetic's planning tables (K6a-2 moved
    // them, R7; K6b moved the max-terms selector into arithmetic's folder);
    // K6a-1's two standing readers now go through the planner registry
    expect(Object.keys(FOLDER_EXEMPT)).toHaveLength(21)
    // A walk of the whole tree: over a second on a laptop, several under CI's coverage run
  }, 60_000)
})

describe('server-half gate: parts/<kind>/server.ts reaches no .tsx and nothing in @/db at runtime', () => {
  it('fails on a planted runtime import, and not on a type-only one', () => {
    const sources: Record<string, string> = {
      'lib/curriculum/parts/planted/server.ts': [
        "import type { SessionPlan } from '@/db/schema/session-plans'",
        "import { type A, type B } from '@/db/schema'",
        "import { helper } from './helper'",
      ].join('\n'),
      'lib/curriculum/parts/planted/helper.ts': [
        "import { db } from '@/db'",
        "import { View } from './view'",
      ].join('\n'),
    }
    const hazards = serverHazards(
      'lib/curriculum/parts/planted/server.ts',
      (r) => sources[r] ?? read(r),
      (target) => (`${target}.ts` in sources ? `${target}.ts` : resolveFile(target))
    )
    expect(hazards).toEqual(['@/db: lib/curriculum/parts/planted/server.ts -> ./helper -> @/db'])
    // A .tsx reached at runtime (arithmetic's own browser.tsx stands in)
    expect(
      serverHazards(`${PARTS}/arithmetic/planted-server.ts`, (r) =>
        r === `${PARTS}/arithmetic/planted-server.ts` ? "import { x } from './browser'" : read(r)
      )
    ).toEqual([`.tsx: ${PARTS}/arithmetic/planted-server.ts -> ./browser`])
  })

  it('every kind server half is clean', () => {
    const servers = kindFolders()
      .map((dir) => `${dir}/server.ts`)
      .filter((f) => fs.existsSync(path.join(SRC, f)))
    expect(servers).toContain(`${PARTS}/arithmetic/server.ts`)
    for (const server of servers) {
      expect(serverHazards(server, read), server).toEqual([])
    }
  })
})

describe('the shared soroban leaf (multiply-divide D13, T15)', () => {
  const SOROBAN = `${PARTS}/soroban`
  const modules = () =>
    fs
      .readdirSync(path.join(SRC, SOROBAN))
      .filter((f) => /\.ts$/.test(f))
      .map((f) => `${SOROBAN}/${f}`)

  it('is not a kind, and imports no kind folder', () => {
    expect(kindFolders()).not.toContain(SOROBAN)
    const kinds = kindFolders()
    for (const file of modules()) expect(folderReach(file, read(file), kinds), file).toEqual([])
  })

  it('is safe for a server half: no .tsx and nothing in @/db at runtime', () => {
    expect(modules()).toContain(`${SOROBAN}/steps.ts`)
    for (const file of modules()) expect(serverHazards(file, read), file).toEqual([])
  })

  it('the item clock lives in the session components, not in a kind folder', () => {
    expect(fs.existsSync(path.join(SRC, 'components/practice/session/useItemClock.ts'))).toBe(true)
    expect(fs.existsSync(path.join(SRC, `${PARTS}/friends/browser/useItemClock.ts`))).toBe(false)
  })
})

describe('planner-registry gate (K6a): imported by three modules', () => {
  const PLANTED_REGISTRY = 'export const planners = new Map()'

  it('fails on a planted importer, and not on a type-only one', () => {
    expect(
      plannerRegistryProblems({
        [PLANNER_REGISTRY]: PLANTED_REGISTRY,
        [`${PARTS}/arithmetic/planner.ts`]: 'export const plan = () => []',
        'lib/curriculum/session-planner.ts': "import { planners } from './parts/planner-registry'",
        'lib/curriculum/plan/offers.ts': "import { planners } from '../parts/planner-registry'",
        'app/api/debug/practice-session/route.ts':
          "import { planners } from '@/lib/curriculum/parts/planner-registry'",
        'components/practice/Planted.tsx':
          "import { planners } from '@/lib/curriculum/parts/planner-registry'",
        'hooks/typesOnly.ts':
          "import type { Planner } from '@/lib/curriculum/parts/planner-registry'",
      })
    ).toEqual(['components/practice/Planted.tsx: imports the planner registry'])
  })

  it('holds for the tree', () => {
    expect(fs.existsSync(path.join(SRC, PLANNER_REGISTRY))).toBe(true)
    const sources: Record<string, string> = {}
    for (const full of sourceFiles(SRC)) sources[rel(full)] = fs.readFileSync(full, 'utf8')
    expect(plannerRegistryProblems(sources)).toEqual([])
  }, 60_000)

  it("fails on a 'use client' module that reaches the planner side through any chain", () => {
    const planted = (extra: Record<string, string>) => {
      const read2 = (r: string) => extra[r] ?? read(r)
      const resolve2 = (target: string) =>
        [target, `${target}.ts`, `${target}.tsx`].find((c) => c in extra) ?? resolveFile(target)
      return clientPlannerReach(Object.keys(extra), read2, resolve2)
    }
    // arithmetic's browser half importing its planner
    const browser = `${PARTS}/arithmetic/browser.tsx`
    expect(
      planted({ [browser]: `${read(browser)}\nimport { arithmeticPlanner } from './planner'\n` })
    ).toEqual([`${browser} -> ./planner`])
    // a client file with a value import of an error class from the host
    expect(
      planted({
        'components/practice/PlantedError.tsx': [
          "'use client'",
          "import { ActiveSessionExistsError } from '@/lib/curriculum/session-planner'",
        ].join('\n'),
      })
    ).toEqual([
      'components/practice/PlantedError.tsx -> @/lib/curriculum/session-planner -> ./parts/planner-registry',
    ])
    // ... and not for its type, a leaf's error, a plan.ts by way of a server action, or a non-client file
    expect(
      planted({
        'components/practice/PlantedType.tsx': [
          "'use client'",
          "import type { SessionPlanProgressEvent } from '@/lib/curriculum/session-planner'",
          "import { NoSkillsEnabledError } from '@/lib/curriculum/plan/errors'",
          "import { act } from './planted-action'",
        ].join('\n'),
        'components/practice/planted-action.ts': [
          "'use server'",
          "import { buildSessionPartAsync } from '@/lib/curriculum/parts/arithmetic/plan'",
        ].join('\n'),
        'hooks/plantedServer.ts':
          "import { partPlanners } from '@/lib/curriculum/parts/planner-registry'",
      })
    ).toEqual([])
  })

  it("no 'use client' module reaches the planner side", () => {
    const files = sourceFiles(SRC).map(rel)
    expect(
      files.filter((f) => !isTestFile(f) && directiveOf(read(f)) === 'use client').length
    ).toBeGreaterThan(500)
    expect(clientPlannerReach(files, read)).toEqual([])
  }, 60_000)

  it('the registry reaches neither the host (no cycle) nor a module the seed script cannot load', () => {
    const reached = new Set<string>()
    const walk = (file: string) => {
      if (reached.has(file)) return
      reached.add(file)
      for (const { spec, typeOnly } of importsOf(file, read(file))) {
        const target = typeOnly ? null : targetOf(file, spec)
        const resolved = target === null ? null : resolveFile(target)
        if (resolved) walk(resolved)
      }
    }
    walk(PLANNER_REGISTRY)
    expect(reached).toContain(`${PARTS}/arithmetic/planner.ts`)
    expect(reached).not.toContain('lib/curriculum/session-planner.ts')
    expect([...reached].filter((f) => f.endsWith('.tsx'))).toEqual([])
  })
})
