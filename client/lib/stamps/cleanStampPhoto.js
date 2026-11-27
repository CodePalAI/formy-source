/**
 * Turning a photo of a stamp on paper into a stamp with no paper.
 *
 * Runs on the signer's device, on the pixels only. The paper is estimated
 * locally, so a shadow or a yellowed sheet does not become a grey box, and
 * every pixel gets a soft opacity from how far it is from the paper under it:
 * no threshold, so faint ink and the stamp's grain survive. The ink's own
 * colour is recovered from the mix, rather than painted over, and the result
 * is cropped tight around the stamp.
 *
 * The pure functions work on `{ data, width, height }` (an ImageData or
 * anything shaped like one), which keeps them testable without a browser.
 */

/** The longest side the photo is worked at. More only costs time. */
export const WORKING_SIDE = 1400

/** A photo larger than this is refused before it is decoded. */
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024

const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'image/bmp']

// How light a pixel of the photo is, 0 to 255: Rec. 709 weights on the
// stored bytes, in fixed point. It finds paper for the matte; it never picks
// a text colour (lib/forms/readable-text.js decides those).
function pixelLuma(r, g, b) {
  return (54 * r + 183 * g + 19 * b) / 256
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value
}

function smoothstep(t) {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

function percentile(sorted, p) {
  if (!sorted.length) return 0
  const index = clamp(Math.round((sorted.length - 1) * p), 0, sorted.length - 1)
  return sorted[index]
}

/** Whether a file is one this step can read. SVG never is. */
export function acceptsStampFile(file) {
  if (!file) return { ok: false, reason: 'invalid' }
  const name = String(file.name || '').toLowerCase()
  const type = String(file.type || '').toLowerCase()
  if (type === 'image/svg+xml' || name.endsWith('.svg') || name.endsWith('.svgz')) return { ok: false, reason: 'svg' }
  if (file.size > MAX_SOURCE_BYTES) return { ok: false, reason: 'too_large' }
  if (type && !ACCEPTED_TYPES.includes(type)) return { ok: false, reason: 'type' }
  if (!type && !/\.(png|jpe?g|webp|heic|heif|gif|bmp)$/.test(name)) return { ok: false, reason: 'type' }
  return { ok: true }
}

/**
 * Whether the image already carries its own transparency (a stamp exported
 * from a tool, say), in which case it is used as it is.
 */
export function hasRealTransparency(image, share = 0.01) {
  const { data } = image
  const total = data.length / 4
  const step = total > 400000 ? 3 : 1
  let seen = 0
  let clear = 0
  for (let i = 0; i < total; i += step) {
    seen += 1
    if (data[i * 4 + 3] < 245) clear += 1
  }
  return seen > 0 && clear / seen >= share
}

/**
 * Whether the picture is ink on something light: paper, a scan, a white
 * export. Only then is the background taken away without asking.
 */
export function looksLikeInkOnLightPaper(image) {
  const { data, width, height } = image
  const band = Math.max(2, Math.round(Math.min(width, height) * 0.06))
  const border = []
  const step = Math.max(1, Math.round((width * height) / 160000))
  let bright = 0
  let counted = 0
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4
      const lum = pixelLuma(data[i], data[i + 1], data[i + 2])
      counted += 1
      if (lum >= 150) bright += 1
      if (x < band || y < band || x >= width - band || y >= height - band) border.push(lum)
    }
  }
  if (!border.length || !counted) return false
  border.sort((a, b) => a - b)
  return percentile(border, 0.5) >= 140 && bright / counted >= 0.4
}

/**
 * The paper's colour at every pixel: the bright end of each tile, carried
 * over the tiles the ink fills and smoothed, then interpolated.
 *
 * @returns {Float32Array} RGB per pixel
 */
export function estimatePaper(image) {
  const { data, width, height } = image
  const tile = Math.max(12, Math.round(Math.max(width, height) / 24))
  const cols = Math.ceil(width / tile)
  const rows = Math.ceil(height / tile)
  const grid = new Float32Array(cols * rows * 4) // r, g, b, luma

  for (let ty = 0; ty < rows; ty += 1) {
    for (let tx = 0; tx < cols; tx += 1) {
      const x0 = tx * tile
      const y0 = ty * tile
      const x1 = Math.min(width, x0 + tile)
      const y1 = Math.min(height, y0 + tile)
      const lums = []
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = (y * width + x) * 4
          lums.push(pixelLuma(data[i], data[i + 1], data[i + 2]))
        }
      }
      const sorted = Float32Array.from(lums).sort()
      const cut = percentile(sorted, 0.85)
      let r = 0
      let g = 0
      let b = 0
      let n = 0
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = (y * width + x) * 4
          if (pixelLuma(data[i], data[i + 1], data[i + 2]) >= cut - 2) {
            r += data[i]
            g += data[i + 1]
            b += data[i + 2]
            n += 1
          }
        }
      }
      const g4 = (ty * cols + tx) * 4
      grid[g4] = n ? r / n : 255
      grid[g4 + 1] = n ? g / n : 255
      grid[g4 + 2] = n ? b / n : 255
      grid[g4 + 3] = pixelLuma(grid[g4], grid[g4 + 1], grid[g4 + 2])
    }
  }

  // A tile the stamp fills has no paper of its own: take the brightest
  // neighbour's, twice, so a thick stamp body is bridged too.
  for (let pass = 0; pass < 2; pass += 1) {
    const next = grid.slice()
    for (let ty = 0; ty < rows; ty += 1) {
      for (let tx = 0; tx < cols; tx += 1) {
        const self = (ty * cols + tx) * 4
        let best = self
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = tx + dx
            const ny = ty + dy
            if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
            const other = (ny * cols + nx) * 4
            if (grid[other + 3] > grid[best + 3]) best = other
          }
        }
        if (grid[best + 3] - grid[self + 3] > 24) {
          next[self] = grid[best]
          next[self + 1] = grid[best + 1]
          next[self + 2] = grid[best + 2]
          next[self + 3] = grid[best + 3]
        }
      }
    }
    grid.set(next)
  }

  // Lighting changes slowly; smooth the grid so tile edges never show.
  for (let pass = 0; pass < 2; pass += 1) {
    const next = grid.slice()
    for (let ty = 0; ty < rows; ty += 1) {
      for (let tx = 0; tx < cols; tx += 1) {
        let r = 0
        let g = 0
        let b = 0
        let n = 0
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = tx + dx
            const ny = ty + dy
            if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
            const other = (ny * cols + nx) * 4
            r += grid[other]
            g += grid[other + 1]
            b += grid[other + 2]
            n += 1
          }
        }
        const self = (ty * cols + tx) * 4
        next[self] = r / n
        next[self + 1] = g / n
        next[self + 2] = b / n
        next[self + 3] = pixelLuma(next[self], next[self + 1], next[self + 2])
      }
    }
    grid.set(next)
  }

  const paper = new Float32Array(width * height * 3)
  for (let y = 0; y < height; y += 1) {
    const gy = clamp((y + 0.5) / tile - 0.5, 0, rows - 1)
    const y0 = Math.floor(gy)
    const y1 = Math.min(rows - 1, y0 + 1)
    const fy = gy - y0
    for (let x = 0; x < width; x += 1) {
      const gx = clamp((x + 0.5) / tile - 0.5, 0, cols - 1)
      const x0 = Math.floor(gx)
      const x1 = Math.min(cols - 1, x0 + 1)
      const fx = gx - x0
      const a = (y0 * cols + x0) * 4
      const b = (y0 * cols + x1) * 4
      const c = (y1 * cols + x0) * 4
      const d = (y1 * cols + x1) * 4
      const p = (y * width + x) * 3
      for (let k = 0; k < 3; k += 1) {
        const top = grid[a + k] * (1 - fx) + grid[b + k] * fx
        const bottom = grid[c + k] * (1 - fx) + grid[d + k] * fx
        paper[p + k] = top * (1 - fy) + bottom * fy
      }
    }
  }
  return paper
}

/**
 * The soft matte: a new RGBA image where the paper is transparent and the
 * ink keeps its colour.
 */
export function removePaper(image) {
  const { data, width, height } = image
  const paper = estimatePaper(image)
  const total = width * height
  const distance = new Float32Array(total)
  for (let i = 0; i < total; i += 1) {
    const p = i * 3
    const q = i * 4
    const dr = paper[p] - data[q]
    const dg = paper[p + 1] - data[q + 1]
    const db = paper[p + 2] - data[q + 2]
    // Only what is darker or more coloured than the paper can be ink.
    const darker = Math.max(0, pixelLuma(paper[p], paper[p + 1], paper[p + 2]) - pixelLuma(data[q], data[q + 1], data[q + 2]))
    distance[i] = Math.max(darker, Math.sqrt(dr * dr + dg * dg + db * db) * 0.75)
  }

  const sample = []
  const step = Math.max(1, Math.round(total / 200000))
  for (let i = 0; i < total; i += step) sample.push(distance[i])
  const sorted = Float32Array.from(sample).sort()
  // Most of a stamp photo is paper, so the middle of the distances is the
  // paper's own noise; the far end is what full ink looks like here.
  const noise = percentile(sorted, 0.5)
  const low = clamp(noise * 2.2 + 6, 10, 42)
  const inkPixels = sorted.filter(value => value > low)
  const fullInk = inkPixels.length ? percentile(inkPixels, 0.9) : low + 80
  const high = Math.max(low + 36, fullInk * 0.8)

  const out = new Uint8ClampedArray(data.length)
  for (let i = 0; i < total; i += 1) {
    const q = i * 4
    const p = i * 3
    const alpha = smoothstep((distance[i] - low) / (high - low)) * (data[q + 3] / 255)
    if (alpha <= 0.004) {
      out[q] = 255
      out[q + 1] = 255
      out[q + 2] = 255
      out[q + 3] = 0
      continue
    }
    // Recover the ink under the mix: pixel = a * ink + (1 - a) * paper.
    const steady = Math.max(alpha, 0.35)
    out[q] = clamp(paper[p] + (data[q] - paper[p]) / steady, 0, 255)
    out[q + 1] = clamp(paper[p + 1] + (data[q + 1] - paper[p + 1]) / steady, 0, 255)
    out[q + 2] = clamp(paper[p + 2] + (data[q + 2] - paper[p + 2]) / steady, 0, 255)
    out[q + 3] = Math.round(alpha * 255)
  }
  return { data: out, width, height }
}

/**
 * The box holding the stamp: where the ink's mass is, so a speck of dust in a
 * corner does not stretch the crop. Padded a little; null when there is no ink.
 */
export function stampBounds(image, { minAlpha = 64, tail = 0.004, padRatio = 0.03 } = {}) {
  const { data, width, height } = image
  const columns = new Float64Array(width)
  const rowsMass = new Float64Array(height)
  let total = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3]
      if (alpha >= minAlpha) {
        columns[x] += alpha
        rowsMass[y] += alpha
        total += alpha
      }
    }
  }
  if (total <= 0) return null

  const range = (mass) => {
    let start = 0
    let end = mass.length - 1
    let acc = 0
    for (let i = 0; i < mass.length; i += 1) {
      acc += mass[i]
      if (acc > total * tail) {
        start = i
        break
      }
    }
    acc = 0
    for (let i = mass.length - 1; i >= 0; i -= 1) {
      acc += mass[i]
      if (acc > total * tail) {
        end = i
        break
      }
    }
    return [start, end]
  }

  const [x0, x1] = range(columns)
  const [y0, y1] = range(rowsMass)
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * padRatio) + 2
  const x = Math.max(0, x0 - pad)
  const y = Math.max(0, y0 - pad)
  const right = Math.min(width, x1 + pad + 1)
  const bottom = Math.min(height, y1 + pad + 1)
  if (right - x < 4 || bottom - y < 4) return null
  return { x, y, width: right - x, height: bottom - y }
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function decodeFile(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => decodeWithImage(file))
  }
  return decodeWithImage(file)
}

function decodeWithImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('decode'))
    }
    image.src = url
  })
}

/** Load any image source onto a canvas no larger than {@link WORKING_SIDE}. */
export function drawToWorkingCanvas(source, side = WORKING_SIDE) {
  const width = source.naturalWidth || source.width
  const height = source.naturalHeight || source.height
  if (!width || !height) throw new Error('decode')
  const scale = Math.min(1, side / Math.max(width, height))
  const canvas = createCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

function canvasFromImageData(image, bounds) {
  const area = bounds || { x: 0, y: 0, width: image.width, height: image.height }
  const canvas = createCanvas(area.width, area.height)
  const ctx = canvas.getContext('2d')
  const full = new ImageData(image.data instanceof Uint8ClampedArray ? image.data : new Uint8ClampedArray(image.data), image.width, image.height)
  ctx.putImageData(full, -area.x, -area.y, area.x, area.y, area.width, area.height)
  return canvas
}

/**
 * Read a stamp from a file the signer picked or photographed.
 *
 * @returns {Promise<{original: HTMLCanvasElement, cleaned: HTMLCanvasElement|null, cleanedByDefault: boolean, transparent: boolean}>}
 *   `original` is the picture as it came (made smaller), `cleaned` the
 *   stamp without the paper (null when nothing ink-like was found), and
 *   `cleanedByDefault` whether the cleaned one should be shown first.
 */
export async function readStampFile(file) {
  const accepted = acceptsStampFile(file)
  if (!accepted.ok) {
    const error = new Error(accepted.reason)
    error.reason = accepted.reason
    throw error
  }
  let source
  try {
    source = await decodeFile(file)
  } catch {
    const error = new Error('decode')
    error.reason = 'decode'
    throw error
  }
  const working = drawToWorkingCanvas(source)
  if (typeof source.close === 'function') source.close()
  return processStampCanvas(working)
}

/** The same, for a canvas already in hand. */
export function processStampCanvas(working) {
  const ctx = working.getContext('2d', { willReadFrequently: true })
  const pixels = ctx.getImageData(0, 0, working.width, working.height)

  if (hasRealTransparency(pixels)) {
    const bounds = stampBounds(pixels, { minAlpha: 24, tail: 0 })
    const cropped = bounds ? canvasFromImageData(pixels, bounds) : working
    return { original: cropped, cleaned: null, cleanedByDefault: false, transparent: true }
  }

  const cleanedPixels = removePaper(pixels)
  const bounds = stampBounds(cleanedPixels)
  const cleaned = bounds ? canvasFromImageData(cleanedPixels, bounds) : null
  return {
    original: working,
    cleaned,
    cleanedByDefault: Boolean(cleaned) && looksLikeInkOnLightPaper(pixels),
    transparent: false,
  }
}
