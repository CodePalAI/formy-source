// Each page's image record (data/seo/page-images/<key>/record.json) is its own
// chunk, loaded only by a page that shows its figures (usePageImages). Every
// record has the same file name, so every chunk is named record-<hash>, however
// long the page's slug (PAGE_IMAGE_RECORD_FILE in lib/seo/page-images.js).
import { pageImageKey, pageImageKeyFromRecordFile } from './page-images.js'

const PAGE_IMAGE_FILES = import.meta.glob('../../data/seo/page-images/**/record.json', { import: 'default' })

const PAGE_IMAGE_LOADERS = new Map(Object.entries(PAGE_IMAGE_FILES).map(([file, load]) => [
  pageImageKeyFromRecordFile(file.replace(/^.*\/data\/seo\/page-images\//, '')),
  load,
]))

export function hasPageImages(path) {
  return PAGE_IMAGE_LOADERS.has(pageImageKey(path))
}

export async function loadPageImages(path) {
  const load = PAGE_IMAGE_LOADERS.get(pageImageKey(path))
  return load ? load() : null
}
