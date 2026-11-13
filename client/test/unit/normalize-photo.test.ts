import { describe, it, expect } from 'vitest'
import {
  isPhoto,
  isModelReadable,
  needsNormalizing,
  targetDimensions,
  jpegName,
  MAX_IMAGE_EDGE,
  MAX_TALL_IMAGE_EDGE,
  MAX_DRAW_PIXELS,
  RECODE_ABOVE_BYTES,
  MODEL_IMAGE_TYPES,
} from '../../lib/forms/normalize-photo.js'

function fileLike(name: string, type: string, size = 100) {
  return { name, type, size } as unknown as File
}

describe('what counts as a picture', () => {
  it('sees a photograph by its type', () => {
    expect(isPhoto(fileLike('page.jpg', 'image/jpeg'))).toBe(true)
  })

  it('leaves documents alone', () => {
    expect(isPhoto(fileLike('contract.pdf', 'application/pdf'))).toBe(false)
    expect(isPhoto(fileLike('brief.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))).toBe(false)
  })

  // A HEIC off the camera roll often arrives with no type at all, because the
  // browser has no handler registered for it. Missing that case would send the
  // one format this exists for straight through unconverted.
  it('still recognises a camera-roll HEIC with no reported type', () => {
    expect(isPhoto(fileLike('IMG_4210.HEIC', ''))).toBe(true)
  })
})

describe('what the model can open', () => {
  it('accepts exactly what the vision API documents', () => {
    expect(MODEL_IMAGE_TYPES).toEqual(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
  })

  it('refuses HEIC, which is what every iPhone shoots', () => {
    expect(isModelReadable(fileLike('IMG_4210.HEIC', 'image/heic'))).toBe(false)
    expect(isModelReadable(fileLike('IMG_4210.heif', 'image/heif'))).toBe(false)
  })
})

describe('deciding whether to decode', () => {
  it('always converts a format the model cannot read', () => {
    expect(needsNormalizing(fileLike('IMG_4210.HEIC', 'image/heic', 2048))).toBe(true)
  })

  it('converts an untyped camera-roll file rather than guessing', () => {
    expect(needsNormalizing(fileLike('IMG_4210.HEIC', '', 2048))).toBe(true)
  })

  it('shrinks a large photo even though the model could read it', () => {
    expect(needsNormalizing(fileLike('page.jpg', 'image/jpeg', RECODE_ABOVE_BYTES + 1))).toBe(true)
  })

  // Decoding costs real time on a phone, and a file this small cannot be near
  // the edge limit at any plausible compression.
  it('leaves a small screenshot completely alone', () => {
    expect(needsNormalizing(fileLike('shot.png', 'image/png', 40_000))).toBe(false)
  })

  it('never touches a PDF, however large', () => {
    expect(needsNormalizing(fileLike('scan.pdf', 'application/pdf', 9_000_000))).toBe(false)
  })
})

describe('the size it draws at', () => {
  it('caps the long edge and keeps the aspect ratio', () => {
    const target = targetDimensions(4032, 3024)

    expect(target.width).toBe(MAX_IMAGE_EDGE)
    expect(target.height).toBe(1500)
    expect(target.scaled).toBe(true)
  })

  it('caps a portrait photo by its height', () => {
    const target = targetDimensions(3024, 4032)

    expect(target.height).toBe(MAX_IMAGE_EDGE)
    expect(target.width).toBe(1500)
  })

  // Upscaling a small image adds bytes and no detail.
  it('never enlarges anything', () => {
    expect(targetDimensions(800, 600)).toEqual({ width: 800, height: 600, scaled: false })
  })

  // The server cuts a tall screenshot into screen-sized pieces, and each piece
  // needs the width a single screenshot has. Shrunk by its long edge, this one
  // would reach the server 260 pixels wide.
  it('keeps a full-length screenshot at full size so it can be cut into pages', () => {
    expect(targetDimensions(1170, 9000)).toEqual({ width: 1170, height: 9000, scaled: false })
  })

  it('bounds a tall image by its width, not its length', () => {
    const target = targetDimensions(2400, 7200)

    expect(target.width).toBe(MAX_IMAGE_EDGE)
    expect(target.height).toBe(6000)
    expect(target.scaled).toBe(true)
  })

  it('stops a very long capture at the length limit', () => {
    const target = targetDimensions(800, 40000)

    expect(target.height).toBe(MAX_TALL_IMAGE_EDGE)
    expect(target.width).toBe(320)
  })

  // Past this Safari on iOS cannot allocate the canvas at all.
  it('never draws more pixels than a phone browser can hold', () => {
    const target = targetDimensions(2000, 15000)

    expect(target.width * target.height).toBeLessThanOrEqual(MAX_DRAW_PIXELS)
    expect(target.height / target.width).toBeCloseTo(7.5, 1)
    expect(target.scaled).toBe(true)
  })

  it('still caps a wide image by its long edge, which nothing cuts', () => {
    const target = targetDimensions(9000, 1170)

    expect(target.width).toBe(MAX_IMAGE_EDGE)
    expect(target.height).toBe(260)
  })

  it('treats a page-shaped photo as a photo', () => {
    const target = targetDimensions(1000, 2500)

    expect(target.height).toBe(MAX_IMAGE_EDGE)
    expect(target.width).toBe(800)
  })
})

describe('the name the converted file carries', () => {
  // The name is what the author reads in the tray and what the prompt refers
  // the model to. A row saying ".heic" that is in fact a JPEG is a small lie
  // that becomes a confusing one as soon as anything goes wrong.
  it('renames to match what the file now is', () => {
    expect(jpegName('IMG_4210.HEIC')).toBe('IMG_4210.jpg')
    expect(jpegName('שאלון רפואי.heic')).toBe('שאלון רפואי.jpg')
  })

  it('copes with a name that has no extension', () => {
    expect(jpegName('scan')).toBe('scan.jpg')
  })

  it('never produces a nameless file', () => {
    expect(jpegName('')).toBe('image.jpg')
    expect(jpegName(undefined as unknown as string)).toBe('image.jpg')
  })
})
