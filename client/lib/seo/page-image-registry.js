// The page image files (data/seo/page-images/<path>.json), each its own
// chunk, loaded only by a page that shows its figures (usePageImages).
import { pageImageKey } from './page-images.js'

const PAGE_IMAGE_FILES = import.meta.glob('../../data/seo/page-images/**/*.json', { import: 'default' })

const PAGE_IMAGE_LOADERS = new Map(Object.entries(PAGE_IMAGE_FILES).map(([file, load]) => [
  file.replace(/^.*\/data\/seo\/page-images\//, '').replace(/\.json$/, ''),
  load,
]))

export function hasPageImages(path) {
  return PAGE_IMAGE_LOADERS.has(pageImageKey(path))
}

export async function loadPageImages(path) {
  const load = PAGE_IMAGE_LOADERS.get(pageImageKey(path))
  return load ? load() : null
}
