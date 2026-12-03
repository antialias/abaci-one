/**
 * Perspective Transform utilities using OpenCV.js
 *
 * Provides functions to rectify a quadrilateral region from a video frame
 * into a rectangle, correcting for camera perspective distortion.
 */

import type { QuadCorners } from '@/types/vision'
import { slotCanvasMap, slotCanvasSize } from './slotCut'

// OpenCV.js types (minimal subset we need)
declare global {
  interface Window {
    cv: {
      Mat: new (rows?: number, cols?: number, type?: number) => CvMat
      matFromImageData: (imageData: ImageData) => CvMat
      matFromArray: (rows: number, cols: number, type: number, data: number[]) => CvMat
      CV_8UC4: number
      CV_32FC1: number
      CV_32FC2: number
      CV_64FC1: number
      getPerspectiveTransform: (src: CvMat, dst: CvMat) => CvMat
      warpPerspective: (
        src: CvMat,
        dst: CvMat,
        M: CvMat,
        dsize: { width: number; height: number },
        flags?: number,
        borderMode?: number,
        borderValue?: unknown
      ) => void
      cvtColor: (src: CvMat, dst: CvMat, code: number) => void
      COLOR_RGBA2RGB: number
      COLOR_RGB2RGBA: number
      INTER_LINEAR: number
      WARP_INVERSE_MAP: number
      BORDER_CONSTANT: number
      BORDER_REPLICATE: number
      onRuntimeInitialized?: () => void
    }
  }

  interface CvMat {
    rows: number
    cols: number
    data: Uint8Array
    data32F: Float32Array
    delete: () => void
  }
}

let opencvLoaded = false
let opencvLoadPromise: Promise<void> | null = null

/**
 * Load OpenCV.js dynamically
 */
export async function loadOpenCV(): Promise<void> {
  if (opencvLoaded) return

  if (opencvLoadPromise) {
    return opencvLoadPromise
  }

  opencvLoadPromise = new Promise<void>((resolve, reject) => {
    // Check if already loaded
    if (typeof window !== 'undefined' && window.cv && window.cv.Mat) {
      opencvLoaded = true
      resolve()
      return
    }

    // Load the script
    const script = document.createElement('script')
    script.src = '/opencv.js'
    script.async = true

    script.onload = () => {
      // OpenCV.js uses a callback when ready
      if (window.cv && window.cv.onRuntimeInitialized !== undefined) {
        window.cv.onRuntimeInitialized = () => {
          opencvLoaded = true
          resolve()
        }
      } else {
        // Fallback: poll for cv.Mat availability
        const checkReady = setInterval(() => {
          if (window.cv && window.cv.Mat) {
            clearInterval(checkReady)
            opencvLoaded = true
            resolve()
          }
        }, 100)

        // Timeout after 10 seconds
        setTimeout(() => {
          clearInterval(checkReady)
          if (!opencvLoaded) {
            reject(new Error('OpenCV.js failed to initialize'))
          }
        }, 10000)
      }
    }

    script.onerror = () => {
      reject(new Error('Failed to load OpenCV.js'))
    }

    document.head.appendChild(script)
  })

  return opencvLoadPromise
}

/**
 * Check if OpenCV is loaded and ready
 */
export function isOpenCVReady(): boolean {
  return opencvLoaded && typeof window !== 'undefined' && !!window.cv?.Mat
}

export interface RectifyOptions {
  /** Output width (default: calculated from quad aspect ratio) */
  outputWidth?: number
  /** Output height (default: calculated from quad aspect ratio) */
  outputHeight?: number
  /**
   * Apply 180° rotation to output (default: true for backwards compatibility)
   * Set to false for phone cameras where no rotation is needed
   */
  rotate180?: boolean
  /**
   * Number of abacus columns (default: undefined)
   * When provided, uses a fixed aspect ratio based on column count:
   * - 5-column abacus = 1:1 aspect ratio (width:height)
   * - 4-column abacus = 4:5 aspect ratio (taller than wide)
   * Formula: width:height = columnCount:5
   */
  columnCount?: number
}

/**
 * Rectify a quadrilateral region from video to a rectangle
 *
 * @param video - Source video element, or a canvas holding one captured frame
 * @param corners - Quadrilateral corners in the source's coordinates
 * @param canvas - Destination canvas for rectified output
 * @param options - Output size options
 */
export function rectifyQuadrilateral(
  video: HTMLVideoElement | HTMLCanvasElement,
  corners: QuadCorners,
  canvas: HTMLCanvasElement,
  options: RectifyOptions = {}
): boolean {
  if (!isOpenCVReady()) {
    console.warn('[perspectiveTransform] OpenCV not ready')
    return false
  }

  const cv = window.cv
  const rotate180 = options.rotate180 ?? true // Default true for backwards compatibility

  // Calculate default output dimensions based on quad size
  const topWidth = Math.hypot(
    corners.topRight.x - corners.topLeft.x,
    corners.topRight.y - corners.topLeft.y
  )
  const bottomWidth = Math.hypot(
    corners.bottomRight.x - corners.bottomLeft.x,
    corners.bottomRight.y - corners.bottomLeft.y
  )
  const leftHeight = Math.hypot(
    corners.bottomLeft.x - corners.topLeft.x,
    corners.bottomLeft.y - corners.topLeft.y
  )
  const rightHeight = Math.hypot(
    corners.bottomRight.x - corners.topRight.x,
    corners.bottomRight.y - corners.topRight.y
  )

  const avgWidth = (topWidth + bottomWidth) / 2
  const avgHeight = (leftHeight + rightHeight) / 2

  // Calculate output dimensions
  let outputWidth: number
  let outputHeight: number

  if (options.columnCount !== undefined) {
    // Use FIXED dimensions based on column count - completely independent of detected quad
    // 5 columns = 1:1 (square)
    // 4 columns = 4:5 (narrower, since fewer columns)
    // Width scales with column count, height is fixed
    //
    // Use a fixed base size of 400 pixels for the height (5 units)
    const BASE_SIZE = 400
    outputWidth = options.outputWidth ?? Math.round((BASE_SIZE * options.columnCount) / 5)
    outputHeight = options.outputHeight ?? BASE_SIZE
  } else {
    // Fall back to detected quad dimensions
    outputWidth = options.outputWidth ?? Math.round(avgWidth)
    outputHeight = options.outputHeight ?? Math.round(avgHeight)
  }

  // Set canvas size
  canvas.width = outputWidth
  canvas.height = outputHeight

  // Create temporary canvas to capture video frame
  const tempCanvas = document.createElement('canvas')
  tempCanvas.width = 'videoWidth' in video ? video.videoWidth : video.width
  tempCanvas.height = 'videoHeight' in video ? video.videoHeight : video.height
  const tempCtx = tempCanvas.getContext('2d')
  if (!tempCtx) return false

  // Draw video frame
  tempCtx.drawImage(video, 0, 0)
  const imageData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height)

  // Create OpenCV matrices
  let srcPoints: CvMat | null = null
  let dstPoints: CvMat | null = null
  let transformMatrix: CvMat | null = null

  try {
    // Source points mapping
    // When rotate180=true (Desk View): swap diagonally so output is 180° rotated
    // When rotate180=false (normal phone): direct mapping, no rotation
    const srcPointsData = rotate180
      ? [
          // Desk View: swap diagonally for camera pointing down
          corners.bottomRight.x,
          corners.bottomRight.y, // screen BR → output TL
          corners.bottomLeft.x,
          corners.bottomLeft.y, // screen BL → output TR
          corners.topLeft.x,
          corners.topLeft.y, // screen TL → output BR
          corners.topRight.x,
          corners.topRight.y, // screen TR → output BL
        ]
      : [
          // Phone camera: direct mapping, no rotation
          corners.topLeft.x,
          corners.topLeft.y, // TL → output TL
          corners.topRight.x,
          corners.topRight.y, // TR → output TR
          corners.bottomRight.x,
          corners.bottomRight.y, // BR → output BR
          corners.bottomLeft.x,
          corners.bottomLeft.y, // BL → output BL
        ]

    srcPoints = cv.matFromArray(4, 1, cv.CV_32FC2, srcPointsData)

    // Destination points (rectangle corners) - map to standard rectangle
    // Order: TL, TR, BR, BL
    dstPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0,
      0, // TL → top-left of output
      outputWidth,
      0, // TR → top-right of output
      outputWidth,
      outputHeight, // BR → bottom-right of output
      0,
      outputHeight, // BL → bottom-left of output
    ])

    // Calculate perspective transform matrix
    transformMatrix = cv.getPerspectiveTransform(srcPoints, dstPoints)

    // Apply perspective warp
    const outputData = warpImageData(
      imageData,
      transformMatrix,
      outputWidth,
      outputHeight,
      cv.INTER_LINEAR,
      cv.BORDER_CONSTANT
    )

    // Copy result to canvas
    const outputCtx = canvas.getContext('2d')
    if (!outputCtx) return false
    outputCtx.putImageData(outputData, 0, 0)

    return true
  } catch (err) {
    console.error('[perspectiveTransform] Error:', err)
    return false
  } finally {
    // Clean up OpenCV matrices
    srcPoints?.delete()
    dstPoints?.delete()
    transformMatrix?.delete()
  }
}

/** OpenCV.js's warpPerspective of an RGBA picture through M into a new width × height picture */
function warpImageData(
  imageData: ImageData,
  M: CvMat,
  width: number,
  height: number,
  flags: number,
  border: number
): ImageData {
  const cv = window.cv
  let src: CvMat | null = null
  let dst: CvMat | null = null
  try {
    src = cv.matFromImageData(imageData)
    dst = new cv.Mat(height, width, cv.CV_8UC4)
    cv.warpPerspective(src, dst, M, { width, height }, flags, border)
    return new ImageData(new Uint8ClampedArray(dst.data), width, height)
  } finally {
    src?.delete()
    dst?.delete()
  }
}

/**
 * The slot canvas for n columns (Gitea #68, slotCut.ts) from one frame's pixels, as Python's
 * slotcut.py makes it: canvas px -> picture px through M = H · A, bilinear, the edge pixel
 * repeated outside the frame. RGBA, opaque. Null when OpenCV isn't ready or the warp fails.
 */
export function warpSlotCanvasCv(
  pixels: ImageData,
  corners: QuadCorners,
  n: number
): ImageData | null {
  if (!isOpenCVReady()) return null
  const cv = window.cv
  const { width, height } = slotCanvasSize(n)
  let M: CvMat | null = null
  try {
    M = cv.matFromArray(3, 3, cv.CV_64FC1, Array.from(slotCanvasMap(corners, n)))
    return warpImageData(
      pixels,
      M,
      width,
      height,
      cv.INTER_LINEAR | cv.WARP_INVERSE_MAP,
      cv.BORDER_REPLICATE
    )
  } catch (err) {
    console.error('[perspectiveTransform] Slot canvas failed:', err)
    return null
  } finally {
    M?.delete()
  }
}

export interface RectifyToBase64Options extends RectifyOptions {
  /** JPEG quality (0-1, default 0.8) */
  jpegQuality?: number
}

/**
 * Rectify a quadrilateral region from video to a base64-encoded JPEG
 *
 * This is the function to use for remote camera streaming - it returns
 * a base64 string ready to send over the network.
 *
 * @param video - Source video element, or a canvas holding one captured frame
 * @param corners - Quadrilateral corners in the source's coordinates
 * @param options - Output size and quality options
 * @returns Base64-encoded JPEG (without data URL prefix), or null on failure
 */
export function rectifyQuadrilateralToBase64(
  video: HTMLVideoElement | HTMLCanvasElement,
  corners: QuadCorners,
  options: RectifyToBase64Options = {}
): string | null {
  const { jpegQuality = 0.8, ...rectifyOptions } = options

  // Create a temporary canvas
  const canvas = document.createElement('canvas')

  // Use the existing rectifyQuadrilateral function
  const success = rectifyQuadrilateral(video, corners, canvas, rectifyOptions)
  if (!success) {
    return null
  }

  // Convert to JPEG and return base64 (without data URL prefix)
  const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality)
  return dataUrl.split(',')[1]
}

/**
 * Create a rectified frame processor that continuously updates a canvas
 *
 * @param video - Source video element
 * @param corners - Quadrilateral corners
 * @param canvas - Output canvas
 * @param options - Rectify options
 * @returns Stop function
 */
export function createRectifiedFrameLoop(
  video: HTMLVideoElement,
  corners: QuadCorners,
  canvas: HTMLCanvasElement,
  options: RectifyOptions = {}
): () => void {
  let running = true
  let animationId: number | null = null

  const processFrame = () => {
    if (!running) return

    if (video.readyState >= 2) {
      // HAVE_CURRENT_DATA
      rectifyQuadrilateral(video, corners, canvas, options)
    }

    animationId = requestAnimationFrame(processFrame)
  }

  processFrame()

  return () => {
    running = false
    if (animationId !== null) {
      cancelAnimationFrame(animationId)
    }
  }
}
