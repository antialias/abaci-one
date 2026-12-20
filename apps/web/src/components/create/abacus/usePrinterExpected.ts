// usePrinterExpected — is a paired printer expected to answer?
//
// The print rail has two shapes: with a printer paired it draws a row per part
// and a Print dock; with none it draws neither. Which one applies is known only
// once the connections read lands, and a rail that takes its shape then moves
// every control below the mapping a moment after the page opens.
//
// So the answer is remembered per browser: until the read lands the rail takes
// the shape it had last time, from its first render in the browser.
//
// What this cannot cover: the page as the SERVER drew it. The server has no
// browser storage to read, so on a full page load the rail is drawn unpaired
// until the app's script starts, and settles once then. A first visit, or a
// pairing changed on another device, also settles once, when the read lands.
import { useEffect, useSyncExternalStore } from 'react'

export const PRINT_PAIRED_STORAGE_KEY = 'abacus-studio-print-paired'

// Read through useSyncExternalStore rather than an effect: an effect answers one
// paint late (the rail would draw unpaired, then paired), and reading storage
// while rendering would disagree with the server's HTML.
const sameTab = new Set<() => void>()

function subscribe(onChange: () => void): () => void {
  sameTab.add(onChange)
  // another tab pairing or unpairing
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === PRINT_PAIRED_STORAGE_KEY) onChange()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    sameTab.delete(onChange)
    window.removeEventListener('storage', onStorage)
  }
}

function pairedLastTime(): boolean {
  try {
    return localStorage.getItem(PRINT_PAIRED_STORAGE_KEY) === '1'
  } catch {
    /* private mode / storage disabled: the rail settles when the read lands */
    return false
  }
}

const unknownOnServer = () => false

/** `connectionCount`: how many services are paired, or undefined until known. */
export function usePrinterExpected(connectionCount: number | undefined): boolean {
  const remembered = useSyncExternalStore(subscribe, pairedLastTime, unknownOnServer)
  useEffect(() => {
    if (connectionCount === undefined) return
    try {
      localStorage.setItem(PRINT_PAIRED_STORAGE_KEY, connectionCount > 0 ? '1' : '0')
    } catch {
      /* non-fatal: nothing is remembered for next time */
      return
    }
    for (const notify of sameTab) notify()
  }, [connectionCount])
  return connectionCount === undefined ? remembered : connectionCount > 0
}
