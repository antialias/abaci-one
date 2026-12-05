/**
 * Frame Processor for Abacus Vision
 *
 * Slices pictures (an image, or a frame already cut out at the abacus) into column strips.
 */

import type { CalibrationGrid, ColumnMargins, ROI } from '@/types/vision'
import { rgbaPixels } from './cvPort'
import type { FrameColumnsBy } from './frameColumns'
import { COLUMN_H, COLUMN_W, cutSlotColumns } from './slotCut'

/**
 * Extract the Region of Interest from a video frame
 *
 * @param ctx - Canvas 2D context with the video frame drawn
 * @param roi - Region of interest coordinates
 * @returns ImageData for the ROI area
 */
export function extractROI(ctx: CanvasRenderingContext2D, roi: ROI): ImageData {
  return ctx.getImageData(
    Math.round(roi.x),
    Math.round(roi.y),
    Math.round(roi.width),
    Math.round(roi.height)
  )
}

/**
 * Slice a ROI image into individual column strips
 *
 * @param roiImageData - The extracted ROI image data
 * @param calibration - Calibration grid with column dividers and optional margins
 * @returns Array of ImageData, one per column (left to right)
 */
export function sliceIntoColumns(
  roiImageData: ImageData,
  calibration: CalibrationGrid
): ImageData[] {
  const { width, height } = roiImageData
  const { columnDividers, columnCount, margins } = calibration

  // Create an offscreen canvas for slicing
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!

  // Put the ROI image on the canvas
  ctx.putImageData(roiImageData, 0, 0)

  // Apply margins to get the effective column area
  // Margins are fractions of width/height to trim from each edge. A grid with none (one drawn by
  // hand in the training tools) trims the frame border a soroban usually has round its columns.
  const effectiveMargins = margins ?? { left: 0.06, right: 0.06, top: 0.02, bottom: 0.02 }
  const leftMargin = effectiveMargins.left
  const rightMargin = effectiveMargins.right
  const topMargin = effectiveMargins.top
  const bottomMargin = effectiveMargins.bottom

  // Calculate effective area after margins
  const effectiveLeft = Math.round(leftMargin * width)
  const effectiveRight = Math.round((1 - rightMargin) * width)
  const effectiveTop = Math.round(topMargin * height)
  const effectiveBottom = Math.round((1 - bottomMargin) * height)
  const effectiveWidth = effectiveRight - effectiveLeft
  const effectiveHeight = effectiveBottom - effectiveTop

  if (effectiveWidth <= 0 || effectiveHeight <= 0) {
    console.warn('[frameProcessor] Invalid margins result in zero-size area')
    return []
  }

  const columns: ImageData[] = []

  // Calculate column boundaries within the effective area
  const boundaries = [0, ...columnDividers, 1]

  for (let i = 0; i < columnCount; i++) {
    const startX = effectiveLeft + Math.round(boundaries[i] * effectiveWidth)
    const endX = effectiveLeft + Math.round(boundaries[i + 1] * effectiveWidth)
    const colWidth = endX - startX

    if (colWidth <= 0) continue

    // Extract column strip (use effective height for vertical cropping)
    const columnData = ctx.getImageData(startX, effectiveTop, colWidth, effectiveHeight)
    columns.push(columnData)
  }

  return columns
}

/**
 * Convert ImageData to grayscale
 *
 * @param imageData - Color image data
 * @returns Grayscale image data
 */
export function toGrayscale(imageData: ImageData): ImageData {
  const data = new Uint8ClampedArray(imageData.data)

  for (let i = 0; i < data.length; i += 4) {
    // Luminance formula: 0.299R + 0.587G + 0.114B
    const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])
    data[i] = gray // R
    data[i + 1] = gray // G
    data[i + 2] = gray // B
    // Alpha unchanged
  }

  return new ImageData(data, imageData.width, imageData.height)
}

/**
 * Resize ImageData to target dimensions
 *
 * @param imageData - Source image data
 * @param targetWidth - Target width
 * @param targetHeight - Target height
 * @returns Resized image data
 */
export function resizeImageData(
  imageData: ImageData,
  targetWidth: number,
  targetHeight: number
): ImageData {
  // Create source canvas
  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = imageData.width
  srcCanvas.height = imageData.height
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true })!
  srcCtx.putImageData(imageData, 0, 0)

  // Create destination canvas with target size
  const dstCanvas = document.createElement('canvas')
  dstCanvas.width = targetWidth
  dstCanvas.height = targetHeight
  const dstCtx = dstCanvas.getContext('2d', { willReadFrequently: true })!

  // Use high-quality scaling
  dstCtx.imageSmoothingEnabled = true
  dstCtx.imageSmoothingQuality = 'high'

  // Draw scaled image
  dstCtx.drawImage(srcCanvas, 0, 0, targetWidth, targetHeight)

  return dstCtx.getImageData(0, 0, targetWidth, targetHeight)
}

/**
 * Calculate pixel difference between two frames for motion detection
 *
 * @param frame1 - First frame ImageData
 * @param frame2 - Second frame ImageData
 * @returns Ratio of changed pixels (0-1)
 */
export function calculateFrameDiff(frame1: ImageData, frame2: ImageData): number {
  if (frame1.width !== frame2.width || frame1.height !== frame2.height) {
    return 1 // Different sizes = assume motion
  }

  const threshold = 30 // Pixel difference threshold
  let changedPixels = 0
  const totalPixels = frame1.width * frame1.height

  for (let i = 0; i < frame1.data.length; i += 4) {
    // Compare grayscale values (use red channel since we convert to grayscale)
    const diff = Math.abs(frame1.data[i] - frame2.data[i])
    if (diff > threshold) {
      changedPixels++
    }
  }

  return changedPixels / totalPixels
}

/**
 * Combine column digits into a full number
 *
 * @param digits - Array of digits (left to right, highest place value first)
 * @returns The combined number
 */
export function digitsToNumber(digits: number[]): number {
  if (digits.length === 0) return 0

  let result = 0
  for (const digit of digits) {
    result = result * 10 + digit
  }
  return result
}

/**
 * Get minimum confidence from classification results
 *
 * @param confidences - Array of confidence values
 * @returns Minimum confidence
 */
export function getMinConfidence(confidences: number[]): number {
  if (confidences.length === 0) return 0
  return Math.min(...confidences)
}

/**
 * Process an image frame for classification (for remote camera frames)
 *
 * @param image - Image element with the frame
 * @param calibration - Calibration grid (if null, assumes entire image is the abacus)
 * @param columnCount - Number of columns to slice into
 * @param columnWidth - Target column width for model input
 * @param columnHeight - Target column height for model input
 * @returns Array of preprocessed column ImageData ready for classification
 */
export function processImageFrame(
  image: HTMLImageElement,
  calibration: CalibrationGrid | null,
  columnCount: number,
  columnWidth: number = 64,
  columnHeight: number = 128
): ImageData[] {
  // Create canvas for image frame
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth || image.width
  canvas.height = image.naturalHeight || image.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!

  // Draw image frame
  ctx.drawImage(image, 0, 0)

  let roiData: ImageData

  if (calibration) {
    // Extract ROI using calibration
    roiData = extractROI(ctx, calibration.roi)
  } else {
    // No calibration - use entire image as ROI (already cropped by phone)
    roiData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  }

  // Create a synthetic calibration for slicing if none provided
  // IMPORTANT: When calibration is null (e.g., already-rectified canvas),
  // use small margins - the rectified view includes the frame area between ArUco markers,
  // but actual bead columns are slightly inset from the markers.
  // Use smaller margins than default (2% instead of 6%) since rectification is more precise.
  const sliceCalibration: CalibrationGrid = calibration ?? {
    roi: { x: 0, y: 0, width: canvas.width, height: canvas.height },
    columnCount,
    columnDividers: Array.from({ length: columnCount - 1 }, (_, i) => (i + 1) / columnCount),
    rotation: 0,
    margins: { left: 0.02, right: 0.02, top: 0.02, bottom: 0.02 }, // Small margins for rectified images
  }

  // Slice into columns
  const columns = sliceIntoColumns(roiData, sliceCalibration)

  // Preprocess each column
  return columns.map((col) => {
    // Convert to grayscale
    const gray = toGrayscale(col)
    // Resize to model input size
    return resizeImageData(gray, columnWidth, columnHeight)
  })
}

/** What a phone frame says about its columns (RemoteCameraFrame's fields) */
export interface PhoneFrameColumns {
  columns?: number
  columnsBy?: FrameColumnsBy
}

/**
 * A phone frame (auto mode, already cut by the phone) as column pictures for the reader.
 *
 * A frame that carries a column count is that count's slot canvas (Gitea #68): each column is cut
 * on its slot (slotCut.ts). A frame without one (an older phone page, or a phone that couldn't
 * count) is split evenly at the laptop's setting, as before. `count` is the number of columns
 * cut, `by` where it came from; `columns` is empty when the picture is not the slot canvas its
 * count says.
 */
export function processPhoneFrame(
  image: HTMLImageElement,
  frame: PhoneFrameColumns,
  settingColumns: number
): { columns: ImageData[]; count: number; by: FrameColumnsBy } {
  if (frame.columns === undefined) {
    return {
      columns: processImageFrame(image, null, settingColumns),
      count: settingColumns,
      by: 'setting',
    }
  }
  const count = frame.columns
  const by = frame.columnsBy ?? 'counted'
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth || image.width
  canvas.height = image.naturalHeight || image.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { columns: [], count, by }
  ctx.drawImage(image, 0, 0)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const cut = cutSlotColumns(rgbaPixels(pixels), count)
  if (!cut) {
    console.warn(
      '[frameProcessor] A frame for',
      count,
      'columns is not their slot canvas:',
      canvas.width,
      canvas.height
    )
    return { columns: [], count, by }
  }
  return { columns: cut.map(greyToImageData), count, by }
}

function greyToImageData(grey: Uint8Array): ImageData {
  const rgba = new Uint8ClampedArray(COLUMN_W * COLUMN_H * 4)
  for (let i = 0; i < grey.length; i++) {
    rgba[i * 4] = grey[i]
    rgba[i * 4 + 1] = grey[i]
    rgba[i * 4 + 2] = grey[i]
    rgba[i * 4 + 3] = 255
  }
  return new ImageData(rgba, COLUMN_W, COLUMN_H)
}
