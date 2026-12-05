'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { RETRY_AFTER_FAILURE_MS } from '@/lib/vision/activeModel'
import type { ClassificationResult, BeadPositionResult } from '@/lib/vision/columnClassifier'

export interface UseColumnClassifierReturn {
  /** Whether the model is loaded and ready */
  isModelLoaded: boolean
  /** Whether the model is currently loading */
  isLoading: boolean
  /** Whether the model was unavailable at the last ask (doesn't exist / failed to load); asked again after RETRY_AFTER_FAILURE_MS */
  isModelUnavailable: boolean
  /** Error message if model failed to load */
  error: string | null

  /** Classify a single column image */
  classifyColumn: (imageData: ImageData) => Promise<ClassificationResult | null>

  /** Classify multiple column images */
  classifyColumns: (columnImages: ImageData[]) => Promise<{
    digits: number[]
    confidences: number[]
    beadPositions: BeadPositionResult[]
  } | null>

  /** Preload the model. Returns true if successful, false if unavailable */
  preload: () => Promise<boolean>

  /** Dispose of the model */
  dispose: () => void

  /** Reset model state to allow retrying after a failure */
  reset: () => Promise<void>
}

/**
 * Hook for using the TensorFlow.js column classifier
 *
 * Handles lazy loading of the model and provides classification methods.
 *
 * Usage:
 * ```tsx
 * const classifier = useColumnClassifier()
 *
 * // Preload model when component mounts
 * useEffect(() => {
 *   classifier.preload()
 * }, [])
 *
 * // Classify columns
 * const results = await classifier.classifyColumns(columnImages)
 * ```
 */
export function useColumnClassifier(): UseColumnClassifierReturn {
  const [isModelLoaded, setIsModelLoaded] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isModelUnavailable, setIsModelUnavailable] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Lazy-loaded classifier module
  const classifierRef = useRef<typeof import('@/lib/vision/columnClassifier') | null>(null)

  /**
   * Lazy load the classifier module
   */
  const loadClassifier = useCallback(async () => {
    if (classifierRef.current) return classifierRef.current

    const classifier = await import('@/lib/vision/columnClassifier')
    classifierRef.current = classifier
    return classifier
  }, [])

  // When the model was last found unavailable: preload asks again once
  // RETRY_AFTER_FAILURE_MS have passed (lazily, when next called; no timers)
  const unavailableAtRef = useRef<number | null>(null)
  const loadingRef = useRef(false)
  const loadedRef = useRef(false)

  /**
   * Preload the model
   * Returns true if model loaded successfully, false if unavailable. After a
   * failure it answers false without asking until RETRY_AFTER_FAILURE_MS have
   * passed; the next call after that asks again.
   */
  const preload = useCallback(async (): Promise<boolean> => {
    if (loadedRef.current) return true
    if (loadingRef.current) return false
    const failedAt = unavailableAtRef.current
    if (failedAt !== null && Date.now() - failedAt < RETRY_AFTER_FAILURE_MS) return false

    loadingRef.current = true
    setIsLoading(true)
    setError(null)

    try {
      const classifier = await loadClassifier()
      const success = await classifier.preloadModel()

      if (success) {
        loadedRef.current = true
        unavailableAtRef.current = null
        setIsModelLoaded(true)
        setIsModelUnavailable(false)
        return true
      }
      unavailableAtRef.current = Date.now()
      setIsModelUnavailable(true)
      return false
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load model'
      setError(message)
      unavailableAtRef.current = Date.now()
      setIsModelUnavailable(true)
      console.error('[useColumnClassifier] Model loading failed:', err)
      return false
    } finally {
      loadingRef.current = false
      setIsLoading(false)
    }
  }, [loadClassifier])

  /**
   * Classify a single column
   */
  const classifyColumn = useCallback(
    async (imageData: ImageData): Promise<ClassificationResult | null> => {
      try {
        const classifier = await loadClassifier()

        // Auto-load model if not loaded
        if (!classifier.isModelLoaded()) {
          if (!(await classifier.preloadModel())) return null
          loadedRef.current = true
          setIsModelLoaded(true)
        }

        return await classifier.classifyColumn(imageData)
      } catch (err) {
        console.error('[useColumnClassifier] Classification failed:', err)
        return null
      }
    },
    [loadClassifier]
  )

  /**
   * Classify multiple columns
   */
  const classifyColumns = useCallback(
    async (
      columnImages: ImageData[]
    ): Promise<{
      digits: number[]
      confidences: number[]
      beadPositions: BeadPositionResult[]
    } | null> => {
      if (columnImages.length === 0) return { digits: [], confidences: [], beadPositions: [] }

      try {
        const classifier = await loadClassifier()

        // Auto-load model if not loaded
        if (!classifier.isModelLoaded()) {
          if (!(await classifier.preloadModel())) return null
          loadedRef.current = true
          setIsModelLoaded(true)
        }

        const results = await classifier.classifyColumns(columnImages)

        // Model unavailable
        if (!results) return null

        return {
          digits: results.map((r) => r.digit),
          confidences: results.map((r) => r.confidence),
          beadPositions: results.map((r) => r.beadPosition),
        }
      } catch (err) {
        console.error('[useColumnClassifier] Batch classification failed:', err)
        return null
      }
    },
    [loadClassifier]
  )

  /**
   * Dispose of the model
   */
  const dispose = useCallback(() => {
    if (classifierRef.current) {
      classifierRef.current.disposeModel()
      loadedRef.current = false
      setIsModelLoaded(false)
    }
  }, [])

  /**
   * Reset model state to allow retrying after a failure
   */
  const reset = useCallback(async (): Promise<void> => {
    const classifier = await loadClassifier()
    classifier.resetModelState()
    loadedRef.current = false
    unavailableAtRef.current = null
    setIsModelLoaded(false)
    setIsModelUnavailable(false)
    setError(null)
    setIsLoading(false)
  }, [loadClassifier])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Don't dispose on unmount - model can be reused
      // Only dispose explicitly when needed
    }
  }, [])

  return {
    isModelLoaded,
    isLoading,
    isModelUnavailable,
    error,
    classifyColumn,
    classifyColumns,
    preload,
    dispose,
    reset,
  }
}
