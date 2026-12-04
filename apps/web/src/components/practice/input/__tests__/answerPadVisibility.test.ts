/**
 * The answer pad's keyboard latch (A40): starts shown unless remembered
 * hidden; the first answering physical key hides it and remembers; the
 * corner button shows it and forgets.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_PAD_STORAGE_KEY, createAnswerPadVisibility } from '../answerPadVisibility'
import { memoryStorage } from './testPad'

const detachers: Array<() => void> = []
afterEach(() => {
  while (detachers.length) detachers.pop()?.()
  document.body.innerHTML = ''
})

function latch(initial: Record<string, string> = {}) {
  const storage = memoryStorage(initial)
  const visibility = createAnswerPadVisibility(() => storage)
  detachers.push(visibility.attachLatch(document))
  return { storage, visibility }
}

const keyDown = (init: KeyboardEventInit, target: EventTarget = document) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }))

describe('answer pad latch', () => {
  it('starts shown with empty storage', () => {
    expect(latch().visibility.isHidden()).toBe(false)
  })

  it('starts hidden when the browser remembers it', () => {
    expect(latch({ [ANSWER_PAD_STORAGE_KEY]: 'hidden' }).visibility.isHidden()).toBe(true)
  })

  it('reads any other stored value as shown', () => {
    expect(latch({ [ANSWER_PAD_STORAGE_KEY]: 'yes' }).visibility.isHidden()).toBe(false)
  })

  it('a digit keydown on the document hides it and remembers', () => {
    const { storage, visibility } = latch()
    keyDown({ key: '7' })
    expect(visibility.isHidden()).toBe(true)
    expect(storage.getItem(ANSWER_PAD_STORAGE_KEY)).toBe('hidden')
  })

  it.each(['Enter', 'Backspace', 'Delete', 'Escape'])('%s hides it', (key) => {
    const { visibility } = latch()
    keyDown({ key })
    expect(visibility.isHidden()).toBe(true)
  })

  it('a key typed into a text field, a repeat, a modifier or a letter does not', () => {
    const { visibility } = latch()
    const input = document.createElement('input')
    document.body.appendChild(input)
    keyDown({ key: '7' }, input)
    keyDown({ key: '7', repeat: true })
    keyDown({ key: '7', metaKey: true })
    keyDown({ key: '7', ctrlKey: true })
    keyDown({ key: 'a' })
    keyDown({ key: 'Tab' })
    expect(visibility.isHidden()).toBe(false)
  })

  it('show() brings it back and forgets; the next key hides it again', () => {
    const { storage, visibility } = latch({ [ANSWER_PAD_STORAGE_KEY]: 'hidden' })
    visibility.show()
    expect(visibility.isHidden()).toBe(false)
    expect(storage.getItem(ANSWER_PAD_STORAGE_KEY)).toBeNull()
    keyDown({ key: '3' })
    expect(visibility.isHidden()).toBe(true)
  })

  it('tells subscribers once per change', () => {
    const { visibility } = latch()
    const listener = vi.fn()
    visibility.subscribe(listener)
    keyDown({ key: '1' })
    keyDown({ key: '2' })
    visibility.hide()
    expect(listener).toHaveBeenCalledTimes(1)
    visibility.show()
    visibility.show()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('detaching stops listening', () => {
    const storage = memoryStorage()
    const visibility = createAnswerPadVisibility(() => storage)
    const detach = visibility.attachLatch(document)
    detach()
    keyDown({ key: '7' })
    expect(visibility.isHidden()).toBe(false)
  })
})
