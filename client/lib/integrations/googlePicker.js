let sdkPromise
const LOAD_TIMEOUT = 15000

export function loadGooglePicker() {
  if (window.google?.picker) return Promise.resolve(window.google.picker)
  if (sdkPromise) return sdkPromise

  sdkPromise = new Promise((resolve, reject) => {
    let script
    const timeout = setTimeout(() => fail(), LOAD_TIMEOUT)
    function fail() {
      clearTimeout(timeout)
      script?.remove()
      reject(new Error('Google Picker could not load'))
    }
    function loadPicker() {
      if (!window.gapi?.load) {
        fail()
        return
      }
      window.gapi.load('picker', {
        callback: () => {
          clearTimeout(timeout)
          resolve(window.google.picker)
        },
        onerror: fail,
        timeout: LOAD_TIMEOUT,
        ontimeout: fail,
      })
    }
    if (window.gapi?.load) {
      loadPicker()
      return
    }
    script = document.createElement('script')
    script.src = 'https://apis.google.com/js/api.js'
    script.async = true
    script.onload = loadPicker
    script.onerror = fail
    document.head.appendChild(script)
  }).catch(error => {
    sdkPromise = undefined
    throw error
  })
  return sdkPromise
}

// The Google dialog owns focus while open; the host modal must release its trap.
export function chooseGoogleSpreadsheet(pickerApi, session, { locale, title, signal }) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      resolve(null)
      return
    }
    let picker
    let settled = false
    function finish(id, error) {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', cancel)
      picker?.dispose()
      if (error) reject(error)
      else resolve(id)
    }
    function cancel() { finish(null) }
    const view = new pickerApi.DocsView(pickerApi.ViewId.SPREADSHEETS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false)
      .setMimeTypes('application/vnd.google-apps.spreadsheet')
      .setMode(pickerApi.DocsViewMode.LIST)
    picker = new pickerApi.PickerBuilder()
      .setDeveloperKey(session.api_key)
      .setAppId(session.app_id)
      .setOAuthToken(session.access_token)
      .setOrigin(window.location.origin)
      .setLocale(locale === 'he' ? 'iw' : locale)
      .setTitle(title)
      .addView(view)
      .setCallback(data => {
        if (data.action === pickerApi.Action.CANCEL) finish(null)
        if (data.action === pickerApi.Action.PICKED) {
          const id = data.docs?.[0]?.id
          if (typeof id === 'string' && /^[\w-]+$/.test(id)) finish(id)
          else finish(null, new Error('Google Picker returned no spreadsheet'))
        }
        if (data.action === 'error') finish(null, new Error('Google Picker failed'))
      })
      .build()
    signal.addEventListener('abort', cancel, { once: true })
    picker.setVisible(true)
  })
}
