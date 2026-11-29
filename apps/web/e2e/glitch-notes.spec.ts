/**
 * The honest glitch notes in a real browser (practice-kinds plan §8 A23.7,
 * R2): each glitch is forced with `page.route` on the record PATCH or the
 * glitch POST, as `retry-redo-attribution.spec.ts` does; `debug-practice`
 * cannot force any of them.
 *
 * Each test seeds its own "⚡ Fast Responder" student and a 1-minute plan
 * (abacus + visualization), drives it with the keyboard, and reads the
 * screen, the glitch rows the page sent, and the plan and report the server
 * holds.
 *
 *   BASE_URL=http://localhost:3031 npx playwright test glitch-notes --workers=1
 */
import { type APIRequestContext, expect, type Page, type Route, test } from '@playwright/test'

const SHOTS = process.env.RF_SHOTS_DIR ?? '/tmp/glitch-notes-e2e'

interface Problem {
  terms: number[]
  answer: number
}
interface Plan {
  id: string
  status: string
  currentPartIndex: number
  parts: { type: string; slots: { slotId: string; problem: Problem }[] }[]
  results: { slotId?: string; partNumber: number; tryId?: string }[]
  partStates: Record<string, { slotIndex: number }>
}
interface GlitchBody {
  ref: string
  kind: string
  detail: Record<string, unknown>
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

async function seedStudent(request: APIRequestContext): Promise<string> {
  const seed = await request.post('/api/debug/seed-students', {
    data: { profiles: ['⚡ Fast Responder'] },
  })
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
      { timeout: 90_000 }
    )
    .toBe('completed')
  expect(playerId).not.toBe('')
  return playerId
}

/**
 * A one-minute session is one part: under the two-minute floor (A28.3) the
 * second part sits out. `twoParts` asks for four minutes split evenly, the
 * shortest session in which both parts run.
 */
async function startSession(
  request: APIRequestContext,
  playerId: string,
  { twoParts = false }: { twoParts?: boolean } = {}
): Promise<Plan> {
  const gen = await request.post(`/api/curriculum/${playerId}/sessions/plans`, {
    data: {
      ...(twoParts
        ? {
            durationMinutes: 4,
            plan: {
              parts: [
                { kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: false },
                { kind: 'arithmetic', presentation: 'visualization', share: 1, gameAfter: false },
              ],
            },
          }
        : {
            durationMinutes: 1,
            enabledParts: { abacus: true, visualization: true, linear: false },
          }),
      gameBreakSettings: {
        enabled: false,
        maxDurationMinutes: 1,
        selectionMode: 'auto-start',
        selectedGame: 'matching',
        skipSetupPhase: true,
        useAdaptiveSelection: false,
      },
    },
  })
  expect(gen.status(), await gen.text()).toBe(202)
  let planId = ''
  await expect
    .poll(
      async () => {
        const r = await request.get(`/api/curriculum/${playerId}/sessions/plans`)
        planId = (await r.json()).plan?.id ?? ''
        return planId
      },
      { timeout: 60_000 }
    )
    .not.toBe('')
  for (const action of ['approve', 'start']) {
    const r = await request.patch(`/api/curriculum/${playerId}/sessions/plans/${planId}`, {
      data: { action },
    })
    expect(r.ok(), `${action}: ${await r.text()}`).toBeTruthy()
  }
  const plan = await getPlan(request, playerId, planId)
  expect(plan.parts[0].slots.length).toBeGreaterThanOrEqual(3)
  return plan
}

async function getPlan(request: APIRequestContext, playerId: string, planId: string) {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()).plan as Plan
}

async function getReport(request: APIRequestContext, playerId: string, planId: string) {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}/report`)
  expect(r.ok()).toBeTruthy()
  const body = await r.json()
  return (body.report ?? body) as {
    glitches: { count: number; byKind: Record<string, number>; refs: string[] }
  }
}

const cursorOf = (plan: Plan) => plan.partStates[String(plan.currentPartIndex)]?.slotIndex ?? 0
const slotProblem = (plan: Plan, part: number, slot: number) => plan.parts[part].slots[slot].problem

// ---------------------------------------------------------------------------
// The page: phases, toasts and the glitch rows it sends
// ---------------------------------------------------------------------------

async function openSession(page: Page, playerId: string) {
  console.log(`[${test.info().title.slice(0, 40)}] player ${playerId}`)
  await page.addInitScript(() => {
    const w = window as unknown as { __phases: (string | null)[]; __toasts: string[] }
    w.__phases = []
    w.__toasts = []
    let last: string | null | undefined
    new MutationObserver(() => {
      const phase =
        document.querySelector('[data-component="active-session"]')?.getAttribute('data-phase') ??
        null
      if (phase !== last) {
        last = phase
        w.__phases.push(phase)
      }
      for (const t of document.querySelectorAll('li[data-swipe-direction]')) {
        const text = (t as HTMLElement).innerText.trim()
        if (text && !w.__toasts.includes(text)) w.__toasts.push(text)
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-phase'],
    })
  })
  await page.goto(`/practice/${playerId}`)
}

const toasts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts)
const phaseMark = (page: Page) =>
  page.evaluate(() => (window as unknown as { __phases: unknown[] }).__phases.length)

/** Every glitch row the page (or a page after it) POSTs, in order */
function glitchPosts(page: Page): GlitchBody[] {
  const posts: GlitchBody[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST' && /\/sessions\/plans\/[^/]+\/glitches$/.test(req.url())) {
      posts.push(JSON.parse(req.postData() ?? '{}'))
    }
  })
  return posts
}

const activeProblem = (page: Page) =>
  page.locator(
    '[data-element="problem-container"] [data-component="vertical-problem"][data-status="active"]'
  )

async function shownProblem(page: Page): Promise<Problem> {
  await expect(page.locator('[data-component="active-session"]')).toHaveAttribute(
    'data-phase',
    'inputting',
    { timeout: 20_000 }
  )
  const problem = activeProblem(page)
  await expect(problem).toBeVisible()
  const answer = Number(await problem.getAttribute('data-correct-answer'))
  const terms = await problem.locator('[data-element="term-row"]').evaluateAll((rows) =>
    rows.map((row) => {
      const text = (row as HTMLElement).innerText
      const digits = Number(text.replace(/\D/g, ''))
      return /[−-]/.test(text) ? -digits : digits
    })
  )
  return { terms, answer }
}

const sameProblem = (a: Problem, b: Problem) =>
  a.answer === b.answer && a.terms.join(',') === b.terms.join(',')

async function waitSubmitted(page: Page, mark: number) {
  await expect
    .poll(
      () =>
        page.evaluate(
          (m) =>
            (window as unknown as { __phases: string[] }).__phases
              .slice(m)
              .some((p) => p === 'submitting' || p === 'showingFeedback'),
          mark
        ),
      { timeout: 10_000 }
    )
    .toBe(true)
}

async function pressFirstKey(page: Page, key: string) {
  const cells = activeProblem(page).locator('[data-element="answer-cell"]')
  await expect(async () => {
    if ((await cells.count()) === 0) await page.keyboard.press(key)
    await expect(cells).not.toHaveCount(0, { timeout: 1000 })
  }).toPass({ timeout: 10_000 })
}

async function typeCorrect(page: Page, p: Problem) {
  const mark = await phaseMark(page)
  const digits = String(p.answer)
  await pressFirstKey(page, digits[0])
  await page.keyboard.type(digits.slice(1))
  await waitSubmitted(page, mark)
}

async function typeWrong(page: Page, p: Problem) {
  const mark = await phaseMark(page)
  // Three corrections switch the problem to manual submit, which accepts any digits
  await pressFirstKey(page, '0')
  await page.keyboard.press('Backspace')
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('0')
    await page.keyboard.press('Backspace')
  }
  await page.keyboard.type(String(p.answer + 1))
  await page.keyboard.press('Enter')
  await waitSubmitted(page, mark)
}

interface TryBody {
  action?: string
  result?: { mode?: string; tryId?: string; itemId?: string }
}
const tryBodyOf = (route: Route): TryBody | null => {
  const req = route.request()
  if (req.method() !== 'PATCH') return null
  const body = JSON.parse(req.postData() ?? '{}') as TryBody
  return body.action === 'record_try' ? body : null
}
const isTryWrite = (r: { request(): { method(): string; postData(): string | null } }) => {
  if (r.request().method() !== 'PATCH') return false
  try {
    return JSON.parse(r.request().postData() ?? '{}').action === 'record_try'
  } catch {
    return false
  }
}

/** Answers the problem on screen and waits for the server's reply to it. */
async function answer(page: Page, planId: string, correct: boolean) {
  const p = await shownProblem(page)
  const reply = page.waitForResponse((r) => r.url().includes(planId) && isTryWrite(r))
  if (correct) await typeCorrect(page, p)
  else await typeWrong(page, p)
  return { shown: p, status: (await reply).status() }
}

const note = (page: Page, copy: string) =>
  page.locator(`[data-component="glitch-note"][data-copy="${copy}"]`)
const pill = (page: Page) => page.locator('[data-component="outbox-pill"]')

/** The summary page's R1 line, after the session ended */
async function summaryLine(page: Page, playerId: string) {
  await page.goto(`/practice/${playerId}/summary`)
  return page.locator('[data-component="glitch-summary-line"]')
}

async function endEarly(request: APIRequestContext, playerId: string, planId: string) {
  // The same server call as MCP `control_session` `end_early` (completeSessionPlanEarly)
  const r = await request.patch(`/api/curriculum/${playerId}/sessions/plans/${planId}`, {
    data: { action: 'end_early', reason: 'Ended via MCP' },
  })
  expect(r.ok(), await r.text()).toBeTruthy()
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

test.describe('glitch notes (A23 R2)', () => {
  test.setTimeout(240_000)
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  let playerId = ''
  test.afterEach(async ({ request }) => {
    if (playerId && !process.env.RF_KEEP_PLAYERS) {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
    playerId = ''
  })

  for (const direction of ['N1', 'N2'] as const) {
    test(`(a) a stored verdict that differs from the screen's: ${direction}, Why, Copy, the row and R1`, async ({
      page,
      context,
      request,
    }) => {
      playerId = await seedStudent(request)
      const plan = await startSession(request, playerId)
      const posts = glitchPosts(page)
      await openSession(page, playerId)
      // The watcher, on another tab (A23.10 Q3, K5b): it sees the kid's note
      const watcher = await context.newPage()
      await watcher.goto(`/practice/${playerId}/observe`)
      await expect(
        watcher.locator('[data-component="arithmetic-observer-view"]').first()
      ).toBeVisible({ timeout: 20_000 })

      // The first try's reply reaches the tab with its verdict flipped
      let flipped = false
      await page.route(`**/sessions/plans/${plan.id}`, async (route) => {
        if (!tryBodyOf(route) || flipped) return route.continue()
        flipped = true
        const res = await route.fetch()
        const json = await res.json()
        json.try.isCorrect = !json.try.isCorrect
        return route.fulfill({ response: res, json })
      })

      // N1: typed right, stored wrong; N2: typed wrong, stored right
      await answer(page, plan.id, direction === 'N1')
      const shown = note(page, direction)
      await expect(shown).toBeVisible({ timeout: 10_000 })
      await expect(shown.locator('[data-element="glitch-note-text"]')).toHaveText(
        direction === 'N1'
          ? "Our mistake: that one isn't right after all."
          : 'You were right! Our screen slipped up.'
      )
      const ref = (await shown.getAttribute('data-ref')) ?? ''
      expect(ref).toMatch(/^GL-/)
      // The watcher's note: the same copy and ref, under the item
      const watched = watcher.locator(
        `[data-component="arithmetic-observer-view"] [data-component="glitch-note"][data-ref="${ref}"]`
      )
      await expect(watched).toBeVisible({ timeout: 10_000 })
      await expect(watched).toHaveAttribute('data-copy', direction)
      await expect(watched).toHaveAttribute('data-placement', 'under')
      await expect(watched.locator('[data-element="glitch-note-text"]')).toHaveText(
        (await shown.locator('[data-element="glitch-note-text"]').textContent()) ?? ''
      )
      // The watcher's ✓/✕ and digit colour are the stored verdict, as the kid's
      // screen shows it, never one worked out from the digits (K5b review 1)
      const stored = direction === 'N1' ? 'incorrect' : 'correct'
      const kidProblem = page.locator(
        '[data-element="problem-container"] [data-component="vertical-problem"]'
      )
      const watchedProblem = watcher.locator(
        '[data-component="arithmetic-observer-view"] [data-component="vertical-problem"]'
      )
      await expect(kidProblem).toHaveAttribute('data-status', stored)
      await expect(watchedProblem).toHaveAttribute('data-status', stored)
      const cellColour = (problem: typeof kidProblem) =>
        problem
          .locator('[data-element="answer-cell"]')
          .first()
          .evaluate((el) => {
            const style = getComputedStyle(el)
            return `${style.backgroundColor} ${style.color}`
          })
      // Both cells fade to the verdict's colour; once settled they match
      await expect
        .poll(async () => (await cellColour(watchedProblem)) === (await cellColour(kidProblem)), {
          timeout: 5_000,
        })
        .toBe(true)
      await watcher.screenshot({ path: `${SHOTS}/a-${direction}-watcher.png` })
      await watcher.close()
      await shown.locator('[data-action="glitch-why"]').click()
      // The panel is drawn in a portal, fixed to the note
      const why = page.locator(`[data-component="glitch-why"][data-ref="${ref}"]`)
      await expect(why.locator('[data-element="glitch-why-title"]')).toHaveText('What happened')
      await expect(why.locator('[data-element="glitch-why-body"]')).toContainText(
        "The server's check is the one that counts."
      )
      await expect(why.locator('[data-element="glitch-why-ref"]')).toContainText(`Ref ${ref}`)
      await why.locator('[data-action="copy-glitch-ref"]').click()
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ref)
      await expect(why.locator('[data-element="glitch-why-footer"]')).toHaveAttribute(
        'data-state',
        'saved',
        { timeout: 10_000 }
      )
      await page.screenshot({ path: `${SHOTS}/a-${direction}.png` })

      const row = posts.find((p) => p.kind === 'verdict_corrected')
      expect(row?.ref).toBe(ref)
      expect(row?.detail).toMatchObject(
        direction === 'N1' ? { shown: true, stored: false } : { shown: false, stored: true }
      )
      const report = await getReport(request, playerId, plan.id)
      expect(report.glitches.count).toBe(1)
      expect(report.glitches.refs).toEqual([ref])

      await endEarly(request, playerId, plan.id)
      const line = await summaryLine(page, playerId)
      await expect(line).toHaveText(`Our side had 1 glitch this session: ${ref}`)
      expect(await toasts(page)).toEqual([])
    })
  }

  test('(b) a save that keeps failing: the next item at once, the pill, Send now, one row, one save_delayed', async ({
    page,
    request,
  }) => {
    playerId = await seedStudent(request)
    const plan = await startSession(request, playerId)
    const posts = glitchPosts(page)
    await openSession(page, playerId)

    // The second try's attempts fail until the pill has shown
    const seen: string[] = []
    let failing = true
    const attemptsAt: number[] = []
    await page.route(`**/sessions/plans/${plan.id}`, async (route) => {
      const tryId = tryBodyOf(route)?.result?.tryId
      if (!tryId) return route.continue()
      if (!seen.includes(tryId)) seen.push(tryId)
      if (tryId === seen[1]) {
        attemptsAt.push(Date.now())
        if (failing) return route.abort('failed')
      }
      return route.continue()
    })

    await answer(page, plan.id, true)
    const second = await shownProblem(page)
    expect(sameProblem(second, slotProblem(plan, 0, 1))).toBe(true)
    await typeCorrect(page, second)

    // The kid is on the next item at once, the save still failing behind
    await expect
      .poll(async () => sameProblem(await shownProblem(page), slotProblem(plan, 0, 2)), {
        timeout: 5_000,
      })
      .toBe(true)
    await expect(pill(page)).toBeVisible({ timeout: 7_000 })
    await expect(pill(page).locator('[data-element="outbox-pill-text"]')).toHaveText(
      '1 answer not saved yet'
    )
    expect(attemptsAt.length).toBeGreaterThanOrEqual(2)
    await page.screenshot({ path: `${SHOTS}/b-pill.png` })

    failing = false
    const before = attemptsAt.length
    const tapped = Date.now()
    await pill(page).locator('[data-action="send-now"]').click()
    await expect.poll(() => attemptsAt.length, { timeout: 2_000 }).toBeGreaterThan(before)
    console.log(`[b] Send now → next attempt after ${attemptsAt[before] - tapped} ms`)
    expect(attemptsAt[before] - tapped).toBeLessThan(1_000)
    await expect(pill(page)).toHaveCount(0, { timeout: 10_000 })

    // One row for the item, one episode row with its attempts, no ref on R1
    await expect
      .poll(async () => {
        const server = await getPlan(request, playerId, plan.id)
        return server.results.filter((r) => r.slotId === plan.parts[0].slots[1].slotId).length
      })
      .toBe(1)
    await expect.poll(() => posts.filter((p) => p.kind === 'save_delayed').length).toBe(1)
    const episode = posts.find((p) => p.kind === 'save_delayed')
    expect(Number(episode?.detail.attempts)).toBeGreaterThanOrEqual(2)
    const report = await getReport(request, playerId, plan.id)
    expect(report.glitches.byKind.save_delayed).toBe(1)
    expect(report.glitches.count).toBe(0)
    expect(report.glitches.refs).toEqual([])
    expect(await toasts(page)).toEqual([])
  })

  test("(c) a held save on a part's last item: the hold line and the pill; released, the transition", async ({
    page,
    request,
  }) => {
    playerId = await seedStudent(request)
    const plan = await startSession(request, playerId, { twoParts: true })
    expect(plan.parts.length).toBe(2)
    await openSession(page, playerId)
    const last = plan.parts[0].slots.length - 1
    const lastSlot = plan.parts[0].slots[last].slotId

    let release: () => void = () => {}
    const released = new Promise<void>((r) => {
      release = r
    })
    const sends: string[] = []
    await page.route(`**/sessions/plans/${plan.id}`, async (route) => {
      const body = tryBodyOf(route)
      if (body?.result?.itemId === lastSlot) {
        sends.push(body.result.tryId ?? '')
        await released
      }
      return route.continue()
    })

    for (let i = 0; i < last; i++) expect((await answer(page, plan.id, true)).status).toBe(200)
    const p = await shownProblem(page)
    await typeCorrect(page, p)
    const holdLine = page.locator('[data-component="glitch-hold-line"]')
    await expect(holdLine).toBeVisible({ timeout: 8_000 })
    await expect(holdLine).toHaveText('Saving that one before the next step…')
    await expect(pill(page)).toBeVisible({ timeout: 8_000 })
    await expect(page.locator('[data-component="part-transition-screen"]')).toHaveCount(0)
    await page.screenshot({ path: `${SHOTS}/c-hold.png` })

    release()
    await expect(page.locator('[data-component="part-transition-screen"]')).toBeVisible({
      timeout: 20_000,
    })
    await expect(pill(page)).toHaveCount(0)
    expect(sends).toHaveLength(1)
    const server = await getPlan(request, playerId, plan.id)
    const part1 = server.results.filter((r) => r.partNumber === 1)
    expect(part1.map((r) => r.slotId)).toEqual(plan.parts[0].slots.map((s) => s.slotId))
  })

  test('(d) a refusal for an item the server moved past: the top line, the server item, a stale_screen row', async ({
    page,
    request,
  }) => {
    playerId = await seedStudent(request)
    const plan = await startSession(request, playerId)
    const posts = glitchPosts(page)
    await openSession(page, playerId)
    const expectedSlotId = plan.parts[0].slots[1].slotId

    let refused = false
    await page.route(`**/sessions/plans/${plan.id}`, async (route) => {
      const body = tryBodyOf(route)
      if (!body || refused || body.result?.itemId !== expectedSlotId) return route.continue()
      refused = true
      return route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'Answer was for a different problem',
          code: 'SLOT_MISMATCH',
          reason: 'not_current',
          expectedSlotId,
        }),
      })
    })

    await answer(page, plan.id, true)
    const second = await shownProblem(page)
    await typeCorrect(page, second)

    const top = note(page, 'N3')
    await expect(top).toBeVisible({ timeout: 15_000 })
    await expect(top).toHaveAttribute('data-placement', 'top')
    await expect(top.locator('[data-element="glitch-note-text"]')).toHaveText(
      'Caught up: this screen was a step behind.'
    )
    // The server never took slot 1: the screen is back on it
    await expect
      .poll(async () => sameProblem(await shownProblem(page), slotProblem(plan, 0, 1)), {
        timeout: 15_000,
      })
      .toBe(true)
    expect(cursorOf(await getPlan(request, playerId, plan.id))).toBe(1)
    await expect.poll(() => posts.filter((p) => p.kind === 'stale_screen').length).toBe(1)
    expect(posts.find((p) => p.kind === 'stale_screen')?.detail.expectedItemId).toBe(expectedSlotId)
    await page.screenshot({ path: `${SHOTS}/d-top.png` })
    expect(await toasts(page)).toEqual([])
  })

  test("(e) a glitch row the server won't take: one request, the footer's third state", async ({
    page,
    request,
  }) => {
    playerId = await seedStudent(request)
    const plan = await startSession(request, playerId)
    await openSession(page, playerId)

    let flipped = false
    await page.route(`**/sessions/plans/${plan.id}`, async (route) => {
      if (!tryBodyOf(route) || flipped) return route.continue()
      flipped = true
      const res = await route.fetch()
      const json = await res.json()
      json.try.isCorrect = !json.try.isCorrect
      return route.fulfill({ response: res, json })
    })
    let glitchRequests = 0
    await page.route(`**/sessions/plans/${plan.id}/glitches`, async (route) => {
      glitchRequests++
      return route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Not found' }),
      })
    })

    await answer(page, plan.id, true)
    const shown = note(page, 'N1')
    await expect(shown).toBeVisible({ timeout: 10_000 })
    await shown.locator('[data-action="glitch-why"]').click()
    await expect(page.locator('[data-element="glitch-why-footer"]')).toHaveAttribute(
      'data-state',
      'failed',
      { timeout: 10_000 }
    )
    await expect(page.locator('[data-element="glitch-why-footer"]')).toHaveText(
      "Couldn't be saved. Copy the reference."
    )
    // No retry of a 404: still one request a while later
    await page.waitForTimeout(3_000)
    expect(glitchRequests).toBe(1)
  })

  test('(e2) a try pending when an adult ends the session: the summary drains it, try_lost_at_end on R1', async ({
    page,
    request,
  }) => {
    playerId = await seedStudent(request)
    const plan = await startSession(request, playerId)
    const posts = glitchPosts(page)
    await openSession(page, playerId)
    const heldSlot = plan.parts[0].slots[1].slotId

    // The mid-part try is held until the session has ended
    let release: () => void = () => {}
    const released = new Promise<void>((r) => {
      release = r
    })
    const replies: number[] = []
    await page.route(`**/sessions/plans/${plan.id}`, async (route) => {
      const body = tryBodyOf(route)
      if (body?.result?.itemId !== heldSlot) return route.continue()
      await released
      try {
        const res = await route.fetch()
        replies.push(res.status())
        return route.fulfill({ response: res })
      } catch {
        // The page that sent it has gone; its request with it
      }
    })

    await answer(page, plan.id, true)
    const second = await shownProblem(page)
    await typeCorrect(page, second)
    await endEarly(request, playerId, plan.id)
    // The kid's tab leaves for the summary with the try still pending
    await page.goto(`/practice/${playerId}/summary`)
    release()

    await expect.poll(() => replies, { timeout: 20_000 }).toContain(409)
    await expect
      .poll(() => posts.filter((p) => p.kind === 'try_lost_at_end').length, {
        timeout: 20_000,
      })
      .toBe(1)
    const lost = posts.find((p) => p.kind === 'try_lost_at_end')
    expect(lost?.detail.drainedBy).toBe('summary')
    const line = page.locator('[data-component="glitch-summary-line"]')
    await expect(line).toHaveText(`Our side had 1 glitch this session: ${lost?.ref}`, {
      timeout: 20_000,
    })
    await page.screenshot({ path: `${SHOTS}/e2-summary.png` })
    const server = await getPlan(request, playerId, plan.id)
    expect(server.results.filter((r) => r.slotId === heldSlot)).toHaveLength(0)
  })
})
