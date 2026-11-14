import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * WCAG 2.5.3, label in name. The gallery card's preview button shows
 * templates_page.gallery.preview and is named with preview_named, which adds
 * the template's name. The name has to start with the words the button
 * shows, or a voice command that says them misses it.
 */
const langDir = resolve(__dirname, '../../i18n/lang')
const locales = readdirSync(langDir)
  .filter(file => file.endsWith('.json'))
  .map(file => [file, JSON.parse(readFileSync(resolve(langDir, file), 'utf8'))?.templates_page?.gallery] as const)
  .filter(([, gallery]) => gallery && 'preview_named' in gallery)

describe('the template gallery card\'s preview button', () => {
  it('has its words in Hebrew and English', () => {
    expect(locales.map(([file]) => file)).toEqual(expect.arrayContaining(['en.json', 'he.json']))
  })

  it.each(locales)('%s: the name starts with the visible label, then the template', (_, gallery) => {
    expect(typeof gallery.preview).toBe('string')
    expect(gallery.preview_named.startsWith(`${gallery.preview}: `)).toBe(true)
    expect(gallery.preview_named).toContain('{name}')
  })

  it('shows the label and takes its name from those two keys', () => {
    const source = readFileSync(resolve(__dirname, '../../components/pages/templates/TemplateGalleryCard.vue'), 'utf8')
    expect(source).toContain(':aria-label="t(\'templates_page.gallery.preview_named\', { name })"')
    expect(source).toContain('{{ t(\'templates_page.gallery.preview\') }}')
  })
})
