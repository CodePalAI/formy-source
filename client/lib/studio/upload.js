/**
 * Getting an archive of documents from the user's disk into upload batches.
 *
 * An organisation's forms arrive as a folder tree, not as a hand-picked list,
 * so a dropped folder is walked recursively and each file keeps the folder it
 * came from. Every file that cannot be used is kept with its reason rather
 * than dropped, so the status list can name it.
 */

/** Files per request. Mirrors the API's per-request cap. */
export const STUDIO_UPLOAD_BATCH = 20

/**
 * Bytes per request. The edge refuses bodies over 100 MB; twenty scanned forms
 * can pass that, so a batch also closes at 95 MiB of files, which leaves room
 * for the multipart framing.
 */
export const STUDIO_UPLOAD_MAX_BATCH_BYTES = 95 * 1024 * 1024

/** The engine refuses files over 25 MB; refusing them here saves the upload. */
export const STUDIO_MAX_FILE_BYTES = 25 * 1024 * 1024

/** More than a whole public archive (≈600), less than a browser handles badly. */
export const STUDIO_MAX_FILES = 2000

export const STUDIO_ACCEPT = '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const EXTENSIONS = new Set(['pdf', 'doc', 'docx'])

export function fileExtension(name) {
  const match = /\.([^./\\]+)$/.exec(String(name || ''))
  return match ? match[1].toLowerCase() : ''
}

/**
 * Operating-system debris that rides along with a folder: Finder metadata,
 * Windows thumbnails, Word's lock files. Not the user's documents, so they are
 * counted and skipped quietly instead of being listed as failures.
 */
export function isSystemFile(name) {
  const base = String(name || '').split(/[\\/]/).pop()
  return base.startsWith('.') || base.startsWith('~$') || base.toLowerCase() === 'thumbs.db' || base.toLowerCase() === 'desktop.ini'
}

/** `null` when the file can be uploaded, otherwise the reason it cannot. */
export function validateStudioFile(file) {
  if (!file) return 'type'
  if (!EXTENSIONS.has(fileExtension(file.name))) return 'type'
  if (!file.size) return 'empty'
  if (file.size > STUDIO_MAX_FILE_BYTES) return 'size'
  return null
}

/** The folder part of a relative path: `תיק/משנה/t972.pdf` → `תיק/משנה`. */
export function folderOf(relativePath) {
  const parts = String(relativePath || '').replace(/^\/+/, '').split('/')
  parts.pop()
  return parts.join('/')
}

export function chunk(list, size = STUDIO_UPLOAD_BATCH) {
  const batches = []
  for (let index = 0; index < list.length; index += size) {
    batches.push(list.slice(index, index + size))
  }
  return batches
}

/**
 * Upload batches in the order given: a batch closes at 20 files or when the
 * next file would take it past the byte cap, whichever comes first. A single
 * file is never split (each is at most 25 MB, well under the cap).
 */
export function batchEntries(entries, { maxFiles = STUDIO_UPLOAD_BATCH, maxBytes = STUDIO_UPLOAD_MAX_BATCH_BYTES } = {}) {
  const batches = []
  let current = []
  let bytes = 0

  entries.forEach((entry) => {
    const size = Number(entry?.file?.size) || 0
    if (current.length && (current.length >= maxFiles || bytes + size > maxBytes)) {
      batches.push(current)
      current = []
      bytes = 0
    }
    current.push(entry)
    bytes += size
  })

  if (current.length) batches.push(current)
  return batches
}

/** From an `<input type="file">`, including a folder picker (`webkitdirectory`). */
export function entriesFromFileList(fileList) {
  return Array.from(fileList ?? []).map(file => ({
    file,
    path: folderOf(file.webkitRelativePath || ''),
  }))
}

function readAllEntries(reader) {
  // `readEntries` returns at most ~100 entries per call; keep asking until it
  // hands back an empty batch, or large folders are silently truncated.
  return new Promise((resolve) => {
    const all = []
    const next = () => {
      reader.readEntries((batch) => {
        if (!batch.length) {
          resolve(all)
          return
        }
        all.push(...batch)
        next()
      }, () => resolve(all))
    }
    next()
  })
}

function walkEntry(entry, results) {
  if (!entry) return Promise.resolve()

  if (entry.isFile) {
    return new Promise((resolve) => {
      entry.file((file) => {
        results.push({ file, path: folderOf(entry.fullPath || file.name) })
        resolve()
      }, () => resolve())
    })
  }

  if (entry.isDirectory) {
    return readAllEntries(entry.createReader())
      .then(children => children.reduce(
        (chain, child) => chain.then(() => walkEntry(child, results)),
        Promise.resolve(),
      ))
  }

  return Promise.resolve()
}

/**
 * Everything in a drop, folders walked. Falls back to the flat file list on
 * browsers without the entries API.
 */
export function entriesFromDrop(dataTransfer) {
  const items = Array.from(dataTransfer?.items ?? [])
  const entries = items
    .filter(item => item.kind === 'file')
    .map(item => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))

  if (!entries.length || entries.some(entry => !entry)) {
    return Promise.resolve(entriesFromFileList(dataTransfer?.files))
  }

  const results = []
  return entries
    .reduce((chain, entry) => chain.then(() => walkEntry(entry, results)), Promise.resolve())
    .then(() => results)
}

/**
 * Sort a drop into what will be uploaded, what cannot be and why, and the
 * system files that were left out.
 */
export function screenEntries(entries) {
  const accepted = []
  const rejected = []
  let skipped = 0
  let overflow = 0

  entries.forEach((entry) => {
    if (isSystemFile(entry.file?.name)) {
      skipped++
      return
    }
    const reason = validateStudioFile(entry.file)
    if (reason) {
      rejected.push({ name: entry.file?.name ?? '', path: entry.path, reason })
      return
    }
    if (accepted.length >= STUDIO_MAX_FILES) {
      overflow++
      return
    }
    accepted.push(entry)
  })

  return { accepted, rejected, skipped, overflow }
}
