/**
 * The camera, which a respondent reaches from a file or barcode field.
 *
 * Every control in it was a `<span>` or a `<div>` carrying `@click`: not
 * focusable, not activated by Enter or Space, and announced as nothing at all.
 * The practical result was that a keyboard-only respondent who opened the
 * camera could not take the photo, could not switch camera, and -- worse --
 * had no way to close it again. The same shape as the `javascript:` anchor
 * that made removing an attached file impossible under a strict CSP.
 *
 * The two failure panels had a second problem that is not about keyboards: the
 * only way to retry after denying permission was to click the panel itself,
 * which nothing labels or hints at. Nobody could find it, mouse or not.
 */
import { describe, expect, it, beforeAll } from 'vitest'

const read = async (path: string) => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  return readFileSync(resolve(__dirname, '../../', path), 'utf8')
}

describe('the camera controls', () => {
  let source: string
  let template: string
  beforeAll(async () => {
    source = await read('components/forms/heavy/components/CameraUpload.vue')
    // Comments are not markup. The note explaining this very fix contains the
    // literal `<span @click>` it warns about, and scanning it as an element
    // reported the bug as still present.
    template = source.slice(0, source.indexOf('</template>')).replace(/<!--[\s\S]*?-->/g, '')
  })

  /** Opening tags in the template that carry a click handler. */
  const clickable = (tpl: string) =>
    [...tpl.matchAll(/<([A-Za-z][\w.-]*)\b((?:[^<>'"]|"[^"]*"|'[^']*')*?)>/gs)]
      .filter(m => /@click|v-on:click/.test(m[2]))
      .map(m => ({ tag: m[1], attrs: m[2] }))

  it('puts every click handler on something a keyboard can reach', () => {
    const offenders = clickable(template).filter(
      ({ tag, attrs }) =>
        !/^(button|a|input|select|textarea|label)$/i.test(tag)
        && !/^u-?button$/i.test(tag)
        && !/tabindex/.test(attrs)
    )
    expect(offenders.map(o => `<${o.tag}>`)).toEqual([])
  })

  it('gives the shutter, the close and the camera switch a name', () => {
    for (const handler of ['processCapturedImage', 'cancelCamera', 'switchCamera']) {
      const tag = [...template.matchAll(/<button\b((?:[^<>'"]|"[^"]*"|'[^']*')*?)>/gs)]
        .find(m => m[1].includes(handler))
      expect(tag, `no <button> wired to ${handler}`).toBeDefined()
      expect(tag![1]).toMatch(/aria-label/)
      expect(tag![1]).toMatch(/type="button"/)
    }
  })

  it('does not let the icon inside a labelled control be read as well', () => {
    // Otherwise the control is announced twice, once by its label and once by
    // the icon's own name.
    const icons = [...template.matchAll(/<Icon\b((?:[^<>'"]|"[^"]*"|'[^']*')*?)>/gs)]
    expect(icons.length).toBeGreaterThan(0)
    for (const icon of icons) expect(icon[1]).toMatch(/aria-hidden="true"/)
  })

  it('offers a retry anyone can find, rather than a click on the panel', () => {
    expect(source).toMatch(/forms\.cameraUpload\.tryAgain/)
    // The hidden affordance is gone: no panel-level handler remains.
    expect(template).not.toMatch(/<div[^>]*@click="openCameraUpload"/s)
  })

  it('sizes the buttons on those panels for a thumb', () => {
    const buttons = [...template.matchAll(/<UButton\b((?:[^<>'"]|"[^"]*"|'[^']*')*?)>/gs)]
    expect(buttons.length).toBeGreaterThanOrEqual(4)
    for (const button of buttons) expect(button[1]).toMatch(/min-h-11/)
  })
})

describe('the strings those controls need', () => {
  it('exists in both Hebrew and English', async () => {
    for (const lang of ['he', 'en']) {
      const dictionary = JSON.parse(await read(`i18n/lang/${lang}.json`))
      const camera = dictionary.forms.cameraUpload
      for (const key of ['takePhoto', 'closeCamera', 'switchCamera', 'tryAgain']) {
        expect(camera[key], `${lang}.forms.cameraUpload.${key}`).toBeTruthy()
      }
    }
  })

  it('is actually translated, not the English copied across', async () => {
    const he = JSON.parse(await read('i18n/lang/he.json')).forms.cameraUpload
    for (const key of ['takePhoto', 'closeCamera', 'switchCamera', 'tryAgain']) {
      expect(he[key], `${key} is not Hebrew`).toMatch(/[\u0590-\u05FF]/)
    }
  })
})
