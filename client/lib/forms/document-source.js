// Fetch and hash in an uninstrumented worker: signed source URLs may contain
// the private filename, which window-level network analytics must not record.
//
// The worker is inlined so it always starts from a same-origin blob: build
// chunks are served from the asset CDN, and a browser refuses to start a
// worker whose script lives on another origin. It is imported on demand
// because every public form preloads this module and only document forms
// need the worker.
export function loadPrivateDocumentSource(template, { signal } = {}) {
  if (signal?.aborted) return Promise.reject(abortError())
  const sourceUrl = resolveSourceUrl(template)
  if (!sourceUrl || typeof Worker === 'undefined') return Promise.reject(loadFailed())

  return import('./document-source.worker.js?worker&inline')
    .catch(() => Promise.reject(loadFailed()))
    .then(({ default: DocumentSourceWorker }) => runWorker(DocumentSourceWorker, template, sourceUrl, signal))
}

function runWorker(DocumentSourceWorker, template, sourceUrl, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    const worker = new DocumentSourceWorker()
    const timeout = setTimeout(() => {
      cleanup()
      reject(loadFailed())
    }, 90000)
    function cleanup() {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
      worker.terminate()
    }
    function abort() {
      cleanup()
      reject(abortError())
    }
    worker.onmessage = ({ data }) => {
      cleanup()
      if (data.error || !(data.bytes instanceof Uint8Array)) {
        reject(loadFailed(data.error))
        return
      }
      resolve(data.bytes)
    }
    worker.onerror = () => {
      cleanup()
      reject(loadFailed())
    }
    signal?.addEventListener('abort', abort, { once: true })
    // Vue descriptors can be reactive proxies, which cannot cross a worker
    // boundary. Only plain source metadata travels here, never answers.
    worker.postMessage({
      version: template.version,
      source_id: template.source_id,
      source_url: sourceUrl,
      sha256: template.sha256,
      revision_hash: template.revision_hash,
      byte_length: template.byte_length,
      pages: (template.pages || []).map(page => ({ width: page.width, height: page.height })),
      zones: [],
    })
  })
}

// A blob worker's own location cannot anchor a relative URL, so the page
// resolves it before handing it over.
function resolveSourceUrl(template) {
  if (!isDocumentTemplate(template)) return null
  try {
    return new URL(template.source_url, globalThis.location?.href).href
  } catch {
    return null
  }
}

function loadFailed(code) {
  return Object.assign(new Error('Original document could not be loaded'), { code: code || 'load_failed' })
}

function abortError() {
  return new DOMException('Aborted', 'AbortError')
}

import { isDocumentTemplate } from './document-template'
