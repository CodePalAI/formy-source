import { readableServerMessage } from '~/lib/server-message'

/**
 * Opening the signed URLs the API hands out (`{url, filename}` or
 * `{url, name}`): a download in place, or a document in a new tab.
 *
 * A tab opened after a request returns is a popup the browser blocks, so
 * `openInNewTab` opens the tab inside the click and points it at the URL once
 * the request answers, closing it again on failure.
 */
export function useEmployeesFiles() {
  const { t, locale } = useI18n()
  const alert = useAlert()

  function failure(error, fallback) {
    const unavailable = error?.status === 503
    alert.error(readableServerMessage(error, { locale: locale.value })
      ?? t(unavailable ? 'employees.file.pdf_unavailable' : fallback))
  }

  function download(request, { fallback = 'employees.file.download_error' } = {}) {
    return Promise.resolve()
      .then(() => request())
      .then((response) => {
        if (!response?.url) throw new Error('missing_url')
        const anchor = document.createElement('a')
        anchor.href = response.url
        if (response.filename) anchor.download = response.filename
        anchor.rel = 'noopener'
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
        return response
      })
      .catch((error) => {
        failure(error, fallback)
        return null
      })
  }

  function openInNewTab(request, { fallback = 'employees.file.view_error' } = {}) {
    const tab = typeof window !== 'undefined' ? window.open('', '_blank') : null
    if (tab) tab.opener = null
    return Promise.resolve()
      .then(() => request())
      .then((response) => {
        if (!response?.url) throw new Error('missing_url')
        if (tab && !tab.closed) tab.location.href = response.url
        else window.location.assign(response.url)
        return response
      })
      .catch((error) => {
        if (tab && !tab.closed) tab.close()
        failure(error, fallback)
        return null
      })
  }

  return { download, openInNewTab }
}
