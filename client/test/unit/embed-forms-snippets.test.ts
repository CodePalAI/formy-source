import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// /features/embed-forms shows embed code a visitor copies into their own
// site. Every snippet there has to be one the product hands out or reads:
// the earlier page invented an `app.formy.co.il/embed.js` loader and
// `data-formy` attributes that nothing served, so a pasted snippet did
// nothing at all.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const page = read('../../pages/features/embed-forms.vue')
const whiteLabel = read('../../pages/features/white-label.vue')
const embedCode = read('../../components/pages/forms/show/EmbedCode.vue')
const popupModal = read('../../components/pages/forms/show/EmbedFormAsPopupModal.vue')
const popupLoader = read('../../public/widgets/embed.js')

const snippets: string[] = [...page.matchAll(/^\s*code: (.+),$/gm)]
  .map(([, expression]) => new Function(`return ${expression}`)() as string)

describe('embed snippets on /features/embed-forms', () => {
  it('shows the four ways the product embeds a form', () => {
    expect(snippets).toHaveLength(4)
  })

  it('points every URL at the production host and at files that ship', () => {
    for (const snippet of snippets) {
      for (const [url] of snippet.matchAll(/https?:\/\/[^\s"']+/g)) {
        const { host, pathname } = new URL(url)
        expect(host, url).toBe('formy.co.il')
        if (pathname.startsWith('/widgets/')) {
          expect(existsSync(new URL(`../../public${pathname}`, import.meta.url)), url).toBe(true)
        }
      }
    }
  })

  it('matches the iframe and SDK code the Share tab generates', () => {
    expect(embedCode).toContain(`'<iframe style="' + style + '" id="' + this.form.slug + '" src="' + share_url + '"></iframe>'`)
    expect(embedCode).toContain('/widgets/formy-sdk.min.js')
    expect(snippets[0].replace(/\n/g, '')).toBe(
      '<iframe style="border:none;width:100%;" id="your-form-slug" src="https://formy.co.il/forms/your-form-slug"></iframe>'
      + '<script src="https://formy.co.il/widgets/formy-sdk.min.js"></script>',
    )
  })

  it('configures the popup button only through options embed.js reads', () => {
    const popup = snippets.find(snippet => snippet.includes('embed-min.js'))!
    const options = JSON.parse(popup.match(/data-nf='([^']+)'/)![1])
    expect(Object.keys(options).sort()).toEqual(['bgcolor', 'emoji', 'formurl', 'position', 'width'])
    expect(popupLoader).toContain('getAttribute("data-nf")')
    expect(popupModal).toContain('formurl: shareUrl.value')
    for (const key of ['bgcolor', 'emoji', 'position', 'width']) {
      expect(popupModal).toContain(`${key}: advancedOptions.value.${key}`)
    }
  })

  it('drops the loader and attributes nothing serves', () => {
    expect(page).not.toMatch(/app\.formy\.co\.il|data-formy|\/embed\.js|טאב צד/)
    expect(whiteLabel).not.toMatch(/app\.formy\.co\.il/)
  })
})
