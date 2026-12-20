// usePrinterExpected — is a paired printer expected to answer?
//
// The print rail has two shapes: with a printer paired it draws a row per part
// and a Print dock; with none it draws neither. Which one applies is known only
// once the connections read lands, and a rail that takes its shape then moves
// every control below the mapping a moment after the page opens.
//
// So the answer is remembered per browser: until the read lands the rail takes
// the shape it had last time. A first visit, or a pairing changed on another
// device, still settles once when the read lands.
import { useEffect, useState } from 'react'

export const PRINT_PAIRED_STORAGE_KEY = 'abacus-studio-print-paired'

/** `connectionCount`: how many services are paired, or undefined until known. */
export function usePrinterExpected(connectionCount: number | undefined): boolean {
  const [pairedLastTime, setPairedLastTime] = useState(false)
  useEffect(() => {
    try {
      setPairedLastTime(localStorage.getItem(PRINT_PAIRED_STORAGE_KEY) === '1')
    } catch {
      /* private mode / storage disabled: the rail settles when the read lands */
    }
  }, [])
  useEffect(() => {
    if (connectionCount === undefined) return
    try {
      localStorage.setItem(PRINT_PAIRED_STORAGE_KEY, connectionCount > 0 ? '1' : '0')
    } catch {
      /* non-fatal: nothing is remembered for next time */
    }
  }, [connectionCount])
  return connectionCount === undefined ? pairedLastTime : connectionCount > 0
}
