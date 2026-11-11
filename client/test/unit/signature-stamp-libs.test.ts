import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bandedPlacement,
  centerLimits,
  clampPlacement,
  defaultPlacement,
  fittingWidth,
  handlePositions,
  handleRotation,
  keyboardStep,
  pinchPlacement,
  rotatedBox,
  samePlacement,
  scaleAbout,
  SHEET_RATIO,
  snapRotation,
  widthLimits,
} from '~/lib/stamps/placement.js'
import {
  acceptsStampFile,
  hasRealTransparency,
  looksLikeInkOnLightPaper,
  MAX_SOURCE_BYTES,
  removePaper,
  stampBounds,
} from '~/lib/stamps/cleanStampPhoto.js'
import {
  forgetStamp,
  readRememberedStamp,
  REMEMBERED_STAMP_KEY,
  rememberStamp,
} from '~/lib/stamps/rememberedStamp.js'
import { stampHasContent, stampSpecFromDetails, STAMP_INKS } from '~/lib/stamps/stampDrawing.js'
import { penFor, scaleStrokes } from '~/lib/stamps/stampComposite.js'

const sheet = { w: 600, h: 600 / SHEET_RATIO }
const WIDE = 2.2
const ROUND = 1

// A small deterministic generator, so the property checks are repeatable.
function random(seed: number) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

function onSheet(placement: { x: number, y: number, w: number, rotation: number }, aspect: number) {
  const box = rotatedBox(placement, aspect, sheet)
  const slack = 1e-6 * sheet.w
  return box.x >= -slack && box.y >= -slack && box.x + box.w <= sheet.w + slack && box.y + box.h <= sheet.h + slack
}

describe('stamp placement', () => {
  it('lands a wide stamp at about half the width and a round one inside the height', () => {
    const wide = defaultPlacement(WIDE, sheet)
    expect(wide).toMatchObject({ x: 0.5, y: 0.5, rotation: 0 })
    expect(wide.w).toBeCloseTo(0.5, 5)
    expect(onSheet(wide, WIDE)).toBe(true)

    const round = defaultPlacement(ROUND, sheet)
    expect(round.w * sheet.w).toBeLessThan(sheet.h)
    expect(onSheet(round, ROUND)).toBe(true)
  })

  it('never lets an untilted stamp grow taller than the sheet', () => {
    expect(widthLimits(ROUND, sheet).max * sheet.w).toBeCloseTo(sheet.h, 5)
    expect(widthLimits(6, sheet).max).toBe(1)
    expect(widthLimits(WIDE, sheet).min).toBeGreaterThan(0)
  })

  it('needs a smaller width to fit a tilted stamp', () => {
    const upright = fittingWidth({ x: 0.5, y: 0.5, w: 0.5, rotation: 0 }, ROUND, sheet).max
    const tilted = fittingWidth({ x: 0.5, y: 0.5, w: 0.5, rotation: 30 }, ROUND, sheet).max
    expect(tilted).toBeLessThan(upright)
  })

  it('keeps the centre where all of the stamp stays on the sheet', () => {
    const limits = centerLimits({ x: 0.5, y: 0.5, w: 0.3, rotation: 0 }, WIDE, sheet)
    expect(limits.x.min).toBeCloseTo(0.15, 5)
    expect(limits.x.max).toBeCloseTo(0.85, 5)
    expect(limits.y.min).toBeGreaterThan(0)
    expect(limits.y.max).toBeLessThan(1)
  })

  it('settles every placement, however wild, with the whole stamp on the sheet', () => {
    const next = random(7)
    for (let i = 0; i < 400; i += 1) {
      const aspect = 0.4 + next() * 4
      const raw = { x: next() * 3 - 1, y: next() * 3 - 1, w: next() * 2.5, rotation: next() * 720 - 360 }
      const settled = clampPlacement(raw, aspect, sheet)
      expect(onSheet(settled, aspect)).toBe(true)
      expect(settled.rotation).toBeGreaterThanOrEqual(-180)
      expect(settled.rotation).toBeLessThanOrEqual(180)
      // Settling twice changes nothing.
      expect(samePlacement(clampPlacement(settled, aspect, sheet), settled)).toBe(true)
    }
  })

  it('leaves a placement already inside the limits alone', () => {
    const inside = { x: 0.4, y: 0.5, w: 0.3, rotation: 4 }
    expect(samePlacement(clampPlacement(inside, WIDE, sheet), inside)).toBe(true)
  })

  it('resists past the edge while a gesture runs, without stopping dead', () => {
    const limits = centerLimits({ x: 0.5, y: 0.5, w: 0.3, rotation: 0 }, WIDE, sheet)
    const dragged = { x: limits.x.max + 0.2, y: 0.5, w: 0.3, rotation: 0 }
    const banded = bandedPlacement(dragged, WIDE, sheet)
    expect(banded.x).toBeGreaterThan(limits.x.max)
    expect(banded.x).toBeLessThan(dragged.x)
    const further = bandedPlacement({ ...dragged, x: dragged.x + 0.2 }, WIDE, sheet)
    expect(further.x - banded.x).toBeLessThan(0.2)
    expect(further.x).toBeGreaterThan(banded.x)
  })

  it('resists growing past the largest size in proportion', () => {
    const { max } = fittingWidth({ x: 0.5, y: 0.5, w: 1, rotation: 0 }, ROUND, sheet)
    const banded = bandedPlacement({ x: 0.5, y: 0.5, w: max * 2, rotation: 0 }, ROUND, sheet)
    expect(banded.w).toBeGreaterThan(max)
    expect(banded.w).toBeLessThan(max * 2)
  })

  it('keeps the point under two fingers where it was', () => {
    const start = { placement: { x: 0.5, y: 0.5, w: 0.3, rotation: 0 }, points: [{ x: 250, y: 120 }, { x: 350, y: 120 }] }
    // The fingers spread apart about their midpoint: the centre stays, the stamp doubles.
    const spread = pinchPlacement(start, [{ x: 200, y: 120 }, { x: 400, y: 120 }], sheet)
    expect(spread.x).toBeCloseTo(0.5, 6)
    expect(spread.y).toBeCloseTo(0.5, 6)
    expect(spread.w).toBeCloseTo(0.6, 6)
    // A quarter turn of the fingers turns the stamp a quarter.
    const turned = pinchPlacement(start, [{ x: 300, y: 70 }, { x: 300, y: 170 }], sheet)
    expect(turned.rotation).toBeCloseTo(90, 6)
  })

  it('scales about the pointer, so the point under it stays put', () => {
    const placement = { x: 0.5, y: 0.5, w: 0.3, rotation: 0 }
    const pointer = { x: 390, y: 120 }
    const scaled = scaleAbout(placement, 1.5, pointer, sheet)
    expect(scaled.w).toBeCloseTo(0.45, 6)
    // The centre moved away from the pointer by the same factor.
    expect(scaled.x * sheet.w - pointer.x).toBeCloseTo((placement.x * sheet.w - pointer.x) * 1.5, 6)
  })

  it('turns by the angle the rotate handle swept around the centre', () => {
    const placement = { x: 0.5, y: 0.5, w: 0.3, rotation: 10 }
    const centre = { x: 300, y: 120 }
    const turned = handleRotation(placement, { x: centre.x, y: centre.y - 50 }, { x: centre.x + 50, y: centre.y }, sheet)
    expect(turned).toBeCloseTo(100, 6)
  })

  it('snaps near-upright and near-quarter tilts', () => {
    expect(snapRotation(1.5)).toBe(0)
    expect(snapRotation(-91)).toBe(-90)
    expect(snapRotation(7)).toBe(7)
  })

  it('moves, sizes and turns from the keyboard, by physical key for turning', () => {
    const placement = { x: 0.5, y: 0.5, w: 0.3, rotation: 0 }
    expect(keyboardStep(placement, { key: 'ArrowLeft' } as KeyboardEvent)!.x).toBeCloseTo(0.49, 6)
    expect(keyboardStep(placement, { key: 'ArrowRight', shiftKey: true } as KeyboardEvent)!.x).toBeCloseTo(0.55, 6)
    expect(keyboardStep(placement, { key: '+' } as KeyboardEvent)!.w).toBeGreaterThan(0.3)
    expect(keyboardStep(placement, { key: '-' } as KeyboardEvent)!.w).toBeLessThan(0.3)
    // A Hebrew layout sends "]" from another key name; the physical key counts.
    expect(keyboardStep(placement, { key: 'ץ', code: 'BracketRight' } as KeyboardEvent)!.rotation).toBe(1)
    expect(keyboardStep({ ...placement, x: 0.2 }, { key: 'Home' } as KeyboardEvent)).toMatchObject({ x: 0.5, y: 0.5 })
    expect(keyboardStep(placement, { key: 'a' } as KeyboardEvent)).toBeNull()
  })
})

describe('stamp handles', () => {
  const margin = 9
  const inside = (point: { x: number, y: number }) =>
    point.x >= margin - 1e-6 && point.x <= sheet.w - margin + 1e-6 && point.y >= margin - 1e-6 && point.y <= sheet.h - margin + 1e-6

  it('puts the turning handle on a stem above a stamp with room above it', () => {
    const chrome = handlePositions({ x: 0.5, y: 0.6, w: 0.3, rotation: 0 }, WIDE, sheet)
    expect(chrome.stem).not.toBeNull()
    expect(chrome.rotate.y).toBeLessThan(0.6 * sheet.h)
    expect(chrome.rotate.x).toBeCloseTo(300, 6)
    expect(chrome.corners.map(corner => corner.corner)).toEqual(['nw', 'ne', 'se', 'sw'])
    expect([...chrome.corners, chrome.rotate].every(inside)).toBe(true)
  })

  it('moves the turning handle below a stamp pushed against the top', () => {
    const placement = clampPlacement({ x: 0.5, y: 0, w: 0.3, rotation: 0 }, WIDE, sheet)
    const chrome = handlePositions(placement, WIDE, sheet)
    expect(chrome.stem).not.toBeNull()
    expect(chrome.rotate.y).toBeGreaterThan(placement.y * sheet.h)
    expect(inside(chrome.rotate)).toBe(true)
  })

  it('keeps every handle on the sheet when the stamp fills it', () => {
    const placement = clampPlacement({ x: 0.5, y: 0.5, w: 5, rotation: 0 }, ROUND, sheet)
    const chrome = handlePositions(placement, ROUND, sheet)
    expect(chrome.stem).toBeNull()
    expect([...chrome.corners, chrome.rotate].every(inside)).toBe(true)
  })

  it('keeps every handle on the sheet for any settled placement', () => {
    const next = random(11)
    for (let i = 0; i < 200; i += 1) {
      const aspect = 0.4 + next() * 4
      const placement = clampPlacement({ x: next(), y: next(), w: next() * 1.2, rotation: next() * 360 - 180 }, aspect, sheet)
      const chrome = handlePositions(placement, aspect, sheet)
      expect([...chrome.corners, chrome.rotate].every(inside)).toBe(true)
    }
  })
})

describe('stamp photo cleaning', () => {
  type Pixels = { data: Uint8ClampedArray, width: number, height: number }

  // A phone photo of a stamp: paper lit unevenly, a blue ring with a bar
  // through it, and one speck of dust far from the stamp.
  function photo(): Pixels {
    const width = 160
    const height = 120
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4
        const light = 236 - (x / width) * 34 - (y / height) * 12
        data[i] = light
        data[i + 1] = light - 3
        data[i + 2] = light - 10
        data[i + 3] = 255
        const d = Math.hypot(x - 70, y - 60)
        const ring = Math.abs(d - 30) < 3
        const bar = Math.abs(y - 60) < 2 && Math.abs(x - 70) < 22
        if (ring || bar) {
          data[i] = 40
          data[i + 1] = 70
          data[i + 2] = 190
        }
      }
    }
    const speck = (4 * width + 152) * 4
    data[speck] = 60
    data[speck + 1] = 60
    data[speck + 2] = 60
    return { data, width, height }
  }

  const alphaAt = (image: Pixels, x: number, y: number) => image.data[(y * image.width + x) * 4 + 3]

  it('takes the paper away and keeps the ink in its own colour', () => {
    const cleaned = removePaper(photo())
    // Paper, bright and shaded alike, is clear.
    expect(alphaAt(cleaned, 5, 115)).toBe(0)
    expect(alphaAt(cleaned, 150, 60)).toBe(0)
    expect(alphaAt(cleaned, 70, 40)).toBe(0)
    // The ring is solid and stays blue.
    const i = (60 * cleaned.width + 100) * 4
    expect(cleaned.data[i + 3]).toBeGreaterThan(200)
    expect(cleaned.data[i + 2]).toBeGreaterThan(cleaned.data[i] + 80)
  })

  it('crops tight around the stamp and ignores a speck of dust', () => {
    const bounds = stampBounds(removePaper(photo()))!
    expect(bounds).not.toBeNull()
    expect(bounds.x).toBeGreaterThan(30)
    expect(bounds.x).toBeLessThanOrEqual(38)
    expect(bounds.x + bounds.width).toBeLessThan(112)
    expect(bounds.y).toBeGreaterThan(20)
    expect(bounds.y + bounds.height).toBeLessThan(100)
  })

  it('finds no stamp on blank paper', () => {
    const blank = photo()
    for (let i = 0; i < blank.data.length; i += 4) {
      blank.data[i] = 230
      blank.data[i + 1] = 228
      blank.data[i + 2] = 222
    }
    expect(stampBounds(removePaper(blank))).toBeNull()
  })

  it('tells a photo of paper from a dark picture and from one already transparent', () => {
    expect(looksLikeInkOnLightPaper(photo())).toBe(true)
    const dark = photo()
    for (let i = 0; i < dark.data.length; i += 4) {
      dark.data[i] = 30
      dark.data[i + 1] = 30
      dark.data[i + 2] = 35
    }
    expect(looksLikeInkOnLightPaper(dark)).toBe(false)

    expect(hasRealTransparency(photo())).toBe(false)
    const exported = photo()
    for (let i = 3; i < exported.data.length; i += 4) exported.data[i] = 0
    expect(hasRealTransparency(exported)).toBe(true)
  })

  it('accepts camera and image files and refuses SVG and oversized files', () => {
    expect(acceptsStampFile({ name: 'IMG_2041.HEIC', type: 'image/heic', size: 3_000_000 })).toEqual({ ok: true })
    expect(acceptsStampFile({ name: 'stamp.png', type: '', size: 10 })).toEqual({ ok: true })
    expect(acceptsStampFile({ name: 'stamp.svg', type: 'image/svg+xml', size: 10 })).toEqual({ ok: false, reason: 'svg' })
    expect(acceptsStampFile({ name: 'stamp.png', type: 'image/png', size: MAX_SOURCE_BYTES + 1 })).toEqual({ ok: false, reason: 'too_large' })
    expect(acceptsStampFile({ name: 'stamp.pdf', type: 'application/pdf', size: 10 })).toEqual({ ok: false, reason: 'type' })
    expect(acceptsStampFile(null)).toEqual({ ok: false, reason: 'invalid' })
  })
})

describe('the stamp remembered on this device', () => {
  beforeEach(() => vi.stubGlobal('window', { localStorage: globalThis.localStorage }))
  afterEach(() => {
    forgetStamp()
    vi.unstubAllGlobals()
  })

  it('keeps a stamp only when asked, and forgets it in one step', () => {
    expect(readRememberedStamp()).toBeNull()
    expect(rememberStamp('data:image/png;base64,AAAA')).toBe(true)
    expect(readRememberedStamp()).toMatchObject({ image: 'data:image/png;base64,AAAA' })
    forgetStamp()
    expect(readRememberedStamp()).toBeNull()
  })

  it('ignores anything in its place that is not a PNG it wrote', () => {
    globalThis.localStorage.setItem(REMEMBERED_STAMP_KEY, JSON.stringify({ v: 1, image: 'data:image/svg+xml;base64,AAAA' }))
    expect(readRememberedStamp()).toBeNull()
    globalThis.localStorage.setItem(REMEMBERED_STAMP_KEY, '{not json')
    expect(readRememberedStamp()).toBeNull()
    expect(rememberStamp(42 as unknown as string)).toBe(false)
  })
})

describe('the stamp maker', () => {
  it('builds a company stamp from the details, with the registration line', () => {
    const spec = stampSpecFromDetails({ name: '  כהן   ושות\' בע"מ ', idType: 'company', idNumber: '512345678', address: 'הרצל 1, תל אביב' })
    expect(spec).toMatchObject({ shape: 'rect', lines: ['כהן ושות\' בע"מ', 'ח.פ. 512345678', 'הרצל 1, תל אביב'] })
    expect(spec.color).toBe(STAMP_INKS[0].value)
    expect(stampHasContent(spec)).toBe(true)
  })

  it('writes an authorised dealer number as ע.מ. and a round stamp around the edge', () => {
    const spec = stampSpecFromDetails({ name: 'סטודיו לדוגמה', idType: 'dealer', idNumber: '034567891', shape: 'round', color: STAMP_INKS[1].value })
    expect(spec).toMatchObject({ shape: 'round', top: 'סטודיו לדוגמה', center: 'ע.מ. 034567891', color: STAMP_INKS[1].value })
  })

  it('falls back to a known ink and says when there is nothing to stamp', () => {
    expect(stampSpecFromDetails({ name: 'א', color: '#ff00ff' }).color).toBe(STAMP_INKS[0].value)
    expect(stampHasContent(stampSpecFromDetails({}))).toBe(false)
  })
})

describe('the signature over the stamp', () => {
  it('sizes the pen to the sheet, so a signature looks alike on every screen', () => {
    expect(penFor(1200).maxWidth).toBeCloseTo(penFor(600).maxWidth * 2, 6)
    expect(penFor(100).minWidth).toBe(0.6)
  })

  it('carries strokes between sheet sizes', () => {
    const strokes = [{ penColor: '#111', points: [{ x: 10, y: 20, time: 1, pressure: 0.5 }] }]
    expect(scaleStrokes(strokes, 300, 600)[0].points[0]).toMatchObject({ x: 20, y: 40, time: 1 })
    expect(scaleStrokes(strokes, 300, 300)).toBe(strokes)
    expect(scaleStrokes(null, 300, 600)).toEqual([])
  })
})
