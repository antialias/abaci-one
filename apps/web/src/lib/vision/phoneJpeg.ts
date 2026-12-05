/**
 * The phone pipeline's JPEG in the page (phonePipeline.ts's EncodeJpeg): the picture onto a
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
