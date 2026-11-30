/**
 * Multiply (multiply-divide T19) in a real session: the `multiply` preset,
 * level 5 on 4 rods, four problems. One right; one typed × 10 (`Not quite.`
 * and the rod slip, no button on the feedback); the rest right. In the
 * retry round the missed problem comes back with `Last time: …` and
 * `Show me`; the help steps through to its read, closes, and the product is
 * typed right. The server judges every try and names the slip; the summary
 * names the part and draws its cards. It runs on a tablet with a keyboard
 * (1180 × 820, Submit) and on a phone (390 × 844, touch, the on-screen
 * keypad). Two more phone runs open the help on a level-1 and a level-8
 * problem and check, at every step and at 390 × 844 and 375 × 667, that the
 * whole card sits between the session bar and the bottom, with its close
 * button, problem line, words and Back/Next in view and clear of the
 * floating abacus button, and the keypad hidden.
 *
 * Turns `practice_kinds.multiply` on for the run and puts it back after.
 * Screenshots go to `MU_SHOTS_DIR` when it is set.
 *
 *   PORT=3037 ~/.local/bin/agent-ops run -- npx playwright test e2e/multiply-part.spec.ts
 */
import { type APIRequestContext, devices, expect, type Page, test } from '@playwright/test'

const FLAG = 'practice_kinds.multiply'
const SHOTS = process.env.MU_SHOTS_DIR

interface MultiplyItem {
  itemId: string
  a: number
  b: number
}
interface Part {
  kind?: string
  presentation?: string
  content?: { level: number; rods: number; items: MultiplyItem[] }
}
interface Result {
  partNumber: number
  itemId?: string
  slotId: string
  isCorrect: boolean
  studentAnswer: number
  kind?: 'first' | 'retry' | 'do_over'
  hadHelp?: boolean
  evidence?: unknown
  payload?: {
    kind?: string
    level?: number
    rods?: number
    slip?: string
    help?: boolean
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

/** A phone: touch, no keyboard, so the item shows the on-screen keypad */
const PHONE = {
  viewport: { width: 390, height: 844 },
  userAgent: devices['iPhone 13'].userAgent,
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
}
/** A tablet with a keyboard: the Submit button */
const TABLET = { viewport: { width: 1180, height: 820 } }

/** The state on screen, named for its width (`name-390.png`), or `as` */
async function shots(page: Page, name: string, as?: string) {
  if (!SHOTS) return
  // The round's interlude gone, and the help's picture faded in
  await expect(page.locator('[data-component="retry-transition-screen"]')).toHaveCount(0, {
    timeout: 10000,
  })
  const picture = page.locator('[data-component="help-abacus"]')
  if ((await picture.count()) > 0) await expect(picture).toHaveCSS('opacity', '1')
  const width = page.viewportSize()?.width
  await page.screenshot({ path: `${SHOTS}/${as ?? `${name}-${width}`}.png` })
}

type Box = { x: number; y: number; width: number; height: number }
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * The open help fits the screen: the card between the session bar and the
 * bottom; its close button, problem line and Back/Next inside it and clear
 * of the floating abacus button; no keypad
 */
async function expectHelpFits(page: Page) {
  const s = session(page)
  const help = s.locator('[data-component="step-help"]')
  await expect(page.locator('[data-component="numeric-keypad"]')).toHaveCount(0)
  await expect(async () => {
    const { height } = page.viewportSize()!
    const bar = (await page.locator('[data-component="practice-sub-nav"]').boundingBox())!
    const top = bar.y + bar.height
    const card = (await help.boundingBox())!
    expect(card.y, 'the card starts below the session bar').toBeGreaterThanOrEqual(top - 1)
    expect(card.y + card.height, 'the card ends on screen').toBeLessThanOrEqual(height + 1)
    // The step's words show whole: nothing on the card is clipped
    const say = help.locator('[data-element="step-help-say"]')
    expect(
      await say.evaluate((e) => e.scrollHeight - e.clientHeight),
      'the words show whole'
    ).toBeLessThanOrEqual(1)
    const fab = page.locator('[data-component="my-abacus"][data-mode="button"]')
    const button = (await fab.count()) > 0 ? await fab.boundingBox() : null
    for (const el of ['step-help-close', 'step-help-back', 'step-help-next']
      .map((a) => help.locator(`[data-action="${a}"]`))
      .concat([help.locator('[data-element="step-help-problem"]')])) {
      const box = (await el.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(top - 1)
      expect(box.y + box.height).toBeLessThanOrEqual(height + 1)
      if (button) expect(overlaps(box, button), 'clear of the floating abacus').toBe(false)
    }
  }).toPass({ timeout: 5000 })
}

/** The boxes that decide the help's fit, for the log and the checks */
async function helpLayout(page: Page) {
  return page.evaluate(() => {
    const box = (sel: string) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
      }
    }
    const area = document.querySelector<HTMLElement>('[data-section="problem-area"]')
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      bar: box('[data-component="practice-sub-nav"]'),
      page: box('[data-component="practice-page"]'),
      area: box('[data-section="problem-area"]'),
      areaScroll: area ? { scroll: area.scrollHeight, client: area.clientHeight } : null,
      card: box('[data-component="step-help"]'),
      picture: box('[data-element="step-help-picture"]'),
      scale: document.querySelector<HTMLElement>('[data-element="step-help-picture"]')?.dataset
        .scale,
      close: box('[data-action="step-help-close"]'),
      back: box('[data-action="step-help-back"]'),
      next: box('[data-action="step-help-next"]'),
      fab: box('[data-component="my-abacus"][data-mode="button"]'),
      keypad: box('[data-component="numeric-keypad"]'),
    }
  })
}

/**
 * A control of the open help can be reached: scrolled into view if need be,
 * then inside the viewport and the one thing under its centre (no session
 * bar, abacus button or keypad over it)
 */
async function expectReachable(page: Page, action: string) {
  const el = session(page).locator(`[data-component="step-help"] [data-action="${action}"]`)
  await el.scrollIntoViewIfNeeded()
  await expect(async () => {
    const { width, height } = page.viewportSize()!
    const b = (await el.boundingBox())!
    expect(b.y, `${action} top on screen`).toBeGreaterThanOrEqual(0)
    expect(b.y + b.height, `${action} bottom on screen`).toBeLessThanOrEqual(height + 1)
    expect(b.x + b.width, `${action} right on screen`).toBeLessThanOrEqual(width + 1)
    // Reached as a finger reaches it: every box scrolled to show it is one a
    // finger can scroll (not a clipped one scrolled by script)
    const clippedScroll = await el.evaluate((node) => {
      for (let p = node.parentElement; p; p = p.parentElement) {
        const y = getComputedStyle(p).overflowY
        if (p.scrollTop > 0 && y !== 'auto' && y !== 'scroll')
          return p.dataset.component ?? p.tagName
      }
      return null
    })
    expect(clippedScroll, `${action} not behind a clipped box`).toBeNull()
    const onTop = await el.evaluate((node) => {
      const r = node.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      const area = node.closest('[data-help]')
      return {
        ok: hit !== null && (hit === node || node.contains(hit)),
        hit: hit?.closest('[data-component]')?.getAttribute('data-component') ?? hit?.tagName,
        y: Math.round(r.y),
        areaTop: area ? Math.round(area.getBoundingClientRect().y) : null,
        scrollTop: area?.scrollTop ?? null,
      }
    })
    expect(onTop.ok, `${action} is not covered: ${JSON.stringify(onTop)}`).toBe(true)
  }).toPass({ timeout: 5000 })
}

/** Opens Show me and checks the fit at every step at both phone sizes, then closes */
async function helpFitsAtEveryStep(page: Page) {
  for (const size of [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
  ]) {
    await page.setViewportSize(size)
    const s = session(page)
    await s.locator('[data-action="show-me"]').click()
    const help = s.locator('[data-component="step-help"]')
    await expect(help).toBeVisible()
    const next = help.locator('[data-action="step-help-next"]')
    for (;;) {
      await expectHelpFits(page)
      if (!(await next.isEnabled())) break
      await next.click()
    }
    await expect(help).toHaveAttribute('data-step-kind', 'read')
    await help.locator('[data-action="step-help-close"]').click()
    await expect(help).toHaveCount(0)
  }
  await page.setViewportSize(PHONE.viewport)
}

const session = (page: Page) =>
  page.locator('[data-component="active-session"][data-kind="multiply"]')

/** Past the abacus notice to the first problem */
async function toFirstProblem(page: Page, redirectUrl: string) {
  await page.goto(redirectUrl)
  await page.waitForLoadState('networkidle')
  const notice = page.locator('[data-component="abacus-notice-screen"]')
  await expect(notice.or(session(page)).first()).toBeVisible({ timeout: 20000 })
  if (await notice.isVisible()) await page.locator('[data-action="continue-abacus-notice"]').click()
}

/** Waits for the next problem to take keys, then returns its item id and product */
async function nextProblem(page: Page) {
  const s = session(page)
  await expect(s).toHaveAttribute('data-phase', 'inputting', { timeout: 20000 })
  await expect(s.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  const item = s.locator('[data-element="problem-container"]')
  return {
    itemId: (await item.getAttribute('data-item-id')) ?? '',
    answer: Number(await item.getAttribute('data-correct-answer')),
  }
}

/** Types a number and Enter, then waits for its try to be stored */
async function typeAnswer(
  page: Page,
  request: APIRequestContext,
  ids: { playerId: string; planId: string },
  value: number
) {
  const before = (await getPlan(request, ids.playerId, ids.planId)).results.length
  const box = session(page).locator('[data-element="multiply-answer"]')
  const digits = String(value)
  const keypad = page.locator('[data-component="numeric-keypad"][data-layout="portrait"]')
  if (await keypad.isVisible()) {
    // A phone: the on-screen keypad
    for (const d of digits) await keypad.locator(`[data-skbtn="${d}"]`).tap()
    await expect(box).toHaveText(digits)
    await keypad.locator('[data-skbtn="{enter}"]').tap()
  } else {
    // The view listens for keys once it knows the device has a keyboard: the
    // first digit is pressed until it shows
    await expect(async () => {
      if (((await box.textContent()) ?? '').trim() === '') await page.keyboard.press(digits[0])
      await expect(box).toHaveText(digits[0], { timeout: 1000 })
    }).toPass({ timeout: 10000 })
    for (const d of digits.slice(1)) await page.keyboard.press(d)
    await page.keyboard.press('Enter')
  }
  await expect
    .poll(async () => (await getPlan(request, ids.playerId, ids.planId)).results.length, {
      timeout: 15000,
    })
    .toBe(before + 1)
}

/** Opens Show me and steps through to the read, the last step */
async function stepThrough(page: Page) {
  const s = session(page)
  await s.locator('[data-action="show-me"]').click()
  const help = s.locator('[data-component="step-help"]')
  await expect(help).toBeVisible()
  // The keypad is hidden while the help is up
  await expect(s.locator('[data-section="input-area"]')).toHaveCount(0)
  const next = help.locator('[data-action="step-help-next"]')
  while (await next.isEnabled()) await next.click()
  await expect(help).toHaveAttribute('data-step-kind', 'read')
  return help
}

async function levelFive(page: Page, request: APIRequestContext, phone: boolean) {
  const created = await request.post('/api/debug/practice-session', {
    data: { preset: 'multiply' },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { playerId, sessionId, redirectUrl } = await created.json()
  const ids = { playerId, planId: sessionId as string }

  const plan = await getPlan(request, playerId, sessionId)
  expect(plan.parts.map((p) => [p.kind, p.presentation])).toEqual([['multiply', 'multiply']])
  expect(plan.parts[0].content).toMatchObject({ level: 5, rods: 4 })
  const items = plan.parts[0].content?.items ?? []
  expect(items).toHaveLength(4)

  await toFirstProblem(page, redirectUrl)
  await expect(session(page)).toHaveAttribute('data-level', '5')

  // 1: right (concept 1, before typing)
  const one = await nextProblem(page)
  await shots(page, '1-problem')
  await typeAnswer(page, request, ids, one.answer)

  // 2: typed × 10, one rod off (concept 3)
  const two = await nextProblem(page)
  await typeAnswer(page, request, ids, two.answer * 10)
  const feedback = session(page).locator('[data-element="practice-feedback"]')
  await expect(feedback).toContainText('Not quite.')
  await expect(feedback.locator('[data-element="multiply-slip"]')).toContainText(
    'Right digits, wrong rod:'
  )
  await expect(feedback).toContainText('The answer ends on the very last rod.')
  // No button sits on the feedback card
  await expect(feedback.locator('button')).toHaveCount(0)
  await shots(page, '3-slip')

  // 3 and 4: right
  for (let i = 0; i < 2; i++) {
    const next = await nextProblem(page)
    await typeAnswer(page, request, ids, next.answer)
  }

  // The retry round: the missed one comes back (concept 4)
  await expect(session(page).locator('[data-element="retry-indicator"]')).toBeVisible({
    timeout: 20000,
  })
  const again = await nextProblem(page)
  expect(again.itemId).toBe(two.itemId)
  await expect(session(page).locator('[data-element="multiply-last-time"]')).toHaveText(
    'Last time: right digits, wrong rod: the answer ends on the very last rod.'
  )
  await expect(session(page).locator('[data-action="show-me"]')).toHaveText('Show me')
  await shots(page, '4-came-back')

  // Show me (concept 5): the first step, then through to the read; close
  await session(page).locator('[data-action="show-me"]').click()
  const help = session(page).locator('[data-component="step-help"]')
  await expect(help.locator('[data-element="step-help-count"]')).toHaveText(/^1 of \d+$/)
  await help.locator('[data-action="step-help-next"]').click()
  await shots(page, '5-show-me')
  if (phone) {
    // The keypad: gone while the help is up
    await expect(page.locator('[data-component="numeric-keypad"]')).toHaveCount(0)
    await page.setViewportSize({ width: 375, height: 667 })
    await expectHelpFits(page)
    await shots(page, '5-show-me', '5-show-me-375x667')
    await page.setViewportSize(PHONE.viewport)
  }
  await help.locator('[data-action="step-help-close"]').click()
  await expect(help).toHaveCount(0)
  await stepThrough(page)
  await session(page).locator('[data-action="step-help-close"]').click()
  await expect(session(page).locator('[data-element="multiply-answer"]')).toBeVisible()
  await typeAnswer(page, request, ids, again.answer)

  // The summary
  const summary = page.locator('[data-component="practice-summary-page"]')
  await expect(summary).toBeVisible({ timeout: 30_000 })
  const server = await getPlan(request, playerId, sessionId)
  expect(server.status).toBe('completed')
  expect(server.results).toHaveLength(5)
  for (const t of server.results) {
    expect(t.payload?.kind).toBe('multiply')
    expect(t.payload).toMatchObject({ level: 5, rods: 4 })
    expect(t.evidence ?? null).toBeNull()
  }
  const missed = server.results.filter((r) => r.slotId === two.itemId)
  expect(missed.map((r) => [r.kind, r.isCorrect, r.payload?.slip ?? null])).toEqual([
    ['first', false, 'rod-off'],
    ['retry', true, null],
  ])
  expect(missed[1]).toMatchObject({ hadHelp: true, payload: { help: true } })
  await expect(summary).toContainText('Multiply on the abacus')
  await expect(summary.locator('[data-component="problems-to-review-panel"]')).toBeVisible()
  await shots(page, 'summary')
}

test.describe('Multiply in a session (T19)', () => {
  test.setTimeout(180_000)
  test.beforeAll(async ({ request }) => {
    flagBefore = await setFlag(request, true)
  })
  test.afterAll(async ({ request }) => {
    await restoreFlag(request)
  })

  test.describe('on a tablet with a keyboard', () => {
    test.use(TABLET)
    test('level 5 on 4 rods: right, a rod slip, Show me in the retry, summary', async ({
      page,
      request,
    }) => {
      await levelFive(page, request, false)
    })
  })

  test.describe('on a phone', () => {
    test.use(PHONE)
    test('level 5 on 4 rods: right, a rod slip, Show me in the retry, summary', async ({
      page,
      request,
    }) => {
      await levelFive(page, request, true)
    })

    test('short screens: the help scrolls, and ✕, Back and Next can all be reached', async ({
      page,
      request,
    }) => {
      const created = await request.post('/api/debug/practice-session', {
        data: { preset: 'multiply', multiplyAt: 8, multiplyRods: 5 },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const { playerId, sessionId, redirectUrl } = await created.json()
      const ids = { playerId, planId: sessionId as string }
      await toFirstProblem(page, redirectUrl)
      const first = await nextProblem(page)
      await typeAnswer(page, request, ids, first.answer + 1)
      for (let i = 0; i < 3; i++) {
        const next = await nextProblem(page)
        await typeAnswer(page, request, ids, next.answer)
      }
      const again = await nextProblem(page)
      expect(again.itemId).toBe(first.itemId)

      // An iPhone SE with Safari's bars in, and the same phone turned
      for (const size of [
        { width: 375, height: 548 },
        { width: 667, height: 375 },
      ]) {
        await page.setViewportSize(size)
        const s = session(page)
        await s.locator('[data-action="show-me"]').click()
        const help = s.locator('[data-component="step-help"]')
        await expect(help.locator('[data-element="step-help-count"]')).toHaveText(/^1 of /)
        await expect(page.locator('[data-component="numeric-keypad"]')).toHaveCount(0)
        console.log(
          `help layout ${size.width}x${size.height}`,
          JSON.stringify(await helpLayout(page))
        )
        // It opens at its top: the close button shows without a scroll
        const close = (await help.locator('[data-action="step-help-close"]').boundingBox())!
        const bar = (await page.locator('[data-component="practice-sub-nav"]').boundingBox())!
        expect(close.y, 'the close button below the session bar').toBeGreaterThanOrEqual(
          bar.y + bar.height - 1
        )
        await shots(page, '5-show-me', `5-show-me-${size.width}x${size.height}`)
        // Nothing on the card is clipped: the card and its words show whole
        // (the area scrolls to them)
        for (const el of [help, help.locator('[data-element="step-help-say"]')])
          expect(await el.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1)
        // Next, reached as a kid reaches it, then each control
        await expectReachable(page, 'step-help-next')
        await help.locator('[data-action="step-help-next"]').click()
        await expect(help.locator('[data-element="step-help-count"]')).toHaveText(/^2 of /)
        for (const action of ['step-help-close', 'step-help-back', 'step-help-next'])
          await expectReachable(page, action)
        await help.locator('[data-action="step-help-close"]').click()
        await expect(help).toHaveCount(0)
      }
      await page.setViewportSize(PHONE.viewport)
    })

    for (const [at, rods] of [
      [1, 3],
      [8, 5],
    ]) {
      test(`the help fits at every step: level ${at} on ${rods} rods`, async ({
        page,
        request,
      }) => {
        const created = await request.post('/api/debug/practice-session', {
          data: { preset: 'multiply', multiplyAt: at, multiplyRods: rods },
        })
        expect(created.ok(), await created.text()).toBeTruthy()
        const { playerId, sessionId, redirectUrl } = await created.json()
        const ids = { playerId, planId: sessionId as string }
        const plan = await getPlan(request, playerId, sessionId)
        expect(plan.parts[0].content).toMatchObject({ level: at, rods })

        await toFirstProblem(page, redirectUrl)
        // The first wrong, the rest right; the first comes back with Show me
        const first = await nextProblem(page)
        await typeAnswer(page, request, ids, first.answer + 1)
        for (let i = 0; i < 3; i++) {
          const next = await nextProblem(page)
          await typeAnswer(page, request, ids, next.answer)
        }
        const again = await nextProblem(page)
        expect(again.itemId).toBe(first.itemId)
        await helpFitsAtEveryStep(page)
        if (at === 8) {
          await session(page).locator('[data-action="show-me"]').click()
          await session(page)
            .locator('[data-component="step-help"] [data-action="step-help-next"]')
            .click()
          await shots(page, '5-show-me-level8')
        }
      })
    }
  })
})
