/*
 * Copying inside Fireberry's frame. The Clipboard API is blocked there by
 * the host's permissions policy; `document.execCommand('copy')` still works
 * (verified in the real panel). When even that fails, the caller shows the
 * link selected so the person can copy it themselves.
 */
export function copyText(text: string): boolean {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.insetBlockStart = '0'
  area.style.insetInlineStart = '0'
  area.style.opacity = '0'
  area.style.pointerEvents = 'none'
  document.body.appendChild(area)
  const previous = document.activeElement as HTMLElement | null
  area.select()
  area.setSelectionRange(0, text.length)
  let copied = false
  try {
    copied = document.execCommand('copy')
  } catch {
    copied = false
  }
  document.body.removeChild(area)
  previous?.focus?.({ preventScroll: true })
  return copied
}
