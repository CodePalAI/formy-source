// Any access to a popup the page can no longer script throws a SecurityError: iOS Safari can
// hand back such a window from open(), and a popup the person closed or navigated becomes one
// before the next print or unmount.
const attempt = (step) => {
  try {
    step()
    return true
  } catch {
    return false
  }
}

export function printLocalDocument(html, { onReady, onRequested, onError }, browser = window) {
  let popup = null
  let frame = null
  let disposed = false
  let requested = false
  const clean = () => {
    disposed = true
    frame?.remove()
    const opened = popup
    if (opened) attempt(() => { opened.onload = null })
  }
  const fail = () => {
    if (disposed) return
    clean()
    onError('print_unavailable')
  }
  const print = (target) => {
    if (disposed || requested) return
    let printable = false
    attempt(() => { printable = typeof target?.print === 'function' })
    if (!printable) {
      fail()
      return
    }
    requested = true
    onReady()
    try {
      target.focus()
      target.print()
    } catch {
      fail()
      return
    }
    onRequested()
  }

  try {
    popup = browser.open('', '_blank', 'width=900,height=1200')
  } catch {
    // A restricted popup is not a successful print; try the same local frame
    // path as a popup blocker. Any failure there is shown to the user.
    popup = null
  }
  if (popup) {
    const opened = popup
    const written = attempt(() => {
      opened.onload = () => print(opened)
      opened.document.open()
      opened.document.write(html)
      opened.document.close()
    })
    if (written) return clean
    // A popup this page cannot write into would stay blank; close it and print
    // through the same local frame as a blocked popup.
    attempt(() => { opened.onload = null })
    attempt(() => opened.close())
    popup = null
  }

  frame = browser.document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.className = 'ph-no-capture'
  frame.setAttribute('data-clarity-mask', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  frame.onload = () => {
    const target = frame.contentWindow
    target?.addEventListener('afterprint', () => frame?.remove(), { once: true })
    print(target)
  }
  frame.onerror = fail
  frame.srcdoc = html
  try {
    browser.document.body.appendChild(frame)
  } catch {
    fail()
  }
  // Keep the frame until afterprint or the owning component is disposed.
  // Removing it after two seconds can destroy a still-open mobile print job.
  return clean
}
