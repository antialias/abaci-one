/**
 * The phone pipeline's JPEG (phonePipeline.ts's EncodeJpeg) in the page: the picture onto a
 * canvas, scaled onto a second one when a size is asked, and the canvas's JPEG.
 */

import type { EncodeJpeg } from './phonePipeline'

export function createCanvasJpegEncoder(): EncodeJpeg {
  let picture: HTMLCanvasElement | null = null
  let scaled: HTMLCanvasElement | null = null
  return (image, quality, size) => {
    picture ??= document.createElement('canvas')
    picture.width = image.width
    picture.height = image.height
    const ctx = picture.getContext('2d')
    if (!ctx) return null
    const data = ctx.createImageData(image.width, image.height)
    data.data.set(image.data)
    ctx.putImageData(data, 0, 0)
    let out = picture
    if (size && (size.width !== image.width || size.height !== image.height)) {
      scaled ??= document.createElement('canvas')
      scaled.width = size.width
      scaled.height = size.height
      const sctx = scaled.getContext('2d')
      if (!sctx) return null
      sctx.drawImage(picture, 0, 0, size.width, size.height)
      out = scaled
    }
    return out.toDataURL('image/jpeg', quality).split(',')[1] ?? null
  }
}

/** Bytes as base64, in chunks (a whole JPEG in one String.fromCharCode overflows the stack) */
export function bytesToBase64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

/** The same in a worker: OffscreenCanvas, and its convertToBlob for the JPEG */
export function createOffscreenJpegEncoder(): EncodeJpeg {
  let picture: OffscreenCanvas | null = null
  let scaled: OffscreenCanvas | null = null
  return async (image, quality, size) => {
    picture ??= new OffscreenCanvas(image.width, image.height)
    picture.width = image.width
    picture.height = image.height
    const ctx = picture.getContext('2d')
    if (!ctx) return null
    ctx.putImageData(new ImageData(image.data, image.width, image.height), 0, 0)
    let out = picture
    if (size && (size.width !== image.width || size.height !== image.height)) {
      scaled ??= new OffscreenCanvas(size.width, size.height)
      scaled.width = size.width
      scaled.height = size.height
      const sctx = scaled.getContext('2d')
      if (!sctx) return null
      sctx.drawImage(picture, 0, 0, size.width, size.height)
      out = scaled
    }
    const blob = await out.convertToBlob({ type: 'image/jpeg', quality })
    return bytesToBase64(new Uint8Array(await blob.arrayBuffer()))
  }
}
