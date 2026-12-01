// @vitest-environment nuxt
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isToastRegionHidden, nameToastRegion, REKA_DEFAULT_TOAST_REGION_LABEL } from '~/lib/nameToastRegion.js'
import { translateHe, translateEn } from '../support/i18n'

/**
 * Reka names its toast landmark "Notifications (F8)" and Nuxt UI gives no route
 * to that prop, so it is the one English string left on an otherwise Hebrew
 * page — on the path a screen-reader user takes to find out what just spoke.
 */
describe('naming the toast region', () => {
  const renderRegion = (label = 'Notifications (F8)') => {
    document.body.innerHTML = `<div role="region" aria-label="${label}" tabindex="-1"></div>`
    return document.querySelector('[role="region"]')!
  }

  afterEach(() => { document.body.innerHTML = '' })

  it('renames the region a Hebrew reader would otherwise hear in English', () => {
    const region = renderRegion()

    expect(nameToastRegion('התראות (F8)')).toBe(true)
    expect(region.getAttribute('aria-label')).toBe('התראות (F8)')
  })

  describe('identifying inaccessible toast confirmations', () => {
    afterEach(() => { document.body.innerHTML = '' })

    it.each([
      '<div data-formy-toast-region aria-hidden="true"></div>',
      '<div aria-hidden="true"><div data-formy-toast-region></div></div>',
      '<div inert><div data-formy-toast-region></div></div>',
      '<div role="region" aria-label="Notifications (F8)" aria-hidden="true"></div>',
    ])('detects a masked toast region: %s', (markup) => {
      document.body.innerHTML = markup

      expect(isToastRegionHidden()).toBe(true)
    })

    it('does not treat an unrelated nonmodal dialog as a modal focus boundary', () => {
      document.body.innerHTML = `
        <div role="dialog" data-state="open">Cookie consent</div>
        <div data-formy-toast-region aria-hidden="false"></div>
      `

      expect(isToastRegionHidden()).toBe(false)
    })

    it('does not confuse a hidden unrelated landmark with the toast region', () => {
      document.body.innerHTML = '<div role="region" aria-label="Other messages" aria-hidden="true"></div>'

      expect(isToastRegionHidden()).toBe(false)
    })
  })

  it('finds it again once renamed, so a locale change still reaches it', () => {
    const region = renderRegion()
    nameToastRegion('התראות (F8)')

    expect(nameToastRegion('Notifications (F8)')).toBe(true)
    expect(region.getAttribute('aria-label')).toBe('Notifications (F8)')
  })

  it('leaves the page alone when the region is not there', () => {
    document.body.innerHTML = '<div role="region" aria-label="Something else"></div>'

    expect(nameToastRegion('התראות (F8)')).toBe(false)
  })

  it('does nothing rather than clearing the name it cannot translate', () => {
    const region = renderRegion()

    expect(nameToastRegion('')).toBe(false)
    expect(region.getAttribute('aria-label')).toBe('Notifications (F8)')
  })

  it('is still what the installed Reka calls it', () => {
    // The rename hangs off Reka's default. An upgrade that changes the wording
    // would silently leave the landmark in English, so it fails here instead.
    const source = readFileSync(
      resolve(process.cwd(), 'node_modules/reka-ui/dist/Toast/ToastViewport.js'),
      'utf8',
    )

    expect(source).toContain(REKA_DEFAULT_TOAST_REGION_LABEL)
  })

  it('says the same thing in both languages', () => {
    expect(translateHe('app.toast_region_label')).toBe('התראות (F8)')
    expect(translateEn('app.toast_region_label')).toBe('Notifications (F8)')
  })

  it('is actually called by the app shell', () => {
    const source = readFileSync(resolve(process.cwd(), 'components/app/AppProvider.vue'), 'utf8')

    expect(source).toContain("nameToastRegion(t('app.toast_region_label'))")
    expect(source).toMatch(/watch\(locale/)
  })
})
