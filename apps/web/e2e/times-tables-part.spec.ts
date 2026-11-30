/**
 * Times tables (multiply-divide T19) in a real session, from the debug
 * preset at level 6 (5 s a line): one line right, one wrong and fixed in
 * the retry round, one left to run out of time. The server judges every try
 * (a timeout wrong, stored `timeout` with no answer) and stores the part's
 * level and clock on each; the summary names the part "Times tables" (not
 * Friends, whose presentation id it shares) and draws its cards.
 *
 * Turns `practice_kinds.times_tables` on for the run and puts it back after.
 * With TT_SHOTS_DIR set, a second test saves the item at 390 and 1180 wide
 * as `6-times-tables-<width>.png`, beside the concept picture's name.
 *
 *   PORT=3036 ~/.local/bin/agent-ops run -- npx playwright test e2e/times-tables-part.spec.ts --reporter=line
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

const FLAG = 'practice_kinds.times_tables'
const SHOTS = process.env.TT_SHOTS_DIR

interface TimesTablesItem {
  itemId: string
  a: number
  b: number
}
interface Part {
  kind?: string
  presentation?: string
  content?: { level: number; items: TimesTablesItem[] }
}
interface Result {
  partNumber: number
  itemId?: string
  isCorrect: boolean
  studentAnswer: number
  kind?: 'first' | 'retry' | 'do_over'
  outcome?: string
  answer?: unknown
  evidence?: unknown
  payload?: {
    kind?: string
    level?: number
    limitMs?: number | null
    item?: { a: number; b: number }
  }
}
interface Plan {
  id: string
  status: string
  parts: Part[]
  results: Result[]
}

let flagBefore = { exists: false, enabled: false }

async function setFlag(request: APIRequestContext, enabled: boolean) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === FLAG)
  if (existing) {
    const r = await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled } })
    expect(r.ok(), await r.text()).toBeTruthy()
  } else {
    const r = await request.post('/api/admin/feature-flags', { data: { key: FLAG, enabled } })
    expect(r.ok(), await r.text()).toBeTruthy()
  }
  return existing ? { exists: true, enabled: existing.enabled } : { exists: false, enabled: false }
}

/** Puts the flag back as it was: off when no row was there (none is left enabled) */
async function restoreFlag(request: APIRequestContext) {
  const r = await request.patch(`/api/admin/feature-flags/${FLAG}`, {
    data: { enabled: flagBefore.enabled },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
}

async function getPlan(request: APIRequestContext, playerId: string, planId: string) {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()).plan as Plan
}

const session = (page: Page) =>
  page.locator('[data-component="active-session"][data-kind="times_tables"]')

/** Waits for the next line to listen, then returns its item id and answer (its clock runs) */
async function nextLine(page: Page) {
  const s = session(page)
  await expect(s).toHaveAttribute('data-listening', 'true', { timeout: 20000 })
  await expect(s.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  const item = s.locator('[data-element="problem-container"]')
  const itemId = (await item.getAttribute('data-item-id')) ?? ''
  const answer = Number(await item.getAttribute('data-correct-answer'))
  return { itemId, answer }
}

type Ids = { playerId: string; planId: string }

/** Waits for the server to store exactly one more try than `before` */
async function stored(request: APIRequestContext, ids: Ids, before: number) {
  await expect
    .poll(async () => (await getPlan(request, ids.playerId, ids.planId)).results.length, {
      timeout: 15000,
    })
    .toBe(before + 1)
}

/** Types the number into the box, sends it with Enter, and waits for its try to be stored */
async function typeAnswer(page: Page, request: APIRequestContext, ids: Ids, answer: number) {
  const before = (await getPlan(request, ids.playerId, ids.planId)).results.length
  for (const digit of String(answer)) await page.keyboard.press(digit)
  await page.keyboard.press('Enter')
  await stored(request, ids, before)
}

test.describe('Times tables in a session (multiply-divide T19)', () => {
  test.setTimeout(150_000)
  test.beforeAll(async ({ request }) => {
    flagBefore = await setFlag(request, true)
  })
  test.afterAll(async ({ request }) => {
    await restoreFlag(request)
  })

  test('level 6: right, wrong fixed, a timeout → summary', async ({ page, request }) => {
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'times-tables', level: 6, items: 3 },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, sessionId, redirectUrl } = await created.json()
    const ids = { playerId, planId: sessionId as string }
    try {
      const plan = await getPlan(request, playerId, sessionId)
      expect(plan.parts.map((p) => [p.kind, p.presentation])).toEqual([
        ['times_tables', 'quickfire'],
      ])
      expect(plan.parts[0].content?.level).toBe(6)
      const items = plan.parts[0].content?.items ?? []
      expect(items).toHaveLength(3)
      const byId = new Map(items.map((i) => [i.itemId, i]))

      await page.goto(redirectUrl)
      await page.waitForLoadState('networkidle')
      await expect(session(page)).toHaveAttribute('data-level', '6', { timeout: 20000 })
      await expect(session(page).locator('[data-element="times-tables-clock"]')).toBeVisible()

      // 1: right
      const one = await nextLine(page)
      const line = session(page).locator('[data-element="times-tables-line"]').first()
      await expect(line).toHaveAttribute('data-a', String(byId.get(one.itemId)?.a))
      await expect(line).toHaveAttribute('data-b', String(byId.get(one.itemId)?.b))
      await typeAnswer(page, request, ids, one.answer)
      // 2: wrong (one more)
      const two = await nextLine(page)
      await typeAnswer(page, request, ids, two.answer + 1)
      await expect(page.getByText('Not quite.').first()).toBeVisible({ timeout: 5000 })
      // 3: left alone for its 5 s
      const three = await nextLine(page)
      const before = (await getPlan(request, playerId, sessionId)).results.length
      await stored(request, ids, before)
      await expect(page.getByText("Time's up.").first()).toBeVisible({ timeout: 5000 })

      // The retry round: 2 and 3 again, both right now
      await expect(page.locator('[data-element="retry-indicator"]')).toBeVisible({
        timeout: 20000,
      })
      const retried: string[] = []
      for (let i = 0; i < 2; i++) {
        const again = await nextLine(page)
        retried.push(again.itemId)
        await typeAnswer(page, request, ids, again.answer)
      }
      expect(new Set(retried)).toEqual(new Set([two.itemId, three.itemId]))

      const summary = page.locator('[data-component="practice-summary-page"]')
      await expect(summary).toBeVisible({ timeout: 30_000 })

      const server = await getPlan(request, playerId, sessionId)
      expect(server.status).toBe('completed')
      const tries = server.results
      expect(tries).toHaveLength(5)
      for (const t of tries) {
        const item = byId.get(t.itemId ?? '')
        expect(item).toBeDefined()
        expect(t.payload).toMatchObject({
          kind: 'times_tables',
          level: 6,
          limitMs: 5000,
          item: { a: item!.a, b: item!.b },
        })
        expect(t.evidence ?? null).toBeNull()
        // The server's verdict: right only for the product
        expect(t.isCorrect).toBe(t.outcome !== 'timeout' && t.studentAnswer === item!.a * item!.b)
      }
      expect(tries.map((t) => [t.itemId, t.kind, t.outcome, t.isCorrect])).toEqual([
        [one.itemId, 'first', 'answered', true],
        [two.itemId, 'first', 'answered', false],
        [three.itemId, 'first', 'timeout', false],
        [retried[0], 'retry', 'answered', true],
        [retried[1], 'retry', 'answered', true],
      ])
      expect(tries[2].answer ?? null).toBeNull()

      // The part's line in the report, and on the summary
      const report = await request.get(
        `/api/curriculum/${playerId}/sessions/plans/${sessionId}/report`
      )
      expect(report.ok()).toBeTruthy()
      const { parts } = (await report.json()).report as { parts: Record<string, unknown>[] }
      expect(parts[0]).toMatchObject({
        kind: 'times_tables',
        presentation: 'quickfire',
        problems: 3,
        tries: 5,
        firstTryCorrect: 1,
        fixedInRetries: 2,
        unresolved: 0,
      })
      await expect(summary).toContainText('Times tables')
      await expect(summary).not.toContainText('Friends of 5 and 10')
      await expect(summary).toContainText('2 fixed in retries')
      await summary.getByText(/All Session Problems/).click()
      const section = summary.locator('[data-section="part-1"]')
      await expect(section.locator('h3')).toContainText('Times tables')
      await expect(section.locator('[data-component="times-tables-item-card"]')).toHaveCount(3)
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/e2e-summary.png`, fullPage: true })
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })

  test('the item at 390 and 1180 wide (concept 6-times-tables)', async ({ browser, request }) => {
    test.skip(!SHOTS, 'TT_SHOTS_DIR not set')
    for (const [width, height, mobile] of [
      [390, 844, true],
      [1180, 820, false],
    ] as const) {
      const created = await request.post('/api/debug/practice-session', {
        data: { preset: 'times-tables', level: 6, items: 24 },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const { playerId, redirectUrl } = await created.json()
      const context = await browser.newContext({
        viewport: { width, height },
        isMobile: mobile,
        hasTouch: mobile,
        deviceScaleFactor: mobile ? 3 : 1,
        storageState: 'e2e/.auth/admin.json',
      })
      try {
        const page = await context.newPage()
        await page.goto(redirectUrl)
        await page.waitForLoadState('networkidle')
        await nextLine(page)
        await page.screenshot({ path: `${SHOTS}/6-times-tables-${width}.png` })
      } finally {
        await context.close()
        await request.delete(`/api/players/${playerId}`).catch(() => {})
      }
    }
  })
})
