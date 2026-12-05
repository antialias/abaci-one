/**
 * The problem fills the screen the answer pad leaves (input step 3, plan of
 * record A42): an Abacus column of eight 3-digit numbers shows every row
 * with no scroll, its digits the sheet's packed column's (about 30px on a
 * phone home-screen icon, 21px in phone Safari, 32px on an iPad upright,
 * within 3px either way), the purpose tag in the card's corner off the
 * column. No floating abacus button on the session's screen (A44: the
 * abacus is the answer pad's). A Visualize column and a Times tables line
 * (wide and short) keep off the tag upright and sideways.
 * Photographs each size to PROBLEM_FILLS_SHOTS (default /tmp/problem-fills-shots).
 *
 *   PORT=3041 npx playwright test e2e/problem-fills.spec.ts --reporter=line
 */
import { mkdirSync } from 'node:fs'
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

const SHOTS = process.env.PROBLEM_FILLS_SHOTS ?? '/tmp/problem-fills-shots'
const TERMS = [234, 567, 890, 345, 678, 901, 234, 567]

const SIZES = [
  { width: 390, height: 844, digits: 30 },
  { width: 390, height: 664, digits: 21 },
  { width: 820, height: 1180, digits: 32 },
]
/** Sizes below the sheet's: their digits are measured and reported, not held to a size */
const REPORTED = [
  { width: 375, height: 548 },
  { width: 667, height: 375 },
]
/** The sheet's sizes, within this many px either way */
const SLACK = 3
/** The other kinds' paths: a phone upright and turned */
const PHONES = [
  { width: 390, height: 844 },
  { width: 667, height: 375 },
]

type Box = { x: number; y: number; w: number; h: number }
const apart = (a: Box, b: Box) =>
  a.x + a.w <= b.x + 0.5 ||
  b.x + b.w <= a.x + 0.5 ||
  a.y + a.h <= b.y + 0.5 ||
  b.y + b.h <= a.y + 0.5

/** The cells' and the type's size transitions (0.2s) settled after a resize */
async function settle(page: Page) {
  await page.waitForFunction(() =>
    document
      .querySelector('[data-section="problem-area"]')!
      .getAnimations({ subtree: true })
      .every((x) => x.playState !== 'running')
  )
}

/** The boxes of the card's tag, the item, the pad, and the floating button (none, A44) */
async function boxes(page: Page, item: string) {
  return page.evaluate((itemSel) => {
    const box = (el: Element | null) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    }
    const area = document.querySelector('[data-section="problem-area"]')!
    return {
      tag: box(area.querySelector('[data-element="purpose-retry-container"]')),
      item: box(area.querySelector(itemSel)),
      fab: box(document.querySelector('[data-component="my-abacus"][data-mode="button"]')),
      pad: box(document.querySelector('[data-component="answer-pad"]')),
    }
  }, item)
}

async function openSession(page: Page, redirectUrl: string) {
  await page.goto(redirectUrl)
  const notice = page.locator('[data-component="abacus-notice-screen"]')
  const session = page.locator('[data-component="active-session"]')
  await expect(notice.or(session).first()).toBeVisible({ timeout: 20_000 })
  if (await notice.isVisible()) await page.locator('[data-action="continue-abacus-notice"]').click()
  await expect(page.locator('[data-component="answer-pad"]')).toBeVisible({ timeout: 20_000 })
}

/** The item off the tag (and off the pad, when asked), and no floating button, at each phone size */
async function expectClear(page: Page, name: string, item: string, tag: boolean, offPad = false) {
  for (const size of PHONES) {
    const label = `${name} ${size.width}x${size.height}`
    await page.setViewportSize(size)
    await expect(page.locator(`[data-section="problem-area"] ${item}`)).toBeVisible()
    await settle(page)
    const m = await boxes(page, item)
    expect(m.item, `${label}: the item drawn`).not.toBeNull()
    expect(m.fab, `${label}: no floating abacus button`).toBeNull()
    if (offPad) {
      // The line fits itself to its region over the frames after a turn
      await expect(async () => {
        const now = await boxes(page, item)
        expect(now.pad, `${label}: the pad drawn`).not.toBeNull()
        expect(apart(now.item!, now.pad!), `${label}: the item off the pad`).toBe(true)
      }).toPass({ timeout: 5_000 })
    }
    if (tag) {
      expect(m.tag, `${label}: the tag drawn`).not.toBeNull()
      expect(apart(m.tag!, m.item!), `${label}: the tag off the item`).toBe(true)
    }
    await page.screenshot({ path: `${SHOTS}/${name}-${size.width}x${size.height}.png` })
  }
}

async function setFlag(request: APIRequestContext, key: string, enabled: boolean) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === key)
  const r = existing
    ? await request.patch(`/api/admin/feature-flags/${key}`, { data: { enabled } })
    : await request.post('/api/admin/feature-flags', { data: { key, enabled } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return existing?.enabled ?? false
}

test.describe('The problem fills the screen (A42)', () => {
  test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }))

  test('an 8 x 3 Abacus column, every row in view, its digits large', async ({ page, request }) => {
    test.setTimeout(120_000)
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'minimal', breaks: false, overrideProblemTerms: TERMS },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, redirectUrl } = await created.json()
    // The digits' size and whether the card scrolls, in the report's annotations
    const reportDigits = async (label: string) => {
      const r = await page.evaluate(() => {
        const area = document.querySelector<HTMLElement>('[data-section="problem-area"]')!
        const cell = area.querySelector('[data-element="digit-cell"]')!
        return {
          px: Number.parseFloat(getComputedStyle(cell).fontSize),
          scrolls: area.scrollHeight > area.clientHeight + 1,
        }
      })
      const line = `${label}: ${r.px.toFixed(1)}px${r.scrolls ? ', the card scrolls' : ''}`
      test.info().annotations.push({ type: 'digits', description: line })
      console.log(`digits ${line}`)
    }
    try {
      await page.setViewportSize(SIZES[0])
      await openSession(page, redirectUrl)
      await expect(page.locator('[data-component="active-session"]')).toHaveAttribute(
        'data-phase',
        'inputting',
        { timeout: 20_000 }
      )

      for (const size of SIZES) {
        const label = `${size.width}x${size.height}`
        await page.setViewportSize(size)
        await settle(page)
        await expect(async () => {
          const m = await page.evaluate(() => {
            const box = (el: Element | null) => {
              if (!el) return null
              const r = el.getBoundingClientRect()
              return { x: r.x, y: r.y, w: r.width, h: r.height }
            }
            const area = document.querySelector<HTMLElement>('[data-section="problem-area"]')!
            const problem = area.querySelector('[data-component="vertical-problem"]')!
            const rows = Array.from(problem.querySelectorAll('[data-element="term-row"]'))
            const cell = problem.querySelector('[data-element="digit-cell"]')!
            return {
              rows: rows.map((r) => r.textContent?.replace(/\s/g, '')),
              rowBoxes: rows.map(box),
              answer: box(problem.querySelector('[data-element="answer-row"]')),
              area: box(area),
              scroll: { top: area.scrollTop, height: area.scrollHeight, client: area.clientHeight },
              digitPx: Number.parseFloat(getComputedStyle(cell).fontSize),
              tag: box(area.querySelector('[data-element="purpose-retry-container"]')),
              problem: box(problem),
              fab: box(document.querySelector('[data-component="my-abacus"][data-mode="button"]')),
              pad: box(document.querySelector('[data-component="answer-pad"]')),
            }
          })
          expect(m.rows, `${label}: every number drawn`).toEqual(TERMS.map(String))
          // Every row and the answer's inside the card, with nothing to scroll
          expect(m.scroll.height, `${label}: the card does not scroll`).toBeLessThanOrEqual(
            m.scroll.client + 1
          )
          for (const r of [...m.rowBoxes, m.answer]) {
            expect(r!.y, `${label}: a row below the card's top`).toBeGreaterThanOrEqual(m.area!.y)
            expect(r!.y + r!.h, `${label}: a row above the card's foot`).toBeLessThanOrEqual(
              m.area!.y + m.area!.h + 1
            )
          }
          // The sheet's size, within SLACK either way
          expect(
            Math.abs(m.digitPx - size.digits),
            `${label}: the digits' size, ${m.digitPx}px against the sheet's ${size.digits}px`
          ).toBeLessThanOrEqual(SLACK)
          // Above the pad, off the purpose tag; no floating button (A44)
          expect(m.problem!.y + m.problem!.h, `${label}: above the pad`).toBeLessThanOrEqual(
            m.pad!.y + 1
          )
          if (m.tag) expect(apart(m.tag, m.problem!), `${label}: the tag off the column`).toBe(true)
          expect(m.fab, `${label}: no floating abacus button`).toBeNull()
        }).toPass({ timeout: 5_000 })
        await reportDigits(label)
        await page.screenshot({ path: `${SHOTS}/${label}.png` })
      }
      for (const size of REPORTED) {
        const label = `${size.width}x${size.height}`
        await page.setViewportSize(size)
        await expect(page.locator('[data-element="digit-cell"]').first()).toBeVisible()
        await settle(page)
        await reportDigits(label)
        await page.screenshot({ path: `${SHOTS}/${label}.png` })
      }
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })

  test('a Visualize column keeps off the corner tag', async ({ page, request }) => {
    test.setTimeout(90_000)
    const created = await request.post(
      '/api/debug/practice-session?kind=arithmetic&presentation=visualization',
      { data: { preset: 'retry-attribution', breaks: false } }
    )
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, redirectUrl } = await created.json()
    try {
      await page.setViewportSize(PHONES[0])
      await openSession(page, redirectUrl)
      await expectClear(page, 'visualize', '[data-component="vertical-problem"]', true)
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })

  test('a Times tables line fits beside its pad, no floating button', async ({ page, request }) => {
    test.setTimeout(90_000)
    const FLAG = 'practice_kinds.times_tables'
    const before = await setFlag(request, FLAG, true)
    let playerId: string | undefined
    try {
      const created = await request.post('/api/debug/practice-session', {
        data: { preset: 'times-tables', level: 1, items: 4 },
      })
      expect(created.ok(), await created.text()).toBeTruthy()
      const body = await created.json()
      playerId = body.playerId
      await page.setViewportSize(PHONES[0])
      await openSession(page, body.redirectUrl)
      await expectClear(page, 'times-tables', '[data-element="times-tables-line"]', false, true)
    } finally {
      if (playerId) await request.delete(`/api/players/${playerId}`).catch(() => {})
      await setFlag(request, FLAG, before)
    }
  })
})
