// usePrinterExpected — the rail's shape is known before the connections read lands.
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { PRINT_PAIRED_STORAGE_KEY, usePrinterExpected } from '../usePrinterExpected'

beforeEach(() => {
  localStorage.clear()
})

describe('usePrinterExpected', () => {
  it('a first visit expects nothing until the read lands', () => {
    const { result } = renderHook(() => usePrinterExpected(undefined))
    expect(result.current).toBe(false)
  })

  it('answers from what this browser saw last time while the read is out', () => {
    localStorage.setItem(PRINT_PAIRED_STORAGE_KEY, '1')
    const { result } = renderHook(() => usePrinterExpected(undefined))
    expect(result.current).toBe(true)
  })

  it('the read, once it lands, decides — and is remembered for next time', () => {
    const { result, rerender } = renderHook(({ n }) => usePrinterExpected(n), {
      initialProps: { n: undefined as number | undefined },
    })
    expect(result.current).toBe(false)
    rerender({ n: 1 })
    expect(result.current).toBe(true)
    expect(localStorage.getItem(PRINT_PAIRED_STORAGE_KEY)).toBe('1')
  })

  it('an unpairing is remembered too: the next visit expects no printer', () => {
    localStorage.setItem(PRINT_PAIRED_STORAGE_KEY, '1')
    const { result } = renderHook(() => usePrinterExpected(0))
    expect(result.current).toBe(false)
    expect(localStorage.getItem(PRINT_PAIRED_STORAGE_KEY)).toBe('0')
  })
})
