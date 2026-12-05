'use client'

import { type CSSProperties, type HTMLAttributes, useEffect, useRef } from 'react'
import { type DockConfig, useMyAbacus } from '@/contexts/MyAbacusContext'

export interface AbacusDockProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Optional identifier for debugging */
  id?: string
  /** Number of columns to display (default: 5) */
  columns?: number
  /** Whether the abacus is interactive (default: true) */
  interactive?: boolean
  /** Whether to show numbers below columns (default: true) */
  showNumbers?: boolean
  /** Whether to animate bead movements (default: true) */
  animated?: boolean
  /** Scale factor for the abacus (default: auto-fit to container) */
  scaleFactor?: number
  /** Controlled value - when provided, dock controls the abacus value */
  value?: number
  /** Default value for uncontrolled mode */
  defaultValue?: number
  /** Callback when value changes (for controlled mode) */
  onValueChange?: (newValue: number) => void
  /** Hide the undock button (default: false) */
  hideUndock?: boolean
  /**
   * The abacus renders here whenever this dock is mounted, docked or not by
   * the user (the answer pad's abacus face, A44)
   */
  autoDock?: boolean
}

/**
 * AbacusDock - A container that the global MyAbacus will render into
 *
 * Place this component anywhere you want the abacus to appear docked.
 * When mounted, the global abacus will portal into this container instead
 * of showing as a floating button.
 *
 * @example
 * ```tsx
 * // Basic usage - abacus will auto-fit to the container
 * <AbacusDock className={css({ width: '300px', height: '400px' })} />
 *
 * // With custom configuration
 * <AbacusDock
 *   columns={4}
 *   interactive={true}
 *   showNumbers={true}
 *   className={css({ width: '250px', height: '350px' })}
 * />
 * ```
 */
export function AbacusDock({
  id,
  columns = 5,
  interactive = true,
  showNumbers = true,
  animated = true,
  scaleFactor,
  value,
  defaultValue,
  onValueChange,
  hideUndock = false,
  autoDock = false,
  style,
  ...divProps
}: AbacusDockProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const { registerDock, unregisterDock, updateDockVisibility, updateDockConfig } = useMyAbacus()

  // Register the dock on mount, unregister on unmount
  useEffect(() => {
    const element = containerRef.current
    if (!element) return

    const config: DockConfig = {
      element,
      id,
      columns,
      interactive,
      showNumbers,
      animated,
      scaleFactor,
      value,
      defaultValue,
      onValueChange,
      hideUndock,
      autoDock,
      isVisible: false, // Will be updated by IntersectionObserver
    }

    registerDock(config)

    return () => {
      unregisterDock(element)
    }
    // Only register/unregister on mount/unmount - config updates happen separately
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registerDock, unregisterDock])

  // Update dock config when props change (without re-registering)
  useEffect(() => {
    const element = containerRef.current
    if (!element) return

    updateDockConfig(element, {
      id,
      columns,
      interactive,
      showNumbers,
      animated,
      scaleFactor,
      value,
      defaultValue,
      onValueChange,
      hideUndock,
      autoDock,
    })
  }, [
    id,
    columns,
    interactive,
    showNumbers,
    animated,
    scaleFactor,
    value,
    defaultValue,
    onValueChange,
    hideUndock,
    autoDock,
    updateDockConfig,
  ])

  // Track visibility with IntersectionObserver
  useEffect(() => {
    const element = containerRef.current
    if (!element) return

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          // Consider visible if at least 20% is in view
          updateDockVisibility(element, entry.isIntersecting && entry.intersectionRatio >= 0.2)
        }
      },
      {
        threshold: [0, 0.2, 0.5, 1.0],
      }
    )

    observer.observe(element)

    return () => observer.disconnect()
  }, [updateDockVisibility])

  // Default styles for the dock container
  const defaultStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    ...style,
  }

  return (
    <div
      ref={containerRef}
      data-component="abacus-dock"
      data-dock-id={id}
      style={defaultStyle}
      {...divProps}
    />
  )
}

export default AbacusDock
