/**
 * Types the shown arithmetic problem's answer in a real session and waits
 * for the server to store exactly one try for it (Gitea #52).
 *
 * The item listens for keys only once it knows the device has a keyboard,
 * so the first key can be dropped and must be pressed again. A right answer
 * submits itself, and the next problem can be on screen before the server
 * has stored the try, so "no answer cell now" does not mean "the key was
 * dropped": a one-digit answer's cell can come and go between two looks.
 * The page itself records what each press did (a MutationObserver: the most
 * answer cells seen on the item, and whether it left the inputting phases),
 * so a short-lived cell is never missed, and the first key is pressed again
 * only while neither that record nor the stored try count has moved.
 */
import { type APIRequestContext, expect, type Page } from '@playwright/test'

/** The phases in which the item accepts digits (useDigitEntry) */
const ENTRY_PHASES = ['inputting', 'awaitingDisambiguation', 'helpMode']

interface Entry {
  /** The most answer cells seen on the active problem since armed */
  cells: number
  /** The item has left the entry phases (submitted) since armed */
  left: boolean
}

type EntryWindow = { __entry?: Entry; __entryObserver?: MutationObserver }

/** Starts the page's record of what the typed keys did */
async function armEntryWatch(page: Page) {
  await page.evaluate((entryPhases) => {
    const w = window as unknown as EntryWindow
    w.__entryObserver?.disconnect()
    const entry: Entry = { cells: 0, left: false }
    w.__entry = entry
    const look = () => {
      const cells = document.querySelectorAll(
        '[data-component="vertical-problem"][data-status="active"] [data-element="answer-cell"]'
      ).length
      if (cells > entry.cells) entry.cells = cells
      const phase = document
        .querySelector('[data-component="active-session"]')
        ?.getAttribute('data-phase')
      if (!phase || !entryPhases.includes(phase)) entry.left = true
    }
    const observer = new MutationObserver(look)
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-phase', 'data-element', 'data-status'],
    })
    w.__entryObserver = observer
    look()
  }, ENTRY_PHASES)
}

const readEntry = (page: Page) =>
  page.evaluate(() => (window as unknown as EntryWindow).__entry ?? { cells: 0, left: false })

const disarmEntryWatch = (page: Page) =>
  page.evaluate(() => (window as unknown as EntryWindow).__entryObserver?.disconnect())

async function storedTries(
  request: APIRequestContext,
  playerId: string,
  planId: string
): Promise<number> {
  const r = await request.get(`/api/curriculum/${playerId}/sessions/plans/${planId}`)
  expect(r.ok()).toBeTruthy()
  return ((await r.json()).plan.results as unknown[]).length
}

async function onKeypad(page: Page, key: string) {
  await page
    // The keypad the screen shows: below the item upright, down the right edge turned
    .locator(`[data-component="numeric-keypad"]:visible [data-skbtn="${key}"]`)
    .click()
}

export interface AnswerArithmeticOptions {
  /** Tap the on-screen keypad (a touch phone) instead of the keyboard */
  touch?: boolean
}

/** Types the shown arithmetic problem's answer and waits for the server to store the try */
export async function answerArithmetic(
  page: Page,
  request: APIRequestContext,
  playerId: string,
  planId: string,
  { touch = false }: AnswerArithmeticOptions = {}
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
  const before = await storedTries(request, playerId, planId)
  // Keys go to the item once the last one has slid off
  await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)

  await armEntryWatch(page)
  /** The `n`th digit has landed: its cell showed, the item submitted, or the try is stored */
  const landed = async (n: number) => {
    const e = await readEntry(page)
    if (e.cells >= n || e.left) return true
    return (await storedTries(request, playerId, planId)) > before
  }
  const press = (key: string) => (touch ? onKeypad(page, key) : page.keyboard.press(key))

  try {
    for (let i = 0; i < value.length; i++) {
      const n = i + 1
      if (i === 0 && !touch) {
        // The first key may be dropped while the item learns there is a
        // keyboard: pressed again only while nothing shows it landed
        await expect(async () => {
          if (!(await landed(n))) await press(value[0])
          await expect.poll(() => landed(n), { timeout: 1000 }).toBe(true)
        }).toPass({ timeout: 10000 })
      } else {
        await press(value[i])
        await expect.poll(() => landed(n), { timeout: 5000 }).toBe(true)
      }
    }
    // A right answer submits itself; Enter only when the item still waits for it
    if (
      !touch &&
      !(await readEntry(page)).left &&
      (await storedTries(request, playerId, planId)) === before &&
      (await problem.isVisible())
    ) {
      await page.keyboard.press('Enter')
    }
  } finally {
    await disarmEntryWatch(page).catch(() => {})
  }
  await expect
    .poll(() => storedTries(request, playerId, planId), { timeout: 15000 })
    .toBe(before + 1)
}
