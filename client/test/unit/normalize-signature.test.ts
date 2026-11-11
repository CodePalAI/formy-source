// Signature normalization — ported from upstream OpnForm #1236 and adapted.
//
// Formy stores signatures as legal evidence and replays them into Browsershot
// PDFs and Morning documents, so the export has to be deterministic: cropped to
// the ink, flattened to black-on-white, and independent of the signer's screen
// size or colour scheme.

import { describe, it, expect, vi } from 'vitest'

import {
  normalizeSignatureCanvas,
  getNormalizedSignatureData,
} from '../../lib/forms/normalize-signature.js'

/**
 * Minimal 2D canvas stub. `pixels` is an RGBA buffer for the source canvas;
 * only the alpha channel matters to the bounds scan.
 */
function makeCanvas(width, height, pixels = null) {
  const calls = []
  const context = {
    getImageData: () => ({
      data: pixels ?? new Uint8ClampedArray(width * height * 4),
    }),
    drawImage: (...args) => calls.push(['drawImage', ...args]),
    fillRect: (...args) => calls.push(['fillRect', ...args]),
    set globalCompositeOperation(value) {
      calls.push(['composite', value])
    },
    set fillStyle(value) {
      calls.push(['fillStyle', value])
    },
  }

  return {
    width,
    height,
    calls,
    getContext: () => context,
    toDataURL: () => 'data:image/png;base64,normalized',
  }
}

/** Builds an RGBA buffer with an opaque rectangle of ink. */
function withInk(width, height, { x0, y0, x1, y1 }) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      pixels[(y * width + x) * 4 + 3] = 255
    }
  }
  return pixels
}

describe('normalizeSignatureCanvas', () => {
  it('crops to the ink bounds plus padding instead of exporting the whole pad', () => {
    const source = makeCanvas(400, 200, withInk(400, 200, { x0: 100, y0: 80, x1: 140, y1: 110 }))
    const target = makeCanvas(0, 0)

    normalizeSignatureCanvas(source, () => target)

    // padding = max(8, round(min(400,200) * 0.04)) = 8
    // x: 100-8 = 92, right: 140+8+1 = 149  -> width 57
    // y: 80-8 = 72,  bottom: 110+8+1 = 119 -> height 47
    expect(target.width).toBe(57)
    expect(target.height).toBe(47)

    const drawImage = target.calls.find((call) => call[0] === 'drawImage')
    expect(drawImage.slice(1)).toEqual([source, 92, 72, 57, 47, 0, 0, 57, 47])
  })

  it('clamps padding to the canvas edges when the signature runs to the border', () => {
    const source = makeCanvas(100, 100, withInk(100, 100, { x0: 0, y0: 0, x1: 99, y1: 99 }))
    const target = makeCanvas(0, 0)

    normalizeSignatureCanvas(source, () => target)

    expect(target.width).toBe(100)
    expect(target.height).toBe(100)
  })

  it('falls back to the full canvas when nothing was drawn', () => {
    const source = makeCanvas(320, 160)
    const target = makeCanvas(0, 0)

    normalizeSignatureCanvas(source, () => target)

    expect(target.width).toBe(320)
    expect(target.height).toBe(160)
  })

  it('flattens the ink to black over an opaque white sheet', () => {
    const source = makeCanvas(100, 100, withInk(100, 100, { x0: 10, y0: 10, x1: 20, y1: 20 }))
    const target = makeCanvas(0, 0)

    const result = normalizeSignatureCanvas(source, () => target)

    const ops = target.calls.filter((call) => ['composite', 'fillStyle'].includes(call[0]))
    expect(ops).toEqual([
      ['composite', 'source-in'],
      ['fillStyle', '#000000'],
      ['composite', 'destination-over'],
      ['fillStyle', '#ffffff'],
    ])
    expect(result).toBe('data:image/png;base64,normalized')
  })
})

describe('getNormalizedSignatureData', () => {
  it('returns null for an empty pad without touching the canvas', () => {
    const normalize = vi.fn()
    const pad = { isEmpty: () => true, signaturePad: { canvas: makeCanvas(10, 10) } }

    expect(getNormalizedSignatureData(pad, normalize)).toBeNull()
    expect(normalize).not.toHaveBeenCalled()
  })

  it('normalizes the underlying canvas when one is available', () => {
    const canvas = makeCanvas(10, 10)
    const pad = { isEmpty: () => false, signaturePad: { canvas } }

    const result = getNormalizedSignatureData(pad, () => 'data:image/png;base64,ok')

    expect(result).toBe('data:image/png;base64,ok')
  })

  it('falls back to the pad export when normalization throws', () => {
    const pad = {
      isEmpty: () => false,
      signaturePad: { canvas: makeCanvas(10, 10) },
      saveSignature: () => ({ isEmpty: false, data: 'data:image/png;base64,fallback' }),
    }

    const result = getNormalizedSignatureData(pad, () => {
      throw new Error('tainted canvas')
    })

    // A cross-origin or zero-sized canvas must not cost the signer their
    // signature — the pad's own export is still valid evidence.
    expect(result).toBe('data:image/png;base64,fallback')
  })

  it('falls back to the pad export when there is no underlying canvas', () => {
    const pad = {
      isEmpty: () => false,
      saveSignature: () => ({ isEmpty: false, data: 'data:image/png;base64,padonly' }),
    }

    expect(getNormalizedSignatureData(pad, () => 'unused')).toBe('data:image/png;base64,padonly')
  })

  it('returns null when the pad reports an empty saved signature', () => {
    const pad = {
      isEmpty: () => false,
      saveSignature: () => ({ isEmpty: true, data: null }),
    }

    expect(getNormalizedSignatureData(pad, () => 'unused')).toBeNull()
  })

  it('returns null when there is no pad at all', () => {
    expect(getNormalizedSignatureData(null)).toBeNull()
  })
})
