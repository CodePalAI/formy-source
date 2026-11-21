// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { Suspense, defineComponent, h, ref } from 'vue'
import { registerEndpoint } from '@nuxt/test-utils/runtime'
import { clearNuxtState, useNuxtApp, useState } from '#imports'
import { stableHash } from '~/lib/seo/page-images.js'
import { useTemplateThumbs } from '~/composables/useTemplateThumbs.js'

// The thumbnails a list of template cards asks /_templates/thumbs for
// (composables/useTemplateThumbs.js). Every slug here is a fixture; one of
// them has a cover in the fixture index below.

vi.mock('~/lib/templates/template-cover-index.js', () => ({
  templateCoverVersion: (slug: string) => (slug === 'synthetic-covered' ? 'c0ffee12' : null),
}))

enableAutoUnmount(afterEach)

const THUMB = [780, 1688, '390.a1a1a1a1a1a1.avif', '390.b2b2b2b2b2b2.webp', '780.c3c3c3c3c3c3.avif', '780.d4d4d4d4d4d4.webp']
const CDN = 'https://assets.formy.test/br'

const requests = { count: 0 }
let respond: () => unknown = () => ({ thumbs: {}, complete: true })
registerEndpoint('/_templates/thumbs', () => {
  requests.count += 1
  return respond()
})

const config = useRuntimeConfig()
const cdnURL = config.app.cdnURL
beforeEach(() => {
  clearNuxtState()
  requests.count = 0
  config.app.cdnURL = CDN
})
afterEach(() => { config.app.cdnURL = cdnURL })

// A list of cards as the catalog's: one line per slug, with the src of the
// image its card would show.
async function mountList(slugs: string[], key = 'spec') {
  const listed = ref(slugs)
  const List = defineComponent({
    async setup() {
      const { thumbFor } = await useTemplateThumbs(key, () => listed.value)
      return () => h('ul', listed.value.map(slug => h('li', { 'data-slug': slug }, thumbFor(slug)?.src ?? '')))
    },
  })
  let resolved = () => {}
  const ready = new Promise<void>((resolve) => { resolved = resolve })
  const wrapper = mount(defineComponent({
    render: () => h(Suspense, { onResolve: () => resolved() }, { default: () => h(List) }),
  }))
  await ready
  await flushPromises()
  const shown = () => Object.fromEntries(wrapper.findAll('li').map(item => [item.attributes('data-slug'), item.text()]))
  return { wrapper, listed, shown }
}

describe('the thumbnails of a list of template cards', () => {
  it('shows each listed template\'s form through the asset CDN, and keeps only theirs', async () => {
    respond = () => ({
      complete: true,
      thumbs: { 'synthetic-plain': THUMB, 'synthetic-covered': THUMB, 'synthetic-unlisted': THUMB },
    })
    const { shown } = await mountList(['synthetic-plain', 'synthetic-covered', 'synthetic-missing'])

    expect(shown()).toEqual({
      'synthetic-plain': `${CDN}/img/figures/templates/synthetic-plain-phone-780.d4d4d4d4d4d4.webp`,
      // A cover comes first, so its template needs no thumbnail.
      'synthetic-covered': '',
      'synthetic-missing': '',
    })
    // The page carries the thumbnails of the templates it lists, no more,
    // and hydrates without asking again.
    const state = useNuxtApp().payload.state['$stemplate-thumbs:spec']
    expect(state).toMatchObject({ complete: true, thumbs: { 'synthetic-plain': THUMB } })
    expect(Object.keys(state.thumbs)).toEqual(['synthetic-plain'])
    expect(requests.count).toBe(1)
  })

  it('asks nothing for a list whose templates all have covers', async () => {
    const { shown } = await mountList(['synthetic-covered'])
    expect(shown()).toEqual({ 'synthetic-covered': '' })
    expect(requests.count).toBe(0)
  })

  it('shows the placeholders, and renders the list, when the thumbnails cannot be read', async () => {
    respond = () => {
      throw new Error('down')
    }
    const { shown } = await mountList(['synthetic-plain'])
    expect(shown()).toEqual({ 'synthetic-plain': '' })
  })

  it('asks again once the page is interactive when the server had only part of the answer', async () => {
    respond = () => ({ complete: false, thumbs: {} })
    const { shown } = await mountList(['synthetic-plain'])
    expect(requests.count).toBe(2)
    expect(shown()).toEqual({ 'synthetic-plain': '' })

    respond = () => ({ complete: true, thumbs: { 'synthetic-plain': THUMB } })
    const again = await mountList(['synthetic-plain'], 'spec-2')
    expect(again.shown()['synthetic-plain']).toContain('synthetic-plain-phone-780')
  })

  // A cold server answers before it has read the API: the catalog rendered
  // then showed only Formy's own templates' thumbnails (8 of 131), and the
  // SWR cache kept that page for an hour (lib/seo/incomplete-render.js).
  it('marks a server render that got only part of the answer, so it is never cached', async () => {
    const nuxtApp = useNuxtApp()
    const setHeader = vi.fn()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    nuxtApp.ssrContext = { url: '/templates', event: { node: { res: { setHeader } } } } as never
    try {
      respond = () => ({ complete: true, thumbs: { 'synthetic-plain': THUMB } })
      await mountList(['synthetic-plain'], 'spec-complete')
      expect(setHeader).not.toHaveBeenCalled()

      // The answer lacks a template this list does not show.
      respond = () => ({ complete: false, missing: ['synthetic-other'], thumbs: { 'synthetic-plain': THUMB } })
      await mountList(['synthetic-plain'], 'spec-missing-other')
      expect(setHeader).not.toHaveBeenCalled()

      // One of its templates' own request failed after the API was read.
      respond = () => ({ complete: false, missing: ['synthetic-plain'], thumbs: { 'synthetic-other': THUMB } })
      await mountList(['synthetic-plain', 'synthetic-other'], 'spec-missing-one')
      expect(setHeader).toHaveBeenCalledTimes(1)
      expect(setHeader).toHaveBeenLastCalledWith('etag', 'undefined')
      expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('/templates: template-thumbs:spec-missing-one incomplete'))

      // Before the API was read, or from a server that does not say.
      for (const answer of [{ complete: false, missing: ['synthetic-plain'], thumbs: {} }, { complete: false, thumbs: {} }]) {
        setHeader.mockClear()
        respond = () => answer
        await mountList(['synthetic-plain'], `spec-partial-${'missing' in answer ? 'cold' : 'old'}`)
        expect(setHeader).toHaveBeenCalledTimes(1)
        expect(setHeader).toHaveBeenCalledWith('etag', 'undefined')
      }
    } finally {
      nuxtApp.ssrContext = undefined
      warn.mockRestore()
    }
  })

  it('asks again once the page is interactive when its answer is older than the server lets it be cached', async () => {
    const seed = (checkedAt?: number) => {
      clearNuxtState()
      useState('template-thumbs:spec', () => ({ query: stableHash(['synthetic-plain']), thumbs: { 'synthetic-plain': THUMB }, complete: true, checkedAt }))
    }
    respond = () => ({ complete: true, thumbs: {} })

    seed(Date.now() - 60_000)
    const recent = await mountList(['synthetic-plain'])
    expect(recent.shown()['synthetic-plain']).toContain('synthetic-plain-phone-780')
    expect(requests.count).toBe(0)
    recent.wrapper.unmount()

    // A page served from a cache, or a payload from before answers were dated.
    for (const checkedAt of [Date.now() - 301_000, undefined]) {
      requests.count = 0
      seed(checkedAt)
      const old = await mountList(['synthetic-plain'])
      await vi.waitFor(() => expect(old.shown()['synthetic-plain']).toBe(''))
      expect(requests.count).toBe(1)
      old.wrapper.unmount()
    }
  })

  it('asks again for a list that changes', async () => {
    respond = () => ({ complete: true, thumbs: { 'synthetic-plain': THUMB, 'synthetic-other': THUMB } })
    const { listed, shown } = await mountList(['synthetic-plain'])
    expect(requests.count).toBe(1)

    listed.value = ['synthetic-plain', 'synthetic-other']
    await flushPromises()
    await vi.waitFor(() => expect(shown()['synthetic-other']).toContain('synthetic-other-phone-780'))
    expect(requests.count).toBe(2)
    expect(shown()['synthetic-plain']).toContain('synthetic-plain-phone-780')
  })
})
