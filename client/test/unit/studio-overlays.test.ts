// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { PAGE_OVERLAYS } from '~/lib/studio/overlays'

describe('what is open over the studio page', () => {
  it('a dialog, a menu or an options list is; the cookie banner and the map\'s own grid are not', () => {
    document.body.innerHTML = `
      <section role="dialog" aria-labelledby="cookie-consent-title" id="banner"></section>
      <div role="listbox" class="library-map" id="map"></div>
      <div role="dialog" aria-labelledby="quote-title" id="modal"></div>
      <div role="menu" id="menu"></div>
      <div role="listbox" id="options"></div>
    `
    expect([...document.querySelectorAll(PAGE_OVERLAYS)].map(element => element.id)).toEqual(['modal', 'menu', 'options'])
  })
})
