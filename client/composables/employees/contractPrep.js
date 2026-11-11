/**
 * Reading a contract file in the browser before it goes up: page images and
 * text from file-prep, and proposed spots from contract-spots. Word files go
 * as they are; the server reads their text.
 */
import { prepareFile } from '~/lib/employees/file-prep'
import { detectContractSpots, isPdf } from '~/lib/employees/contract-spots'

export const CONTRACT_MAX_FILES = 30
export const CONTRACT_MAX_BYTES = 20 * 1024 * 1024
export const CONTRACT_MAX_PAGES = 20

export function prepareContractFile(file) {
  if (!isPdf(file)) return Promise.resolve({ file, pages: [], text: '', spots: [] })
  return Promise.all([
    prepareFile(file, { maxPages: CONTRACT_MAX_PAGES }).catch(() => null),
    detectContractSpots(file, { maxPages: CONTRACT_MAX_PAGES }),
  ]).then(([prep, spots]) => ({
    file,
    pages: prep?.pages ?? [],
    text: (prep?.pages ?? []).map((page) => page.text ?? '').join('\n\n'),
    spots: spots ?? [],
  }))
}

/** The bulk and replace endpoints take the same parts per file, indexed by `i`. */
export function appendContractParts(body, prep, i) {
  body.append(`files[${i}]`, prep.file, prep.file.name)
  if (prep.text) body.append(`texts[${i}]`, prep.text)
  prep.pages.forEach((page, j) => body.append(`pages[${i}][${j}]`, page.blob, `page-${j + 1}.jpg`))
  if (prep.spots?.length) body.append(`spots[${i}]`, JSON.stringify(prep.spots))
  return body
}
