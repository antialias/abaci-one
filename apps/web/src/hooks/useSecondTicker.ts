'use client'

import { useEffect, useState } from 'react'

/** The browser's clock (epoch ms), re-read every second while `active`, so a
 *  running time on screen ticks. Idle (no timer) otherwise. */
export function useSecondTicker(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}
