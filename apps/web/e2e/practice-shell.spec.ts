/**
 * The practice page's shell (Gitea #51): one fixed column from the top (A41),
 * the session bar at its own height and the session's box in the rest. At a
 * phone held upright, an iPhone SE with Safari's bars in, that phone turned
 * and a tablet, the box starts exactly where the bar ends, the box's top is
 * not under the bar, and the bar spans the screen. For an arithmetic part
 * (Abacus) and a new kind (Divide); then once more with the focus banner in
 * the bar (the session mode answered as a progression with a math sentence,
 * as no debug preset's kid shows it).
 *
 * A phone turned, by touch (Gitea #54): the site's bar steps aside and the
 * shell starts at the top; the answer pad (plan of record A40) sits to the
 * box's right, from the session bar's bottom to the screen's, with every key
 * the thing under its own centre (at 667x375 and 568x320) and the box ending
 * at its left edge. The pad stays drawn through the practice part (dimmed
 * while paused: no sideways jump from item to item) and yields its region in
 * the game break. Held upright or on a tablet the site's bar stays aside too
 * (the slim bar, plan of record A41) and the shell starts at the top.
 *
 * Turns `practice_kinds.divide` on for the run and puts it back after.
 *
 *   PORT=3038 npx @playwright/test test e2e/practice-shell.spec.ts --reporter=line
 */
import { createClient } from '@libsql/client'
import { type APIRequestContext, devices, expect, type Page, test } from '@playwright/test'
import { answerArithmetic } from './helpers/answerArithmetic'

const FLAG = 'practice_kinds.divide'
let flagBefore: boolean | null = null

async function setFlag(request: APIRequestContext, enabled: boolean) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === FLAG)
  const r = existing
    ? await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled } })
    : await request.post('/api/admin/feature-flags', { data: { key: FLAG, enabled } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return existing?.enabled ?? false
}

const SIZES = [
  { width: 390, height: 844 },
  { width: 375, height: 548 },
  { width: 667, height: 375 },
  { width: 1180, height: 820 },
]

const PARTS = [
  {
    name: 'Abacus',
    body: { preset: 'minimal', breaks: false },
    query: '?kind=arithmetic&presentation=abacus',
  },
  { name: 'Divide', body: { preset: 'divide', breaks: false }, query: '' },
]

/** A debug session of that part, past the abacus notice to its first item */
async function openSession(page: Page, part: (typeof PARTS)[number]) {
  const created = await page.request.post(`/api/debug/practice-session${part.query}`, {
    data: part.body,
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { playerId, redirectUrl } = await created.json()
  await page.goto(redirectUrl)
  const notice = page.locator('[data-component="abacus-notice-screen"]')
  const session = page.locator('[data-component="active-session"]')
  await expect(notice.or(session).first()).toBeVisible({ timeout: 20000 })
  if (await notice.isVisible()) await page.locator('[data-action="continue-abacus-notice"]').click()
  await expect(session).toBeVisible({ timeout: 20000 })
  return String(playerId)
}

/** The box starts where the bar ends, its top is not under the bar, and the bar spans the screen */
async function expectBoxUnderBar(page: Page, label: string) {
  await expect(async () => {
    const m = await page.evaluate(() => {
      const bar = document.querySelector('[data-component="practice-sub-nav"]')!
      const box = document.querySelector('[data-component="practice-page"]')!
      const b = bar.getBoundingClientRect()
      const m = box.getBoundingClientRect()
      const hit = document.elementFromPoint(m.left + m.width / 2, m.top + 4)
      return {
        barLeft: b.left,
        barWidth: b.width,
        barBottom: b.bottom,
        boxTop: m.top,
        width: window.innerWidth,
        hitInBar: !!hit && bar.contains(hit),
        hitInBox: !!hit && box.contains(hit),
      }
    })
    expect(
      Math.abs(m.boxTop - m.barBottom),
      `${label}: the box starts where the bar ends`
    ).toBeLessThanOrEqual(1)
    expect(m.hitInBar, `${label}: the box's top is not under the bar`).toBe(false)
    expect(m.hitInBox, `${label}: the box's top is the box`).toBe(true)
    expect(m.barLeft, `${label}: the bar starts at the left edge`).toBeLessThanOrEqual(1)
    expect(
      Math.abs(m.barWidth - m.width),
      `${label}: the bar spans the screen`
    ).toBeLessThanOrEqual(1)
  }).toPass({ timeout: 5000 })
}

/** The answer pad to the box's right (a phone turned) */
const PAD_RIGHT = '[data-component="answer-pad"][data-placement="right"]'

/** The shell, the bar, the box and the turned answer pad's boxes, and each key's hit */
async function shellLayout(page: Page) {
  return page.evaluate((padSelector) => {
    const shell = document.querySelector('[data-component="practice-shell"]')!
    const bar = document.querySelector('[data-component="practice-sub-nav"]')!
    const box = document.querySelector('[data-component="practice-page"]')!
    const pad = document.querySelector<HTMLElement>(padSelector)
    const p = pad && getComputedStyle(pad).display !== 'none' ? pad.getBoundingClientRect() : null
    const keys = p
      ? Array.from(pad!.querySelectorAll<HTMLElement>('[data-key]')).map((key) => {
          const k = key.getBoundingClientRect()
          const hit = document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2)
          return {
            name: key.dataset.key ?? '?',
            height: Math.round(k.height),
            hitIsKey: !!hit && key.contains(hit),
          }
        })
      : []
    return {
      shellTop: Math.round(shell.getBoundingClientRect().top),
      shellRight: shell.getBoundingClientRect().right,
      barBottom: bar.getBoundingClientRect().bottom,
      barRight: bar.getBoundingClientRect().right,
      boxTop: box.getBoundingClientRect().top,
      boxRight: box.getBoundingClientRect().right,
      padLeft: p?.left ?? Number.NaN,
      padTop: p?.top ?? Number.NaN,
      padBottom: p ? Math.round(p.bottom) : Number.NaN,
      keys,
    }
  }, PAD_RIGHT)
}

test.describe('The practice shell (Gitea #51)', () => {
  test.describe.configure({ mode: 'serial' })
  const made: string[] = []

  test.beforeAll(async ({ request }) => {
    flagBefore = await setFlag(request, true)
  })
  test.afterAll(async ({ request }) => {
    if (flagBefore !== null) await setFlag(request, flagBefore)
    for (const id of made) await request.delete(`/api/players/${id}`).catch(() => {})
  })

  for (const part of PARTS) {
    test(`${part.name}: the box starts where the bar ends at every size`, async ({ page }) => {
      test.setTimeout(60_000)
      await page.setViewportSize(SIZES[0])
      made.push(await openSession(page, part))
      for (const size of SIZES) {
        await page.setViewportSize(size)
        await expectBoxUnderBar(page, `${part.name} ${size.width}x${size.height}`)
      }
    })
  }

  for (const part of PARTS) {
    test(`${part.name}: no floating abacus button; the pad's swap button is clear of every key, on both faces, at every size`, async ({
      page,
    }) => {
      test.setTimeout(90_000)
      await page.setViewportSize(SIZES[0])
      made.push(await openSession(page, part))
      // A44: the abacus is the pad's; the floating button leaves the session's screen
      await expect(page.locator('[data-component="my-abacus"][data-mode="button"]')).toHaveCount(0)
      const pad = page.locator('[data-component="answer-pad"]')
      const swap = pad.locator('[data-action="swap-answer-pad-face"]')
      const cells = pad.locator(
        '[data-element="answer-pad-key"], [data-element="answer-pad-abacus"]'
      )
      const sizes = [...SIZES, { width: 390, height: 664 }, { width: 820, height: 1180 }]
      for (const face of ['keys', 'abacus'] as const) {
        if ((await pad.getAttribute('data-face')) !== face) await swap.click()
        await expect(pad).toHaveAttribute('data-face', face)
        for (const size of sizes) {
          await page.setViewportSize(size)
          await expect(swap).toBeVisible()
          await expect
            .poll(
              async () => {
                const f = (await swap.boundingBox())!
                if (
                  f.x < 0 ||
                  f.y < 0 ||
                  f.x + f.width > size.width ||
                  f.y + f.height > size.height
                )
                  return `off screen ${JSON.stringify(f)}`
                const hits: string[] = []
                for (const k of await cells.all()) {
                  const b = await k.boundingBox()
                  if (!b) continue
                  const apart =
                    f.x + f.width <= b.x ||
                    b.x + b.width <= f.x ||
                    f.y + f.height <= b.y ||
                    b.y + b.height <= f.y
                  if (!apart)
                    hits.push(
                      `${(await k.getAttribute('data-key')) ?? 'abacus'} ${JSON.stringify(b)}`
                    )
                }
                return hits.length ? `${JSON.stringify(f)} over ${hits.join(', ')}` : 'clear'
              },
              { message: `${part.name} ${face} ${size.width}x${size.height}`, timeout: 5_000 }
            )
            .toBe('clear')
        }
        await page.setViewportSize(SIZES[0])
      }
      // Back to the keys for the next test's device (the choice is remembered)
      await swap.click()
      await expect(pad).toHaveAttribute('data-face', 'keys')
    })
  }

  test('with the focus banner in the bar, the box starts below it', async ({ page }) => {
    test.setTimeout(60_000)
    // The session mode answered as a progression whose next skill has a math sentence
    await page.route('**/api/curriculum/*/session-mode', async (route) => {
      const response = await route.fetch()
      const json = await response.json()
      json.sessionMode = {
        ...json.sessionMode,
        type: 'progression',
        nextSkill: {
          skillId: 'fiveComplements.4=5-1',
          displayName: '+4 = +5 - 1',
          description: '',
          hasMathSentence: true,
        },
      }
      await route.fulfill({ response, json })
    })
    await page.setViewportSize(SIZES[0])
    made.push(await openSession(page, PARTS[0]))
    await expect(page.locator('[data-element="focus-skill-banner"]')).toBeVisible()
    for (const size of SIZES) {
      await page.setViewportSize(size)
      await expectBoxUnderBar(page, `banner ${size.width}x${size.height}`)
    }
  })
  test.describe('a phone turned, by touch: the session has the screen (Gitea #54)', () => {
    test.use({
      viewport: { width: 667, height: 375 },
      userAgent: devices['iPhone 13'].userAgent,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    })

    test("no site bar, the pad at the box's right and every key under its own centre", async ({
      page,
    }) => {
      test.setTimeout(60_000)
      made.push(await openSession(page, PARTS[0]))
      const pad = page.locator(PAD_RIGHT)
      await expect(pad).toBeVisible()
      // The phone turned (667x375) and the smallest phone turned (568x320)
      for (const size of [
        { width: 667, height: 375 },
        { width: 568, height: 320 },
      ]) {
        await page.setViewportSize(size)
        const label = `${size.width}x${size.height}`
        await expect(async () => {
          const m = await shellLayout(page)
          // Each key is the thing under its centre: nothing (the site's bar,
          // the session bar) lies over it
          expect(
            m.keys.map((k) => k.name).filter((n) => /^[0-9]$/.test(n)),
            `${label}: the pad's ten digits`
          ).toHaveLength(10)
          expect(
            m.keys.filter((k) => !k.hitIsKey).map((k) => k.name),
            `${label}: keys with something else under their centre`
          ).toEqual([])
          expect(
            m.keys.filter((k) => k.height < 40).map((k) => k.name),
            `${label}: keys under 40 px tall`
          ).toEqual([])
          expect(m.shellTop, `${label}: the shell starts at the top`).toBe(0)
          expect(
            Math.abs(m.boxTop - m.barBottom),
            `${label}: the box starts where the bar ends`
          ).toBeLessThanOrEqual(1)
          expect(
            Math.abs(m.boxRight - m.padLeft),
            `${label}: the box ends at the pad`
          ).toBeLessThanOrEqual(1)
          expect(
            Math.abs(m.padTop - m.barBottom),
            `${label}: the pad starts where the bar ends`
          ).toBeLessThanOrEqual(1)
          expect(m.padBottom, `${label}: the pad reaches the bottom`).toBe(size.height)
          expect(
            Math.abs(m.barRight - size.width),
            `${label}: the bar spans the screen`
          ).toBeLessThanOrEqual(1)
        }).toPass({ timeout: 5000 })
        await expect(page.locator('[data-component="app-nav-bar"]')).toBeHidden()
      }

      // A phone held upright and a tablet: no site bar either, the shell at
      // the top under the session's one slim bar (plan of record A41)
      for (const size of [
        { width: 390, height: 844 },
        { width: 1180, height: 820 },
      ]) {
        await page.setViewportSize(size)
        await expect(page.locator('[data-component="app-nav-bar"]')).toBeHidden()
        await expect(async () => {
          const m = await shellLayout(page)
          expect(m.shellTop, `${size.width}x${size.height}: the shell starts at the top`).toBe(0)
        }).toPass({ timeout: 5000 })
      }
    })

    test('the bar stays over the box, and the pad keeps its region while paused', async ({
      page,
    }) => {
      test.setTimeout(60_000)
      made.push(await openSession(page, PARTS[0]))
      const pad = page.locator(PAD_RIGHT)
      await expect(pad).toBeVisible()

      // The finish time, next to the bar's rightmost, is the bar and not the pad
      await expect(page.locator('[data-element="session-eta"]')).toBeVisible({ timeout: 20_000 })
      const hit = await page.evaluate((padSelector) => {
        const bar = document.querySelector('[data-component="practice-sub-nav"]')!
        const eta = document
          .querySelector('[data-element="session-eta"]')!
          .getBoundingClientRect()
        const pad = document.querySelector(padSelector)!
        const el = document.elementFromPoint(eta.left + eta.width / 2, eta.top + eta.height / 2)
        return { inBar: !!el && bar.contains(el), inPad: !!el && pad.contains(el) }
      }, PAD_RIGHT)
      expect(hit.inPad, 'the finish time is not under the pad').toBe(false)
      expect(hit.inBar, 'the finish time is the bar').toBe(true)
      const atInput = await shellLayout(page)
      expect(
        Math.abs(atInput.shellRight - 667),
        'taking input: the shell spans the screen'
      ).toBeLessThanOrEqual(1)

      // The pause screen fills the box, not the bar; the pad stays drawn,
      // dimmed, so the box keeps its edge (no sideways jump)
      await page.locator('[data-element="session-controls"]').click()
      await page.getByRole('menuitem', { name: /Pause/ }).click()
      await expect(page.locator('[data-component="session-paused-modal"]')).toBeVisible()
      await expect(pad).toBeVisible()
      await expect(pad).toHaveAttribute('data-enabled', 'false')
      const centre = await page.evaluate(() => {
        const bar = document.querySelector('[data-component="practice-sub-nav"]')!
        const b = bar.getBoundingClientRect()
        const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
        return !!el && bar.contains(el)
      })
      expect(centre, "the bar's centre is the bar with the pause screen up").toBe(true)
      const paused = await shellLayout(page)
      expect(
        Math.abs(paused.boxRight - atInput.boxRight),
        'paused: the box keeps its right edge'
      ).toBeLessThanOrEqual(1)
      expect(
        Math.abs(paused.barRight - paused.shellRight),
        'paused: the bar spans the shell'
      ).toBeLessThanOrEqual(1)
      expect(
        Math.abs(paused.boxTop - paused.barBottom),
        'paused: the box starts where the bar ends'
      ).toBeLessThanOrEqual(1)
    })

    test('the game break has the full width', async ({ page, request }) => {
      test.setTimeout(90_000)
      const created = await page.request.post('/api/debug/practice-session', {
        data: { preset: 'game-break' },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const { playerId, sessionId, redirectUrl } = await created.json()
      made.push(String(playerId))
      await page.goto(redirectUrl)
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      const session = page.locator('[data-component="active-session"]')
      await expect(notice.or(session).first()).toBeVisible({ timeout: 20000 })
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()
      await expect(page.locator(PAD_RIGHT)).toBeVisible()
      // Answered on the pad, as a phone answers (a key on a keyboard would
      // hide the pad)
      await answerArithmetic(page, request, String(playerId), String(sessionId), { touch: true })
      await expect(page.locator('[data-component="part-transition-screen"]')).toBeVisible({
        timeout: 15000,
      })
      const changing = await shellLayout(page)
      expect(
        Math.abs(changing.boxRight - changing.padLeft),
        'the part change: the box still ends at the pad'
      ).toBeLessThanOrEqual(1)
      await page.locator('[data-action="skip-transition"]').click()
      await expect(page.locator('[data-component="game-break-screen"]')).toBeVisible({
        timeout: 15000,
      })
      const inBreak = await shellLayout(page)
      expect(
        Math.abs(inBreak.boxRight - 667),
        'the game break: the box spans the screen (the pad yields its region)'
      ).toBeLessThanOrEqual(1)
      // No nav bar, the site's or a game's own, and the game starts at the
      // session bar's bottom edge with nothing over it
      const game = page.locator('[data-component="game-break-screen"][data-phase="playing"]')
      await expect(game).toBeVisible({ timeout: 20000 })
      await expect(game.locator('*:visible').first()).toBeVisible({ timeout: 20000 })
      await expect(page.locator('[data-component="app-nav-bar"]:visible')).toHaveCount(0)
      const edges = await page.evaluate(() => {
        const bar = document.querySelector('[data-component="practice-sub-nav"]')!
        const playing = document.querySelector(
          '[data-component="game-break-screen"][data-phase="playing"]'
        )!
        const barBottom = bar.getBoundingClientRect().bottom
        const r = playing.getBoundingClientRect()
        const under = document.elementFromPoint(r.left + r.width / 2, barBottom + 2)
        return { barBottom, gameTop: r.top, gameOnTop: !!under && playing.contains(under) }
      })
      expect(
        Math.abs(edges.gameTop - edges.barBottom),
        "the game starts at the session bar's bottom edge"
      ).toBeLessThanOrEqual(1)
      expect(edges.gameOnTop, 'nothing lies over the top of the game').toBe(true)
    })

    // Every game a break can pick, from its first screen: the break picks at
    // random among the kid's enabled games, and a random pick opens on the
    // game's own setup. Enabling one game makes the pick that game.
    const BREAK_GAMES: {
      game: string
      start: (page: Page) => ReturnType<Page['locator']>
      play: string
      /** What the game shows next, on screen too */
      next?: string
    }[] = [
      {
        game: 'matching',
        start: (p) => p.locator('[data-action="start-game"]'),
        play: '[data-component="matching-card"]',
      },
      {
        game: 'music-matching',
        start: (p) => p.locator('[data-action="start-game"]'),
        play: '[data-component="matching-card"]',
      },
      {
        game: 'memory-quiz',
        start: (p) => p.getByRole('button', { name: 'Start Quiz' }),
        play: '.abacus-3d-container svg',
        // After the cards, a phone's digits to answer with
        next: '[data-element="on-screen-digits"]',
      },
      {
        game: 'type-racer-jr',
        start: (p) => p.locator('[data-action="start-game"]'),
        play: '[data-component="OnScreenKeyboard"]',
      },
      {
        game: 'know-your-world',
        start: (p) => p.locator('[data-action="start-game"]'),
        // Its prompt (the map itself: its own test below)
        play: '[data-element="floating-prompt"]',
      },
    ]

    /** Whether every box the selector matches lies on screen, under the bar */
    const allOnScreen = (page: Page, selector: string) =>
      page.evaluate((selector) => {
        const bar = document.querySelector('[data-component="practice-sub-nav"]')!
        const top = bar.getBoundingClientRect().bottom - 1
        const boxes = Array.from(document.querySelectorAll(selector)).map((e) =>
          e.getBoundingClientRect()
        )
        if (boxes.length === 0) return 'none'
        const off = boxes.filter(
          (b) =>
            b.top < top || b.bottom > innerHeight + 1 || b.left < -1 || b.right > innerWidth + 1
        )
        return off.length === 0
          ? 'on screen'
          : off.map((b) => `${Math.round(b.top)}-${Math.round(b.bottom)}`).join(' ')
      }, selector)

    async function openBreak(
      page: Page,
      request: APIRequestContext,
      game: string,
      layout: 'landscape' | 'portrait' = 'landscape'
    ) {
      const created = await page.request.post('/api/debug/practice-session', {
        data: { preset: 'game-break' },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const { playerId, sessionId, redirectUrl } = await created.json()
      made.push(String(playerId))
      const db = createClient({ url: 'file:./data/sqlite.db' })
      const row = await db.execute({
        sql: 'SELECT game_break_settings FROM session_plans WHERE id = ?',
        args: [sessionId],
      })
      const settings = JSON.parse(String(row.rows[0].game_break_settings))
      await db.execute({
        sql: 'UPDATE session_plans SET game_break_settings = ? WHERE id = ?',
        args: [
          JSON.stringify({ ...settings, selectedGame: 'random', enabledGames: [game] }),
          sessionId,
        ],
      })
      db.close()
      await page.goto(redirectUrl)
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      const session = page.locator('[data-component="active-session"]')
      await expect(notice.or(session).first()).toBeVisible({ timeout: 20000 })
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()
      const placement = layout === 'landscape' ? 'right' : 'below'
      await expect(
        page.locator(`[data-component="answer-pad"][data-placement="${placement}"]`)
      ).toBeVisible()
      await answerArithmetic(page, request, String(playerId), String(sessionId), { touch: true })
      await page.locator('[data-action="skip-transition"]').click({ timeout: 15000 })
      return { sessionId: String(sessionId) }
    }

    for (const { game, start, play, next } of BREAK_GAMES) {
      test(`the break's ${game}: its start is on screen, and its game fits`, async ({
        page,
        request,
      }) => {
        test.setTimeout(120_000)
        await openBreak(page, request, game)
        const startControl = start(page)
        await expect(startControl).toBeVisible({ timeout: 30000 })
        // On screen without a scroll: the start is what a finger lands on
        await expect
          .poll(() =>
            startControl.evaluate((el) => {
              const r = el.getBoundingClientRect()
              const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1)
              const y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1)
              return el.contains(document.elementFromPoint(x, y))
            })
          )
          .toBe(true)
        await startControl.tap()
        await expect(startControl).toHaveCount(0, { timeout: 15000 })
        await expect.poll(() => allOnScreen(page, play), { timeout: 15000 }).toBe('on screen')
        if (next)
          await expect.poll(() => allOnScreen(page, next), { timeout: 60000 }).toBe('on screen')
      })
    }

    test("the break's know-your-world: the map has the box, and a tap on it finds", async ({
      page,
      request,
    }) => {
      test.setTimeout(120_000)
      await openBreak(page, request, 'know-your-world')
      // Only the biggest countries, so the one to find is a finger's size (a
      // tiny one, Lebanon or Lesotho, is a matter of the game's own precision)
      await page.locator('button[title="Show only Major"]').tap({ timeout: 30000 })
      await expect(page.locator('[data-option][data-in-range="true"]')).toHaveCount(1)
      await page.locator('[data-action="start-game"]').tap()
      const prompt = '[data-element="floating-prompt"]'
      await expect.poll(() => allOnScreen(page, prompt), { timeout: 15000 }).toBe('on screen')
      // The map is drawn in the room the break gives it: it reaches from the
      // prompt's room (the map's safe zone top) down to the bottom of its box,
      // with nothing kept for an arcade nav. Sideways the world map is limited
      // by height, so its drawn height is that whole room.
      const layout = () =>
        page.evaluate(() => {
          const box = document.querySelector(
            '[data-component="game-break-screen"][data-phase="playing"]'
          )!
          const map = document.querySelector('[data-component="map-renderer"]')!
          const promptBox = document.querySelector('[data-element="floating-prompt"]')!
          let top = Infinity
          let bottom = -Infinity
          for (const path of Array.from(
            document.querySelectorAll('[data-component="map-renderer"] path[data-region-id]')
          )) {
            const r = path.getBoundingClientRect()
            if (r.width < 1) continue
            top = Math.min(top, r.top)
            bottom = Math.max(bottom, r.bottom)
          }
          const b = box.getBoundingClientRect()
          const m = map.getBoundingClientRect()
          const room = m.height - Number(map.getAttribute('data-safe-zone-top'))
          return {
            shortOfRoom: Math.round(room - (bottom - top)),
            clearOfPrompt: promptBox.getBoundingClientRect().bottom <= top + 1,
            inBox: top >= b.top - 1 && bottom <= b.bottom + 1,
            // The game is the box's size: a drag on the map has nothing to scroll
            boxScrolls: box.scrollHeight > box.clientHeight + 1,
          }
        })
      await expect
        .poll(async () => (await layout()).shortOfRoom, { timeout: 15000 })
        .toBeLessThanOrEqual(2)
      expect(await layout()).toMatchObject({ clearOfPrompt: true, inBox: true, boxScrolls: false })

      // A finger on the region the prompt asks for finds it
      const remaining = page.locator('[data-element="remaining-count"]')
      const before = await remaining.innerText()
      const target = page.locator(
        `[data-component="map-renderer"] path[data-region-id="${await page
          .locator(prompt)
          .getAttribute('data-prompt-region')}"]`
      )
      // The map eases into place: aim once it is still
      let last = ''
      await expect
        .poll(async () => {
          const box = JSON.stringify(await target.boundingBox())
          const still = box === last
          last = box
          return still
        })
        .toBe(true)
      const at = await page.evaluate(() => {
        const id = document
          .querySelector('[data-element="floating-prompt"]')!
          .getAttribute('data-prompt-region')
        const path = document.querySelector(
          `[data-component="map-renderer"] path[data-region-id="${id}"]`
        ) as SVGPathElement
        // The point deepest inside the region's own fill: its box's middle may
        // be sea, or an island of it (Spain's Canaries)
        const b = path.getBBox()
        const N = 30
        const inside: { x: number; y: number }[] = []
        const outside: { x: number; y: number }[] = []
        for (let i = 0; i <= N; i++)
          for (let j = 0; j <= N; j++) {
            const p = { x: b.x + (b.width * i) / N, y: b.y + (b.height * j) / N }
            ;(path.isPointInFill(new DOMPoint(p.x, p.y)) ? inside : outside).push(p)
          }
        let best = { x: 0, y: 0, d: -1 }
        for (const p of inside) {
          const d = Math.min(
            Number.POSITIVE_INFINITY,
            ...outside.map((q) => Math.hypot(p.x - q.x, p.y - q.y))
          )
          if (d > best.d) best = { ...p, d }
        }
        const s = new DOMPoint(best.x, best.y).matrixTransform(path.getScreenCTM()!)
        return { x: s.x, y: s.y, found: best.d >= 0 }
      })
      expect(at.found, 'a point inside the region to find').toBe(true)
      await page.touchscreen.tap(at.x, at.y)
      // Found: the count drops
      await expect(remaining).not.toHaveText(before, { timeout: 15000 })
    })

    for (const [width, height, layout] of [
      [667, 375, 'landscape'],
      [390, 844, 'portrait'],
    ] as const) {
      test(`the break's know-your-world at ${width}x${height}: a finger dragged on the map magnifies the spot under it`, async ({
        page,
        request,
      }) => {
        test.setTimeout(120_000)
        await page.setViewportSize({ width, height })
        await openBreak(page, request, 'know-your-world', layout)
        await page.locator('[data-action="start-game"]').tap({ timeout: 30000 })
        const map = page.locator('[data-component="map-renderer"]')
        await expect(page.locator('[data-element="floating-prompt"]')).toBeVisible()
        // The map's middle, below the prompt's room: the game's box sits
        // under the practice bar, so page and box coordinates differ here
        const from = await map.evaluate((el) => {
          const r = el.getBoundingClientRect()
          const top = r.top + Number(el.getAttribute('data-safe-zone-top'))
          return { x: r.left + r.width / 2 - 30, y: (top + r.bottom) / 2 }
        })
        const cdp = await page.context().newCDPSession(page)
        const touch = (type: string, x: number, y: number) =>
          cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
          })
        await touch('touchStart', from.x, from.y)
        const to = { x: from.x + 60, y: from.y + 10 }
        for (let i = 1; i <= 6; i++)
          await touch('touchMove', from.x + (60 * i) / 6, from.y + (10 * i) / 6)
        // The magnifier's mark on the map is centred on the finger
        const indicator = page.locator('[data-element="magnifier-indicator"]')
        await expect
          .poll(async () => {
            const b = await indicator.boundingBox()
            if (!b) return 'no magnifier'
            return Math.round(Math.hypot(b.x + b.width / 2 - to.x, b.y + b.height / 2 - to.y))
          })
          .toBeLessThanOrEqual(3)
        await touch('touchEnd', to.x, to.y)
      })
    }

    test("the break's know-your-world: a finger resting on the map leaves the hidden magnifier out of the tap", async ({
      page,
      request,
    }) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width: 667, height: 375 })
      await openBreak(page, request, 'know-your-world', 'landscape')
      await page.locator('[data-action="start-game"]').tap({ timeout: 30000 })
      const map = page.locator('[data-component="map-renderer"]')
      await expect(page.locator('[data-element="floating-prompt"]')).toBeVisible()
      const at = await map.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const top = r.top + Number(el.getAttribute('data-safe-zone-top'))
        return { x: r.left + r.width / 2, y: (top + r.bottom) / 2 }
      })
      // A finger down mounts the magnifier, unseen until the finger moves.
      // Unseen, it must let the tap through to the region under it: its
      // resting place (the box's top-left) can reach under the finger, and
      // a tap on Canada there found nothing
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
      const magnifier = page.locator('[data-element="magnifier"]')
      await expect(magnifier).toBeAttached()
      await expect(magnifier).toHaveCSS('opacity', '0')
      await expect(magnifier).toHaveCSS('pointer-events', 'none')
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    })

    test("know-your-world in a break, watched through a share link: the map shows in the watcher's view", async ({
      page,
      request,
      browser,
    }) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width: 390, height: 844 })
      const { sessionId } = await openBreak(page, request, 'know-your-world', 'portrait')
      await page.locator('[data-action="start-game"]').tap({ timeout: 30000 })
      await expect(page.locator('[data-element="floating-prompt"]')).toBeVisible()
      // The watcher's view grows with its content, so it gives the game no
      // height: the game must still have one, in its place under the
      // observer's own header
      const share = await page.request.post(`/api/sessions/${sessionId}/share`, {
        data: { expiresIn: '1h' },
      })
      expect(share.ok(), await share.text()).toBeTruthy()
      const { token } = (await share.json()) as { token: string }
      const watcher = await browser.newContext({
        storageState: { cookies: [], origins: [] },
        viewport: { width: 390, height: 844 },
      })
      try {
        const view = await watcher.newPage()
        await view.goto(`/observe/${token}`)
        const spectator = view.locator('[data-element="game-break-spectator"]')
        const map = spectator.locator('[data-component="map-renderer"]')
        await expect(map).toBeAttached({ timeout: 30000 })
        const boxes = async () => {
          const s = await spectator.boundingBox()
          const m = await map.boundingBox()
          if (!s || !m) return 'not drawn'
          return {
            mapTall: m.height >= 300,
            inSpectator: m.y >= s.y - 1 && m.y + m.height <= s.y + s.height + 1,
          }
        }
        await expect.poll(boxes, { timeout: 15000 }).toEqual({ mapTall: true, inSpectator: true })
      } finally {
        await watcher.close()
      }
    })

    test("the break's memory quiz, phone upright: the digits are on screen and a tap enters one", async ({
      page,
      request,
    }) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width: 390, height: 844 })
      await openBreak(page, request, 'memory-quiz', 'portrait')
      await page.getByRole('button', { name: 'Start Quiz' }).tap({ timeout: 30000 })
      const digits = '[data-element="on-screen-digits"] button'
      await expect.poll(() => allOnScreen(page, digits), { timeout: 60000 }).toBe('on screen')
      // The answer screen fits the break's width: nothing runs past its right edge
      const playing = page.locator('[data-component="game-break-screen"][data-phase="playing"]')
      expect(
        await playing.evaluate((box) =>
          [box, ...Array.from(box.querySelectorAll('*'))]
            .filter((e) => e.scrollWidth > e.clientWidth + 1)
            .filter((e) => getComputedStyle(e).overflowX !== 'visible')
            .map((e) => `${e.tagName} ${e.clientWidth}/${e.scrollWidth}`)
        ),
        'no sideways scroll in the answer screen'
      ).toEqual([])
      const typed = page.locator('[data-element="typed-input"]')
      const counts = page.locator('[data-element="quiz-counts"]')
      const before = await counts.innerText()
      await page.locator(digits).filter({ hasText: /^7$/ }).tap()
      // The digit shows in the input, or (a whole number) is taken at once
      await expect
        .poll(
          async () =>
            (await typed.innerText()).includes('7') || (await counts.innerText()) !== before
        )
        .toBe(true)
    })

    test("the break's constant explorer fills its box with no scroll", async ({
      page,
      request,
    }) => {
      test.setTimeout(120_000)
      await openBreak(page, request, 'constant-explorer')
      const playing = page.locator('[data-component="game-break-screen"][data-phase="playing"]')
      await expect(playing.locator('canvas, svg').first()).toBeVisible({ timeout: 30000 })
      expect(
        await playing.evaluate((el) => el.scrollHeight - el.clientHeight),
        'nothing below the box'
      ).toBeLessThanOrEqual(1)
    })
  })
})
