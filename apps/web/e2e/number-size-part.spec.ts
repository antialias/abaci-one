/**
 * Number size (N9.3) in a real session, for a seeded Advanced kid with every
 * answer right (solid skills): the dev preset `number-size` builds an Abacus
 * part at size level 1 with two stretch problems into 3-digit numbers. The
 * kid answers all four; the stored try of each stretch problem carries the
 * server's `payload.size`; the summary's card of a stretch problem shows
 * `Wider` and an ordinary one does not; the start screen afterwards shows
 * Abacus at `LEVEL 1 OF 2` with C86.
 *
 * Turns `practice_kinds.number_size` on for the run (its config with the
 * length rule off, `minTerms: 0`: the seeded history's problems are short)
 * and puts the flag and its config back after.
 *
 * With `NUMBER_SIZE_SHOTS=<dir>` a second test photographs, at 390 and 1180
 * wide: a 3-digit Abacus, Visualize and Linear item, the dock abacus and the
 * help overlay with 3-digit terms and a 4-digit answer, the summary card
 * with `Wider`, and the start screen's panel stretching and not ready. The
 * 390 shots are taken as a phone (touch, a phone's user agent), so the
 * on-screen keypad shows as on a kid's phone.
 *
 *   PORT=3035 npx playwright test e2e/number-size-part.spec.ts --reporter=line
 */
import { createClient } from '@libsql/client'
import { type APIRequestContext, devices, expect, type Page, test } from '@playwright/test'

const FLAG = 'practice_kinds.number_size'
const SHOTS = process.env.NUMBER_SIZE_SHOTS
const C86 =
  'Every fifth problem or so reaches into 3-digit numbers. Nine right out of ten makes that the usual size.'

interface Slot {
  slotId: string
  purpose: string
  stretch?: { digits: number }
  problem: { terms: number[]; answer: number }
}
interface Part {
  presentation?: string
  size?: unknown
  slots: Slot[]
}
interface Result {
  slotId: string
  partNumber: number
  isCorrect: boolean
  kind?: string
  payload?: { kind?: string; size?: { level: number; digits: number } }
}
interface Plan {
  id: string
  status: string
  parts: Part[]
  results: Result[]
}

/** The flag's row as read before the run; null until a read succeeds */
let flagBefore: { enabled: boolean; config: string | null } | null = null

async function setFlag(request: APIRequestContext) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as {
    flags: { key: string; enabled: boolean; config: string | null }[]
  }
  // Migration 0153 seeds the row (off)
  const existing = flags.find((f) => f.key === FLAG)
  expect(existing, `${FLAG} has no row`).toBeTruthy()
  // Kept before the PATCH, so the restore puts back exactly what was read
  flagBefore = { enabled: existing!.enabled, config: existing!.config }
  const r = await request.patch(`/api/admin/feature-flags/${FLAG}`, {
    data: { enabled: true, config: { stretchShare: 0.2, minTerms: 0 } },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
}

/** Puts back what `setFlag` read; nothing when the read never succeeded */
async function restoreFlag(request: APIRequestContext) {
  if (!flagBefore) return
  const r = await request.patch(`/api/admin/feature-flags/${FLAG}`, {
    data: { enabled: flagBefore.enabled, config: flagBefore.config },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
}

/** Seed one ladder student and wait for the task to finish */
async function seedStudent(request: APIRequestContext, profile: string): Promise<string> {
  const seed = await request.post('/api/debug/seed-students', { data: { profiles: [profile] } })
  expect(seed.ok(), await seed.text()).toBeTruthy()
  const { taskId } = await seed.json()
  let playerId = ''
  await expect
    .poll(
      async () => {
        const r = await request.get(`/api/admin/tasks?taskId=${taskId}`)
        const { task } = await r.json()
        for (const e of task.events) {
          if (e.eventType !== 'student_completed') continue
          const payload = typeof e.payload === 'string' ? JSON.parse(e.payload) : e.payload
          playerId = payload.playerId
        }
        return task.status
      },
      { timeout: 120_000 }
    )
    .toBe('completed')
  expect(playerId).not.toBe('')
  return playerId
}

/** Every answer in the student's completed sessions right (as flash-part's): its skills solid */
async function answerEverythingRight(playerId: string) {
  const db = createClient({ url: 'file:./data/sqlite.db' })
  const sessions = await db.execute({
    sql: "SELECT id, results FROM session_plans WHERE player_id = ? AND status = 'completed'",
    args: [playerId],
  })
  expect(sessions.rows.length).toBeGreaterThan(0)
  for (const row of sessions.rows) {
    const results = (JSON.parse(String(row.results)) as { problem: { answer: number } }[]).map(
      (r) => ({
        ...r,
        isCorrect: true,
        studentAnswer: r.problem.answer,
        answer: r.problem.answer,
        incorrectAttempts: 0,
        hadHelp: false,
        helpTrigger: 'none',
      })
    )
    await db.execute({
      sql: 'UPDATE session_plans SET results = ? WHERE id = ?',
      args: [JSON.stringify(results), row.id],
    })
  }
  db.close()
}

async function getPlan(request: APIRequestContext, playerId: string, planId: string) {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()).plan as Plan
}

async function debugSession(request: APIRequestContext, data: Record<string, unknown>, query = '') {
  const created = await request.post(`/api/debug/practice-session${query}`, { data })
  expect(created.ok(), await created.text()).toBeTruthy()
  return (await created.json()) as { playerId: string; sessionId: string; redirectUrl: string }
}

/** Types the shown arithmetic problem's answer and waits for the server to store the try */
async function answerArithmetic(
  page: Page,
  request: APIRequestContext,
  playerId: string,
  planId: string
) {
  await expect(page.locator('[data-component="active-session"]')).toHaveAttribute(
    'data-phase',
    'inputting',
    { timeout: 20000 }
  )
  const problem = page.locator('[data-component="vertical-problem"][data-status="active"]')
  await expect(problem).toBeVisible({ timeout: 15000 })
  const value = await problem.getAttribute('data-correct-answer')
  if (!value) throw new Error('No data-correct-answer on vertical problem')
  const before = (await getPlan(request, playerId, planId)).results.length
  await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  const cells = problem.locator('[data-element="answer-cell"]')
  await expect(async () => {
    if ((await cells.count()) === 0) await page.keyboard.press(value[0])
    await expect(cells).not.toHaveCount(0, { timeout: 1000 })
  }).toPass({ timeout: 10000 })
  for (const digit of value.slice(1)) await page.keyboard.press(digit)
  if (await problem.isVisible()) await page.keyboard.press('Enter')
  await expect
    .poll(async () => (await getPlan(request, playerId, planId)).results.length, {
      timeout: 15000,
    })
    .toBe(before + 1)
}

/** Answers every problem of the session's one part; the summary shows */
async function playThrough(
  page: Page,
  request: APIRequestContext,
  s: { playerId: string; sessionId: string; redirectUrl: string }
) {
  const plan = await getPlan(request, s.playerId, s.sessionId)
  await page.goto(s.redirectUrl)
  await page.waitForLoadState('networkidle')
  for (let i = 0; i < plan.parts[0].slots.length; i++) {
    await answerArithmetic(page, request, s.playerId, s.sessionId)
  }
  const summary = page.locator('[data-component="practice-summary-page"]')
  await expect(summary).toBeVisible({ timeout: 30_000 })
  return { plan, summary }
}

/** Opens the summary's card of problem `n` */
async function openCard(page: Page, n: number) {
  await page.locator(`[data-element="compact-problem-item"][data-problem-number="${n}"]`).click()
  const popover = page.locator('[data-element="problem-detail-popover"]')
  await expect(popover).toBeVisible()
  return popover
}

/** The start screen with a part's panel open */
async function openPartPanel(page: Page, playerId: string, key: string) {
  await page.goto(`/practice/${playerId}/dashboard?startPractice=true`)
  await page.waitForLoadState('networkidle')
  await expect(page.locator('[data-component="start-practice-modal"]')).toBeVisible({
    timeout: 15000,
  })
  // The plan strip sits in the expanded settings (start-practice-modal's expandSettings)
  const expand = page.locator('[data-action="expand-config"]')
  if (await expand.isVisible()) await expand.click()
  await expect(page.locator('[data-section="config-expanded"]')).toHaveCSS('opacity', '1', {
    timeout: 5000,
  })
  const tile = page.locator(`[data-element="part-tile"][data-part="${key}"]`)
  await tile.locator('[data-action="select-part"]').click()
  const panel = page.locator(`[data-element="part-panel"][data-part="${key}"]`)
  await expect(panel).toBeVisible()
  return panel
}

test.describe('Number size in a session (N9.3)', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(180_000)
  let playerId = ''

  test.beforeAll(async ({ request }) => {
    test.setTimeout(300_000)
    await setFlag(request)
    playerId = await seedStudent(request, 'Advanced')
    await answerEverythingRight(playerId)
  })
  test.afterAll(async ({ request }) => {
    await restoreFlag(request)
    if (playerId) await request.delete(`/api/players/${playerId}`).catch(() => {})
  })

  test('two stretch problems answered: the server’s size on their tries, Wider, then C86', async ({
    page,
    request,
  }) => {
    const s = await debugSession(request, { preset: 'number-size', playerId })
    const { plan, summary } = await playThrough(page, request, s)
    const part = plan.parts[0]
    expect(part.size).toEqual({ level: 1, digits: 2, stretch: { digits: 3, count: 2 } })
    const stretchIds = new Set(part.slots.filter((x) => x.stretch).map((x) => x.slotId))
    expect(stretchIds.size).toBe(2)
    for (const slot of part.slots.filter((x) => x.stretch)) {
      expect(slot.purpose).toBe('challenge')
      expect(slot.problem.terms[0]).toBeGreaterThanOrEqual(100)
    }

    // The stored tries: a stretch try's size is the server's, an ordinary one has none
    const server = await getPlan(request, playerId, s.sessionId)
    expect(server.status).toBe('completed')
    const firsts = server.results.filter((r) => (r.kind ?? 'first') === 'first')
    expect(firsts).toHaveLength(4)
    for (const t of firsts) {
      if (stretchIds.has(t.slotId)) {
        expect(t.payload).toEqual({ kind: 'arithmetic', size: { level: 1, digits: 3 } })
      } else {
        expect(t.payload?.size).toBeUndefined()
      }
    }

    // The summary: Wider on a stretch problem's card, not on an ordinary one
    await summary.getByText(/All Session Problems/).click()
    const numberOf = (slotId: string) => part.slots.findIndex((x) => x.slotId === slotId) + 1
    const wide = await openCard(page, numberOf([...stretchIds][0]))
    await expect(wide.locator('[data-element="wider-tag"]')).toHaveText('Wider')
    await expect(wide).toContainText('Challenge')
    await page.keyboard.press('Escape')
    await expect(wide).toBeHidden()
    const ordinary = part.slots.find((x) => !x.stretch)!
    const plain = await openCard(page, numberOf(ordinary.slotId))
    await expect(plain.locator('[data-element="wider-tag"]')).toHaveCount(0)
    await page.keyboard.press('Escape')

    // The start screen afterwards: Abacus at level 1 of 2, stretching
    const panel = await openPartPanel(page, playerId, 'arithmetic:abacus')
    const level = panel.locator('[data-element="level-panel"]')
    await expect(level.locator('[data-element="panel-label"]')).toHaveText('Level 1 of 2')
    await expect(level.locator('[data-element="level-label"]')).toHaveText('2-digit numbers')
    await expect(level.locator('[data-element="level-cap-note"]')).toHaveText(C86)
    await expect(level.locator('[data-action="level-harder"]')).toBeEnabled()
  })

  test('photographs at 390 and 1180 wide', async ({ browser, request, baseURL }) => {
    test.skip(!SHOTS, 'NUMBER_SIZE_SHOTS names the folder')
    test.setTimeout(600_000)
    const made: string[] = []
    const phoneOrDesk = async (width: number) => {
      // 390 as a phone (touch: the on-screen keypad), 1180 as a desktop
      const context = await browser.newContext({
        ...(width < 600 ? devices['iPhone 13'] : {}),
        viewport: { width, height: width < 600 ? 844 : 820 },
        storageState: 'e2e/.auth/admin.json',
        baseURL,
      })
      const page = await context.newPage()
      const shot = async (name: string) => {
        await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` })
      }
      const keypad = page.locator('[data-component="numeric-keypad"][data-layout="portrait"]')
      /** Types digits as the kid would: the keypad on a phone, the keys on a desktop */
      const type = async (digits: string) => {
        for (const d of digits) {
          if (width < 600) await keypad.locator(`[data-skbtn="${d}"]`).tap()
          else await page.keyboard.press(d)
        }
      }
      const active = page.locator('[data-component="active-session"]')
      const ready = async () => {
        await expect(active).toHaveAttribute('data-phase', 'inputting', { timeout: 20000 })
        await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
        if (width < 600) await expect(keypad).toBeVisible()
      }
      return { context, page, shot, type, ready, keypad }
    }
    try {
      for (const width of [390, 1180]) {
        const { context, page, shot, type, ready } = await phoneOrDesk(width)
        // A 3-digit Abacus item (help: 3-digit terms, a 4-digit answer)
        const abacus = await debugSession(request, {
          preset: 'number-size',
          sizeLevel: 2,
          overrideProblemTerms: [345, 678, 912],
        })
        made.push(abacus.playerId)
        await page.goto(abacus.redirectUrl)
        await page.waitForLoadState('networkidle')
        await ready()
        await shot('abacus-item')
        // The dock abacus: the floating abacus docks into the item when tapped
        await page.locator('[data-component="my-abacus"][data-dockable="true"]').click()
        await expect(page.locator('[data-action="undock-abacus"]')).toBeVisible({
          timeout: 15000,
        })
        await shot('dock')
        // The first prefix sum typed asks for help (the docked abacus steps aside)
        await type('345')
        await expect(page.locator('[data-component="practice-help-overlay"]')).toBeVisible({
          timeout: 15000,
        })
        await expect(page.locator('[data-component="help-abacus"]')).toBeVisible()
        await expect(page.locator('[data-element="help-panel"]')).toBeVisible()
        // The help abacus has faded in over the answer row
        await expect(page.locator('[data-element="help-area"]')).toHaveCSS('opacity', '1', {
          timeout: 10000,
        })
        await expect(page.locator('[data-element="answer-row"]')).toHaveCSS('opacity', '0')
        await shot('help-overlay')

        // The summary card with Wider
        const sized = await debugSession(request, { preset: 'number-size' })
        made.push(sized.playerId)
        const { plan, summary } = await playThrough(page, request, sized)
        await summary.getByText(/All Session Problems/).click()
        const n = plan.parts[0].slots.findIndex((x) => x.stretch) + 1
        await openCard(page, n)
        await shot('summary-wider')
        await page.keyboard.press('Escape')

        // The start screen's panel: stretching (the seeded kid), not ready (a new debug kid)
        await openPartPanel(page, playerId, 'arithmetic:abacus')
        await shot('panel-stretching')
        const fresh = await debugSession(request, { preset: 'number-size', setupOnly: true })
        made.push(fresh.playerId)
        const notReady = await openPartPanel(page, fresh.playerId, 'arithmetic:abacus')
        await expect(notReady.locator('[data-element="level-cap-note"]')).toContainText(
          'Wider numbers open'
        )
        // The note replaces the fixed line (N6, amended 2026-11-30)
        await expect(notReady.locator('[data-element="level-note"]')).toHaveCount(0)
        await shot('panel-not-ready')
        await context.close()
      }
      // After every panel shot: the trio's tries enter the seeded kid's own ladder
      for (const width of [390, 1180]) {
        const { context, page, shot, type, ready, keypad } = await phoneOrDesk(width)
        // Visualize and Linear at 3 digits: behind an Abacus part at level 2,
        // as in production (the seeded kid: Linear is ready for it)
        const trio = await debugSession(request, {
          preset: 'number-size-trio',
          sizeLevel: 2,
          playerId,
        })
        const built = await getPlan(request, playerId, trio.sessionId)
        expect(built.parts.map((p) => [p.presentation, p.size])).toEqual(
          (['abacus', 'visualization', 'linear'] as const).map((p) => [
            p,
            { level: 2, digits: 3, stretch: null },
          ])
        )
        await page.goto(trio.redirectUrl)
        await page.waitForLoadState('networkidle')
        await ready()
        const answer = async (part: number) => {
          const before = (await getPlan(request, playerId, trio.sessionId)).results.length
          await type(String(built.parts[part].slots[0].problem!.answer))
          // The keypad has no submit key while the answer submits itself when full
          const enter = keypad.locator('[data-skbtn="{enter}"]')
          if (width >= 600) await page.keyboard.press('Enter')
          else if ((await enter.count()) > 0) await enter.tap()
          await expect
            .poll(async () => (await getPlan(request, playerId, trio.sessionId)).results.length, {
              timeout: 15000,
            })
            .toBe(before + 1)
        }
        /** Past the part transition (its Continue), to the next part's item */
        const nextPart = async () => {
          const transition = page.locator('[data-component="part-transition-screen"]')
          await expect(transition).toBeVisible({ timeout: 20000 })
          await transition.locator('[data-action="skip-transition"]').click()
          await expect(transition).toHaveCount(0, { timeout: 10000 })
          await ready()
        }
        await answer(0)
        await nextPart()
        await shot('visualization-item')
        await answer(1)
        await nextPart()
        await expect(page.locator('[data-component="linear-problem"]')).toBeVisible()
        await shot('linear-item')
        // Leave the seeded kid with no session in progress
        const r = await request.patch(
          `/api/curriculum/${playerId}/sessions/plans/${trio.sessionId}`,
          { data: { action: 'abandon' } }
        )
        expect(r.ok(), await r.text()).toBeTruthy()

        await context.close()
      }
    } finally {
      for (const id of made) await request.delete(`/api/players/${id}`).catch(() => {})
    }
  })
})
