/*
 * Opening a new tab from Fireberry's frame. Popups are allowed there, but a
 * browser only lets a click open a window synchronously; when the address
 * comes from Formy a moment later, the window is opened blank inside the
 * click and pointed at the address once it arrives (and closed if it never
 * does). The new tab gets no handle back to this frame.
 */
export async function openAfter(getUrl: () => Promise<string>): Promise<boolean> {
  let win: Window | null = null
  try {
    win = window.open('', '_blank')
  } catch {
    win = null
  }

  try {
    const url = await getUrl()
    if (!isSafeUrl(url)) throw new Error('unsafe_url')
    if (win && !win.closed) {
      try {
        win.opener = null
      } catch {
        // Some browsers make opener read-only; the page we open never uses it.
      }
      win.location.href = url
      return true
    }
    return window.open(url, '_blank', 'noopener,noreferrer') !== null
  } catch {
    win?.close()
    return false
  }
}

export function openNow(url: string): boolean {
  if (!isSafeUrl(url)) return false
  return window.open(url, '_blank', 'noopener,noreferrer') !== null
}

/** Only https (and the local dev stack) ever opens from the panel. */
export function isSafeUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || (import.meta.env.DEV && parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))
  } catch {
    return false
  }
}
