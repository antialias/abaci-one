/**
 * Read the abacus (practice-kinds K7) in a real session: a plan holding
 * Abacus then Read the abacus, the game break between them, one wrong read
 * on purpose. The server judges every try and stores the part's level on
 * each; the wrong read comes back in a retry round; the summary follows the
 * last part with no game after it.
 *
 * Turns `practice_kinds.read_abacus` on for the run and puts it back after (off
 * when it had no row: none is left enabled).
 *
 *   BASE_URL=http://localhost:3032 npx playwright test read-abacus-part --workers=1
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { answerArithmetic } from './helpers/answerArithmetic'

const FLAG = 'practice_kinds.read_abacus'
const SHOTS = process.env.K7_SHOTS_DIR

interface ReadItem {
  itemId: string
  value: number
  columns: number
}
interface Part {
  kind?: string
  presentation?: string
  gameAfter?: boolean
  slots?: unknown[]
  content?: { level: number; items: ReadItem[] }
}
interface Result {
  partNumber: number
  slotId?: string
  itemId?: string
  isCorrect: boolean
  studentAnswer: number
  kind?: 'first' | 'retry' | 'do_over'
  round?: number
  payload?: { kind?: string; level?: number; item?: { value: number }; again?: number }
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

/** Reads the shown number: right, or one more than it (wrong) */
async function answerRead(page: Page, right: boolean, last = false) {
  const session = page.locator('[data-component="active-session"][data-kind="read_abacus"]')
  const item = session.locator('[data-element="problem-container"]')
  await expect(session).toHaveAttribute('data-phase', 'inputting', { timeout: 15000 })
  await expect(session.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  const value = Number(await item.getAttribute('data-correct-answer'))
  const typed = String(right ? value : value + 1)
  for (const digit of typed) await page.keyboard.press(digit)
  await expect(session.locator('[data-element="read-abacus-answer"]')).toHaveText(
    Number(typed).toLocaleString('en-US')
  )
  await page.keyboard.press('Enter')
  // A part's (or the session's) last try goes straight on to what follows
  if (last) return value
  const verdict = session.locator(
    `[data-element="read-abacus-answer"][data-verdict="${right ? 'correct' : 'incorrect'}"]`
  )
  await expect(verdict.first()).toBeVisible({ timeout: 15000 })
  return value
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

test.describe('Read the abacus in a session (K7)', () => {
  test.setTimeout(120_000)
  test.beforeAll(async ({ request }) => {
    flagBefore = await setFlag(request, true)
  })
  test.afterAll(async ({ request }) => {
    await restoreFlag(request)
  })

  test('abacus → break → read the abacus with one wrong read → summary', async ({
    page,
    request,
  }) => {
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'read-abacus' },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, sessionId, redirectUrl } = await created.json()
    try {
      const plan = await getPlan(request, playerId, sessionId)
      expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual(['arithmetic', 'read_abacus'])
      const read = plan.parts[1]
      expect(read.presentation).toBe('static')
      const level = read.content?.level
      expect(level).toBeGreaterThanOrEqual(1)
      const items = read.content?.items ?? []
      expect(items).toHaveLength(2)
      for (const it of items) expect(String(it.value)).toHaveLength(it.columns)

      await page.goto(redirectUrl)
      await page.waitForLoadState('networkidle')
      for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
        await answerArithmetic(page, request, playerId, sessionId)
      }

      // Abacus → the transition, then the break the plan puts after part 1
      const transition = page.locator('[data-component="part-transition-screen"]')
      await expect(transition).toBeVisible({ timeout: 15000 })
      await page.locator('[data-action="skip-transition"]').click()
      await expect(page.locator('[data-component="game-break-screen"]')).toBeVisible({
        timeout: 15000,
      })
      await page.locator('[data-action="skip-break"]').click()

      // The read part needs no abacus in the hand: put it aside
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      await expect(notice).toBeVisible({ timeout: 15000 })
      await expect(notice.locator('[data-element="abacus-action"]')).toHaveText(
        /Put your abacus aside/
      )
      await shot(page, 'e2e-transition')
      await page.locator('[data-action="continue-abacus-notice"]').click()

      // Item 1 wrong, item 2 right, then item 1 again in the retry round
      const first = await answerRead(page, false)
      await answerRead(page, true)
      await expect(page.locator('[data-element="retry-indicator"]')).toBeVisible({
        timeout: 15000,
      })
      const again = await answerRead(page, true, true)
      expect(again).toBe(first)

      // No game after the last part: the summary
      await expect(page.locator('[data-component="practice-summary-page"]')).toBeVisible({
        timeout: 30_000,
      })
      await expect(page.locator('[data-component="game-break-screen"]')).toHaveCount(0)

      const server = await getPlan(request, playerId, sessionId)
      expect(server.status).toBe('completed')
      expect((server.breaks ?? []).map((b) => b.afterPartIndex)).toEqual([0])

      // Every read try: the server's verdict, the part's level on its payload
      const tries = server.results.filter((r) => r.partNumber === 2)
      expect(tries).toHaveLength(3)
      for (const t of tries) {
        expect(t.payload?.kind).toBe('read_abacus')
        expect(t.payload?.level).toBe(level)
        expect(t.isCorrect).toBe(t.studentAnswer === t.payload?.item?.value)
      }
      expect(tries.map((t) => [t.kind, t.isCorrect])).toEqual([
        ['first', false],
        ['first', true],
        ['retry', true],
      ])
      expect(tries[0].studentAnswer).toBe(first + 1)

      // The part's line in the session's report, and on the summary
      const report = await request.get(
        `/api/curriculum/${playerId}/sessions/plans/${sessionId}/report`
      )
      expect(report.ok()).toBeTruthy()
      const { parts } = (await report.json()).report as {
        parts: { kind: string; presentation: string; tries: number; problems: number }[]
      }
      expect(parts[1]).toMatchObject({
        kind: 'read_abacus',
        presentation: 'static',
        problems: 2,
        tries: 3,
        firstTryCorrect: 1,
        fixedInRetries: 1,
        unresolved: 0,
      })
      const summary = page.locator('[data-component="practice-summary-page"]')
      await expect(summary).toContainText('Read the abacus')
      // A misread fixed in a retry is no "Perfect!"
      await expect(summary.locator('[data-component="problems-to-review-panel"]')).toBeVisible()
      await expect(summary.locator('[data-section="all-correct"]')).toHaveCount(0)
      // All Problems names the read part and draws its cells
      await summary.getByText(/All Session Problems/).click()
      const readSection = summary.locator('[data-section="part-2"]')
      await expect(readSection.locator('h3')).toContainText('Read the abacus')
      await expect(readSection.locator('[data-component="read-abacus-item-card"]')).toHaveCount(2)
      await shot(page, 'e2e-summary')
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })
  test('Abacus → Read → Visualize: the dots, "Back to #N" and browse count every kind', async ({
    page,
    request,
  }) => {
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'read-abacus-three' },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, sessionId, redirectUrl } = await created.json()
    try {
      const plan = await getPlan(request, playerId, sessionId)
      expect(plan.parts.map((p) => p.kind ?? 'arithmetic')).toEqual([
        'arithmetic',
        'read_abacus',
        'arithmetic',
      ])
      const counts = plan.parts.map((p) => p.slots?.length ?? p.content?.items.length ?? 0)
      expect(counts).toEqual([2, 2, 2])

      await page.goto(redirectUrl)
      await page.waitForLoadState('networkidle')
      for (let i = 0; i < counts[0]; i++) await answerArithmetic(page, request, playerId, sessionId)
      await throughBreak(page)
      await answerRead(page, true)
      // The part's last try goes straight on to its transition
      await answerRead(page, true, true)
      await throughBreak(page)
      // Visualize #1 answered: the kid is on Visualize #2, dot 6
      await answerArithmetic(page, request, playerId, sessionId)
      const onDot = counts[0] + counts[1] + 1
      await expect(
        page.locator(`[data-linear-index="${onDot}"][data-status="current"]`)
      ).toBeVisible()

      // Browse opens on the kid's own dot, and shows that Visualize problem
      await page.locator('[data-action="toggle-browse"]').click()
      const browse = page.locator('[data-component="browse-mode-view"]')
      await expect(browse).toHaveAttribute('data-browse-index', String(onDot))
      const visualize = plan.parts[2].slots as { problem: { terms: number[] } }[]
      const termsShown = async () =>
        (await browse.locator('[data-element="term-display"]').allTextContents()).map((t) =>
          t.replace(/\D/g, '')
        )
      await expect(browse).toContainText('This is your current practice problem')
      expect(await termsShown()).toEqual(visualize[1].problem.terms.map((t) => String(Math.abs(t))))

      // A Visualize dot shows its Visualize problem; a read dot its picture
      await page.locator(`[data-linear-index="${onDot - 1}"]`).click()
      await expect(browse).toHaveAttribute('data-browse-index', String(onDot - 1))
      expect(await termsShown()).toEqual(visualize[0].problem.terms.map((t) => String(Math.abs(t))))
      await page.locator(`[data-linear-index="${counts[0]}"]`).click()
      const readCard = browse.locator('[data-component="read-abacus-item-card"]')
      await expect(readCard).toHaveAttribute(
        'data-value',
        String(plan.parts[1].content?.items[0].value)
      )
      await shot(page, 'browse-read')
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
  test('level 5: the picture outlasts a part transition, waits for the slide, and Again shows it once more', async ({
    page,
    request,
  }) => {
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'read-abacus-level5' },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, sessionId, redirectUrl } = await created.json()
    try {
      const plan = await getPlan(request, playerId, sessionId)
      expect(plan.parts[1].content?.level).toBe(5)
      await page.goto(redirectUrl)
      await page.waitForLoadState('networkidle')
      for (let i = 0; i < (plan.parts[0].slots?.length ?? 0); i++) {
        await answerArithmetic(page, request, playerId, sessionId)
      }

      // No game between the parts: the transition covers the read item
      // until its own countdown ends (7 s, past the 3 s the picture shows)
      const transition = page.locator('[data-component="part-transition-screen"]')
      await expect(transition).toBeVisible({ timeout: 15000 })
      await expect(transition).toBeHidden({ timeout: 20000 })
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()

      const session = page.locator('[data-component="active-session"][data-kind="read_abacus"]')
      await expect(session).toHaveAttribute('data-level', '5')
      const frame = session.locator('[data-element="read-abacus-frame"]')
      await expect(frame).toHaveAttribute('data-picture', 'shown')
      // ...and hides once the kid has seen it for its 3 s
      await expect(frame).toHaveAttribute('data-picture', 'hidden', { timeout: 8000 })

      // Every change of the picture's state from here, with whether the old
      // item is still sliding out and when, read in the page as it happens
      await page.evaluate(() => {
        const log: {
          picture: string | null
          value: string | null
          again: string | null
          sliding: boolean
          leaving: string | null
          at: number
        }[] = []
        ;(window as unknown as { readLog: typeof log }).readLog = log
        let last = ''
        new MutationObserver(() => {
          const f = document.querySelector('[data-element="read-abacus-frame"]')
          const item = document.querySelector('[data-element="problem-container"]')
          const entry = {
            picture: f?.getAttribute('data-picture') ?? null,
            value: item?.getAttribute('data-correct-answer') ?? null,
            again: f?.getAttribute('data-again') ?? null,
            sliding: document.querySelector('[data-element="outgoing-problem"]') !== null,
            leaving:
              document
                .querySelector('[data-element="outgoing-picture"]')
                ?.getAttribute('data-picture') ?? null,
            at: performance.now(),
          }
          const key = `${entry.picture}|${entry.value}|${entry.again}|${entry.sliding}|${entry.leaving}`
          if (key === last) return
          last = key
          log.push(entry)
        }).observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-picture', 'data-again'],
        })
      })

      // Hidden, the abacus is still there: its rods are seen, its beads are not
      // (A38.1; the drawing's own class names, which the picture's rule leans on)
      await expect(frame.locator('.column-post').first()).toBeVisible()
      expect(await frame.locator('.abacus-bead').count()).toBeGreaterThan(0)
      await expect(frame.locator('.abacus-bead:visible')).toHaveCount(0)

      // Again, beside the answer and off the abacus, shows the beads once more
      // for 3 s (A38, A38.1). Nothing is asserted inside those 3 s: the page's
      // log says they were shown
      const again = session.locator('[data-action="read-abacus-again"]')
      await expect(again).toHaveText('Again')
      const [againBox, frameBox] = [await again.boundingBox(), await frame.boundingBox()]
      expect(againBox && frameBox && againBox.y >= frameBox.y + frameBox.height).toBe(true)
      await again.click()
      await expect(frame).toHaveAttribute('data-again', '1')
      await expect(frame).toHaveAttribute('data-picture', 'hidden', { timeout: 8000 })
      await expect(again).toBeVisible()

      const firstValue = await answerRead(page, true)
      // The second item: no picture while it slides in, then its whole 3 s
      await expect(session).toHaveAttribute('data-phase', 'inputting', { timeout: 15000 })
      await expect(session.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
      await expect(frame).toHaveAttribute('data-picture', 'hidden', { timeout: 8000 })
      const secondValue = plan.parts[1].content?.items[1].value
      const log = (await page.evaluate(
        () => (window as unknown as { readLog: unknown }).readLog
      )) as {
        picture: string
        value: string
        again: string
        sliding: boolean
        leaving: string
        at: number
      }[]
      // The first item's look again: shown once more, with its count, before it hid
      const firstLog = log.filter((e) => e.value === String(firstValue))
      const lookedAt = firstLog.findIndex((e) => e.picture === 'shown' && e.again === '1')
      expect(lookedAt, JSON.stringify(log)).toBeGreaterThanOrEqual(0)
      expect(
        firstLog.slice(lookedAt).some((e) => e.picture === 'hidden'),
        JSON.stringify(log)
      ).toBe(true)
      const second = log.filter((e) => e.value === String(secondValue))
      const duringSlide = second.filter((e) => e.sliding)
      expect(duringSlide.length, JSON.stringify(log)).toBeGreaterThan(0)
      for (const e of duringSlide) expect(e.picture, JSON.stringify(log)).toBe('waiting')
      // …and the first item's picture is not seen as it slides out
      for (const e of duringSlide) expect(e.leaving, JSON.stringify(log)).toBe('hidden')
      const shownAt = second.find((e) => !e.sliding && e.picture === 'shown')
      const hiddenAt = second.find((e) => e.picture === 'hidden')
      expect(shownAt, JSON.stringify(log)).toBeDefined()
      expect(hiddenAt, JSON.stringify(log)).toBeDefined()
      // Level 5's whole 3 s, less a frame or two of the observer's own delay
      expect(hiddenAt!.at - shownAt!.at).toBeGreaterThan(2900)

      await answerRead(page, true, true)
      await expect(page.locator('[data-component="practice-summary-page"]')).toBeVisible({
        timeout: 30_000,
      })

      // The first try used Again once and is still right; the second did not
      const server = await getPlan(request, playerId, sessionId)
      const tries = server.results.filter((r) => r.partNumber === 2)
      expect(tries.map((t) => [t.payload?.item?.value, t.isCorrect, t.payload?.again])).toEqual([
        [firstValue, true, 1],
        [secondValue, true, undefined],
      ])
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })

  test.describe('on a small phone', () => {
    test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true })

    test('a level that hides: Again is on the screen, clear of the floating abacus, and a tap shows the beads (A38.1)', async ({
      page,
      request,
    }) => {
      const created = await request.post('/api/debug/practice-session', {
        data: { preset: 'read-abacus-2s' },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const { playerId, redirectUrl } = await created.json()
      try {
        await page.goto(redirectUrl)
        const session = page.locator('[data-component="active-session"][data-kind="read_abacus"]')
        await expect(session).toHaveAttribute('data-level', '7', { timeout: 30_000 })
        const frame = session.locator('[data-element="read-abacus-frame"]')
        await expect(frame).toHaveAttribute('data-picture', 'hidden', { timeout: 15_000 })
        const again = session.locator('[data-action="read-abacus-again"]')
        await expect(again).toBeVisible()

        const box = await again.boundingBox()
        expect(box).not.toBeNull()
        const a = box!
        expect(a.x).toBeGreaterThanOrEqual(0)
        expect(a.x + a.width).toBeLessThanOrEqual(360)
        expect(Math.min(a.width, a.height)).toBeGreaterThanOrEqual(44)
        // The floating abacus button keeps the card's bottom right corner
        const floating = page.locator('[data-component="my-abacus"]')
        for (let i = 0; i < (await floating.count()); i++) {
          const f = await floating.nth(i).boundingBox()
          if (!f) continue
          const apart =
            a.x + a.width <= f.x ||
            f.x + f.width <= a.x ||
            a.y + a.height <= f.y ||
            f.y + f.height <= a.y
          expect(apart, `Again ${JSON.stringify(a)} under ${JSON.stringify(f)}`).toBe(true)
        }

        await again.tap()
        await expect(frame).toHaveAttribute('data-again', '1')
      } finally {
        await request.delete(`/api/players/${playerId}`).catch(() => {})
      }
    })
  })
})
