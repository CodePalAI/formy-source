import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'

// A template's Hebrew overlay replaces the image its source record names by
// declaring an `image_url` of its own: a photo bundled under
// public/img/templates/, in place of a download endpoint. An owned template has
// no overlay and takes its image from covers/<slug>.json, so the rows are read
// from the files: every overlay that still declares a bundled image, and any
// overlay that declares none. A template's revamp takes it out of both.
const BUNDLED = '/img/templates/'
const overlays = Object.entries(ownTemplateContentHe)
  .filter(([slug]) => !isOwnedTemplateSlug(slug))
  .sort(([a], [b]) => a.localeCompare(b))
const bundled = overlays
  .filter(([, he]) => typeof he.image_url === 'string' && he.image_url.startsWith(BUNDLED))
  .map(([slug, he]) => [slug, he.image_url as string])
const undeclared = overlays.find(([, he]) => !Object.hasOwn(he, 'image_url'))?.[0]

const DOWNLOAD_ENDPOINT = 'https://unsplash.com/photos/I_pOqP6kCOI/download?w=640'

describe('template image sources', () => {
  it.runIf(bundled.length > 0)('uses the bundled image an overlay declares instead of a download endpoint', () => {
    for (const [slug, image] of bundled) {
      const original = { slug, image_url: DOWNLOAD_ENDPOINT }
      const localized = localizeTemplateForLocale(original, 'he')
      expect(localized.image_url, slug).toBe(image)
      expect(existsSync(resolve(__dirname, `../../public${image}`)), `${slug}: public${image}`).toBe(true)
      expect(original.image_url, slug).toBe(DOWNLOAD_ENDPOINT)
      expect(localizeTemplateForLocale(localized, 'he').image_url, slug).toBe(image)
    }
  })

  it.runIf(undeclared)('preserves an unrelated valid source image without a replacement declaration', () => {
    const original = {
      slug: undeclared,
      image_url: 'https://images.unsplash.com/photo-1484508005949-1293190f1c8b?w=600',
    }
    expect(localizeTemplateForLocale(original, 'he').image_url).toBe(original.image_url)
  })
})
