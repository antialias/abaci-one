/**
 * Friends of 5 and 10 (practice-kinds K9) in a real session: Abacus, the
 * game break, then Friends at level 2 (5 s an item). One sentence right,
 * one wrong and fixed in the retry round, one left to run out of time. The
 * server judges every try (a timeout wrong, stored `timeout` with no
 * answer) and stores the part's level on each; the summary names the part
 * and draws its cards. A second test numbers Abacus → Friends → Visualize
 * as one count.
 *
 * Turns `practice_kinds.friends` on for the run and puts it back after (off
 * when it had no row: none is left enabled).
 *
 *   BASE_URL=http://localhost:3032 npx playwright test friends-part --workers=1
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

const FLAG = 'practice_kinds.friends'
const SHOTS = process.env.K9_SHOTS_DIR

interface FriendsItem {
  itemId: string
  target: number
  shown: number
}
interface Part {
  kind?: string
  presentation?: string
  slots?: unknown[]
  content?: { level: number; targets: number[]; items: FriendsItem[] }
}
interface Result {
  partNumber: number
  itemId?: string
  isCorrect: boolean
  studentAnswer: number
  kind?: 'first' | 'retry' | 'do_over'
  round?: number
  outcome?: string
  answer?: unknown
  evidence?: unknown
  payload?: { kind?: string; level?: number; limitMs?: number | null; item?: FriendsItem }
}
interface Plan {
  id: string
  status: string
  parts: Part[]
  results: Result[]
  breaks?: { afterPartIndex: number }[]
}

/** The flag's state before the run, to put back after */
let flagBefore: { exists: boolean; enabled: boolean } = { exists: false, enabled: false }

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

/**
 * Put the flag back as it was: off when no row was there. Migration 0151
 * seeds every practice-kind flag's row (off), so a run never deletes one;
 * no practice-kind flag is left enabled that was not before.
 */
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

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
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
  // Keys go to the item once the last one has slid off
  await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  // The item listens for keys once it knows the device has a keyboard: the
  // first key is pressed until its digit shows (as glitch-notes' pressFirstKey)
  const cells = problem.locator('[data-element="answer-cell"]')
  await expect(async () => {
    if ((await cells.count()) === 0) await page.keyboard.press(value[0])
    await expect(cells).not.toHaveCount(0, { timeout: 1000 })
  }).toPass({ timeout: 10000 })
  for (const digit of value.slice(1)) await page.keyboard.press(digit)
  // Arithmetic submits a right answer by itself; Enter when it waits for one
  if (await problem.isVisible()) await page.keyboard.press('Enter')
  await expect
    .poll(async () => (await getPlan(request, playerId, planId)).results.length, {
      timeout: 15000,
    })
    .toBe(before + 1)
}

/**
 * From the end of a part to the next one's first item: skips the transition
 * and the game break, and puts the abacus away or picks it up when asked.
 */
async function throughBreak(page: Page) {
  const transition = page.locator('[data-component="part-transition-screen"]')
  await expect(transition).toBeVisible({ timeout: 15000 })
  await page.locator('[data-action="skip-transition"]').click()
  await expect(page.locator('[data-component="game-break-screen"]')).toBeVisible({
    timeout: 15000,
  })
  await page.locator('[data-action="skip-break"]').click()
  const notice = page.locator('[data-component="abacus-notice-screen"]')
  const item = page.locator('[data-component="active-session"]')
  await expect(notice.or(item).first()).toBeVisible({ timeout: 15000 })
  if (await notice.isVisible()) await page.locator('[data-action="continue-abacus-notice"]').click()
}

const session = (page: Page) =>
  page.locator('[data-component="active-session"][data-kind="friends"]')

/**
 * Waits for the next sentence to listen, then returns its item id and answer.
 * The clock starts as soon as it listens.
 */
async function nextSentence(page: Page) {
  const s = session(page)
  await expect(s).toHaveAttribute('data-listening', 'true', { timeout: 20000 })
  await expect(s.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  const item = s.locator('[data-element="problem-container"]')
  const itemId = (await item.getAttribute('data-item-id')) ?? ''
  const answer = Number(await item.getAttribute('data-correct-answer'))
  return { itemId, answer }
}

/**
 * Types one digit, the answer: one press, while the sentence listens, then
 * waits for its try to be stored (exactly one more than before)
 */
async function typeDigit(
  page: Page,
  request: APIRequestContext,
  ids: { playerId: string; planId: string },
  digit: number
) {
  const before = (await getPlan(request, ids.playerId, ids.planId)).results.length
  await expect(session(page)).toHaveAttribute('data-listening', 'true')
  await page.keyboard.press(String(digit))
  await expect
    .poll(async () => (await getPlan(request, ids.playerId, ids.planId)).results.length, {
      timeout: 10000,
    })
    .toBe(before + 1)
}

/** Leaves the sentence alone until the server stores its timeout */
async function letTimeOut(
  page: Page,
  request: APIRequestContext,
  ids: { playerId: string; planId: string }
) {
  const before = (await getPlan(request, ids.playerId, ids.planId)).results.length
  await expect
    .poll(async () => (await getPlan(request, ids.playerId, ids.planId)).results.length, {
      timeout: 15000,
    })
    .toBe(before + 1)
}

test.describe('Friends of 5 and 10 in a session (K9)', () => {
  test.setTimeout(150_000)
  test.beforeAll(async ({ request }) => {
    flagBefore = await setFlag(request, true)
  })
  test.afterAll(async ({ request }) => {
    await restoreFlag(request)
  })

  test('abacus → break → friends at level 2: right, wrong fixed, a timeout → summary', async ({
    page,
    request,
  }) => {
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'friends' },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, sessionId, redirectUrl } = await created.json()
    const ids = { playerId, planId: sessionId as string }
    try {
      const plan = await getPlan(request, playerId, sessionId)
      expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'friends'])
      const friends = plan.parts[1]
      expect(friends.presentation).toBe('quickfire')
      expect(friends.content?.level).toBe(2)
      expect(friends.content?.targets).toEqual([5])
      const items = friends.content?.items ?? []
      expect(items).toHaveLength(3)
      const byId = new Map(items.map((i) => [i.itemId, i]))

      await page.goto(redirectUrl)
      await page.waitForLoadState('networkidle')
      for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
        await answerArithmetic(page, request, playerId, sessionId)
      }
      await throughBreak(page)
      await expect(session(page)).toHaveAttribute('data-level', '2')
      await expect(session(page).locator('[data-element="friends-clock"]')).toBeVisible()

      // 1: right
      const one = await nextSentence(page)
      const sentence = session(page).locator('[data-element="friends-sentence"]').first()
      await expect(sentence).toHaveAttribute('data-shown', String(byId.get(one.itemId)?.shown))
      await expect(sentence).toHaveAttribute('data-target', String(byId.get(one.itemId)?.target))
      await typeDigit(page, request, ids, one.answer)
      // 2: wrong (another digit)
      const two = await nextSentence(page)
      await typeDigit(page, request, ids, (two.answer % 9) + 1)
      await expect(page.getByText('Not quite.').first()).toBeVisible({ timeout: 5000 })
      // 3: left alone for its 5 s
      const three = await nextSentence(page)
      await letTimeOut(page, request, ids)
      await expect(page.getByText("Time's up.").first()).toBeVisible({ timeout: 5000 })
      await shot(page, 'e2e-time-up')

      // The retry round: 2 and 3 again, both right now
      await expect(page.locator('[data-element="retry-indicator"]')).toBeVisible({
        timeout: 20000,
      })
      const retried: string[] = []
      for (let i = 0; i < 2; i++) {
        const again = await nextSentence(page)
        retried.push(again.itemId)
        await typeDigit(page, request, ids, again.answer)
      }
      expect(new Set(retried)).toEqual(new Set([two.itemId, three.itemId]))

      // No game after the last part: the summary
      const summary = page.locator('[data-component="practice-summary-page"]')
      await expect(summary).toBeVisible({ timeout: 30_000 })

      const server = await getPlan(request, playerId, sessionId)
      expect(server.status).toBe('completed')
      const tries = server.results.filter((r) => r.partNumber === 2)
      expect(tries).toHaveLength(5)
      for (const t of tries) {
        expect(t.payload?.kind).toBe('friends')
        expect(t.payload?.level).toBe(2)
        expect(t.payload?.limitMs).toBe(5000)
        expect(t.evidence ?? null).toBeNull()
        const item = byId.get(t.itemId ?? '')
        expect(item).toBeDefined()
        // The server's verdict: right only for an answer of target − shown
        expect(t.isCorrect).toBe(
          t.outcome !== 'timeout' && t.studentAnswer === item!.target - item!.shown
        )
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
      expect(parts[1]).toMatchObject({
        kind: 'friends',
        presentation: 'quickfire',
        problems: 3,
        tries: 5,
        firstTryCorrect: 1,
        fixedInRetries: 2,
        unresolved: 0,
      })
      await expect(summary).toContainText('Friends of 5 and 10')
      // A miss and a timeout fixed in retries are no "Perfect!"; the summary counts them
      await expect(summary.locator('[data-component="problems-to-review-panel"]')).toBeVisible()
      await expect(summary.locator('[data-section="all-correct"]')).toHaveCount(0)
      await expect(summary).toContainText('2 fixed in retries')
      await summary.getByText(/All Session Problems/).click()
      const section = summary.locator('[data-section="part-2"]')
      await expect(section.locator('h3')).toContainText('Friends of 5 and 10')
      await expect(section.locator('[data-component="friends-item-card"]')).toHaveCount(3)
      await shot(page, 'e2e-summary')
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })

  test('Abacus → Friends → Visualize: the dots, "Back to #N" and browse count every kind', async ({
    page,
    request,
  }) => {
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'friends-three' },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, sessionId, redirectUrl } = await created.json()
    const ids = { playerId, planId: sessionId as string }
    try {
      const plan = await getPlan(request, playerId, sessionId)
      expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual([
        'arithmetic',
        'friends',
        'arithmetic',
      ])
      const counts = plan.parts.map((p) => p.slots?.length ?? p.content?.items.length ?? 0)
      expect(counts).toEqual([2, 2, 2])

      await page.goto(redirectUrl)
      await page.waitForLoadState('networkidle')
      for (let i = 0; i < counts[0]; i++) await answerArithmetic(page, request, playerId, sessionId)
      await throughBreak(page)
      for (let i = 0; i < counts[1]; i++) {
        const s = await nextSentence(page)
        await typeDigit(page, request, ids, s.answer)
      }
      await throughBreak(page)
      // Visualize #1 answered: the kid is on Visualize #2, dot 6
      await answerArithmetic(page, request, playerId, sessionId)
      const onDot = counts[0] + counts[1] + 1
      await expect(
        page.locator(`[data-linear-index="${onDot}"][data-status="current"]`)
      ).toBeVisible()

      // Browse opens on the kid's dot; a friends dot shows its sentence
      await page.locator('[data-action="toggle-browse"]').click()
      const browse = page.locator('[data-component="browse-mode-view"]')
      await expect(browse).toHaveAttribute('data-browse-index', String(onDot))
      // (indexes from 0: the first friends sentence is problem #3)
      await page.locator(`[data-linear-index="${counts[0]}"]`).click()
      await expect(browse).toHaveAttribute('data-browse-index', String(counts[0]))
      const card = browse.locator('[data-component="friends-item-card"]')
      await expect(card).toBeVisible()
      const first = plan.parts[1].content!.items[0]
      // The sentence filled with the kid's (right) digit
      await expect(card).toHaveText(`${first.shown}+${first.target - first.shown}=${first.target}`)
      await shot(page, 'browse-friends')
      await page.locator('[data-action="toggle-browse"]').click()

      // Redoing Visualize #1 (dot 5), the way back names the kid's dot
      await page.locator(`[data-linear-index="${onDot - 1}"]`).click()
      const banner = page.locator('[data-element="redo-mode-banner"]')
      await expect(banner).toContainText(`Redoing Problem #${onDot}`)
      await expect(banner).toContainText(`Back to #${onDot + 1}`)
      await shot(page, 'back-to-n')
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })
  test('three time-ups in a row pause the session; nothing is stored until Keep Going', async ({
    page,
    request,
  }) => {
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'friends-long' },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, sessionId, redirectUrl } = await created.json()
    const ids = { playerId, planId: sessionId as string }
    try {
      const plan = await getPlan(request, playerId, sessionId)
      expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['friends'])
      expect(plan.parts[0].content?.level).toBe(2)

      await page.goto(redirectUrl)
      await page.waitForLoadState('networkidle')
      const paused = page.locator('[data-component="session-paused-modal"]')
      for (let i = 0; i < 3; i++) {
        await nextSentence(page)
        await expect(paused).toHaveCount(0)
        await letTimeOut(page, request, ids)
      }
      // The third time-up pauses, on the paused screen's own words
      await expect(paused).toBeVisible({ timeout: 5000 })
      await expect(session(page)).toHaveAttribute('data-listening', 'false')
      await shot(page, 'e2e-paused-after-timeouts')

      // Nothing further is stored while it is up: longer than two items' time
      const stored = (await getPlan(request, playerId, sessionId)).results
      expect(stored.map((t) => t.outcome)).toEqual(['timeout', 'timeout', 'timeout'])
      await page.waitForTimeout(11_000)
      expect((await getPlan(request, playerId, sessionId)).results).toHaveLength(3)
      await expect(paused).toBeVisible()

      // Keep Going carries on: the next sentence listens and takes an answer
      await paused.getByText('Keep Going!').click()
      await expect(paused).toHaveCount(0)
      const next = await nextSentence(page)
      expect(stored.map((t) => t.itemId)).not.toContain(next.itemId)
      await typeDigit(page, request, ids, next.answer)
      const after = (await getPlan(request, playerId, sessionId)).results
      expect(after).toHaveLength(4)
      expect(after[3]).toMatchObject({ itemId: next.itemId, outcome: 'answered', isCorrect: true })
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })
})
