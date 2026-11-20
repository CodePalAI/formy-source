/**
 * A stamp kept on this device, only when the signer asked for it.
 *
 * Kept in this browser's storage and nowhere else: it saves the next form a
 * photo or a few fields, and the signer can forget it in one tap. Nothing is
 * kept until they tick the box, because a shared office computer should not
 * offer the next person someone else's company stamp.
 */

export const REMEMBERED_STAMP_KEY = 'formy:signature-stamp:v1'

/** Stored no larger than this on its longest side, to stay well inside storage limits. */
export const REMEMBERED_SIDE = 900

function storage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

/** The remembered stamp, or null. */
export function readRememberedStamp() {
  const store = storage()
  if (!store) return null
  try {
    const raw = store.getItem(REMEMBERED_STAMP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed?.v !== 1 || typeof parsed.image !== 'string' || !parsed.image.startsWith('data:image/png;base64,')) {
      return null
    }
    return { image: parsed.image, savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : null }
  } catch {
    return null
  }
}

/** A copy of `canvas` no larger than {@link REMEMBERED_SIDE}, as a PNG data URL. */
export function rememberedCopy(canvas) {
  const longest = Math.max(canvas.width, canvas.height)
  if (longest <= REMEMBERED_SIDE) return canvas.toDataURL('image/png')
  const scale = REMEMBERED_SIDE / longest
  const copy = document.createElement('canvas')
  copy.width = Math.max(1, Math.round(canvas.width * scale))
  copy.height = Math.max(1, Math.round(canvas.height * scale))
  const ctx = copy.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(canvas, 0, 0, copy.width, copy.height)
  return copy.toDataURL('image/png')
}

/** Keep `image` (a PNG data URL). False when the browser refused. */
export function rememberStamp(image) {
  const store = storage()
  if (!store || typeof image !== 'string') return false
  try {
    store.setItem(REMEMBERED_STAMP_KEY, JSON.stringify({ v: 1, image, savedAt: new Date().toISOString() }))
    return true
  } catch {
    return false
  }
}

export function forgetStamp() {
  const store = storage()
  if (!store) return
  try {
    store.removeItem(REMEMBERED_STAMP_KEY)
  } catch {
    // Nothing kept, nothing to forget.
  }
}
