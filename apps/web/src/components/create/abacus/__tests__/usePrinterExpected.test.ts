// usePrinterExpected — the rail's shape is known before the connections read lands.
import { act, renderHook } from '@testing-library/react'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { PRINT_PAIRED_STORAGE_KEY, usePrinterExpected } from '../usePrinterExpected'

beforeEach(() => {
  localStorage.clear()
})

/** every value the hook returned, render by render — `result.current` alone
 *  only shows where it ended up, after its effects ran */
function renders(count: number | undefined) {
  const seen: boolean[] = []
  const hook = renderHook(
    ({ n }) => {
      const value = usePrinterExpected(n)
      seen.push(value)
      return value
    },
    { initialProps: { n: count } }
  )
  return { seen, ...hook }
}

describe('usePrinterExpected', () => {
  it('a first visit expects nothing until the read lands', () => {
    const { seen } = renders(undefined)
    expect(seen).toEqual([false])
  })

  it('answers from last time on its very first render in the browser, not one render late', () => {
    localStorage.setItem(PRINT_PAIRED_STORAGE_KEY, '1')
    const { seen } = renders(undefined)
    // never [false, true]: that is the rail drawn unpaired and then redrawn
    expect(seen[0]).toBe(true)
    expect(new Set(seen)).toEqual(new Set([true]))
  })

  it('the server cannot know: its HTML is the unpaired shape whatever the browser remembers', () => {
    // the limit this hook leaves — a full page load settles once when the app starts
    localStorage.setItem(PRINT_PAIRED_STORAGE_KEY, '1')
    function Probe() {
      return createElement('i', null, String(usePrinterExpected(undefined)))
    }
    expect(renderToString(createElement(Probe))).toContain('false')
  })

  it('the read, once it lands, decides — and is remembered for next time', () => {
    const { result, rerender } = renders(undefined)
    expect(result.current).toBe(false)
    rerender({ n: 1 })
    expect(result.current).toBe(true)
    expect(localStorage.getItem(PRINT_PAIRED_STORAGE_KEY)).toBe('1')
  })

  it('an unpairing is remembered too: the next visit expects no printer', () => {
    localStorage.setItem(PRINT_PAIRED_STORAGE_KEY, '1')
    const { result, unmount } = renders(0)
    expect(result.current).toBe(false)
    expect(localStorage.getItem(PRINT_PAIRED_STORAGE_KEY)).toBe('0')
    unmount()
    expect(renders(undefined).seen[0]).toBe(false)
  })

  it('a pairing made in another tab reaches this one while its own read is still out', () => {
    const { result } = renders(undefined)
    expect(result.current).toBe(false)
    localStorage.setItem(PRINT_PAIRED_STORAGE_KEY, '1')
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: PRINT_PAIRED_STORAGE_KEY }))
    })
    expect(result.current).toBe(true)
  })
})
