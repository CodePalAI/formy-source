import { afterEach, describe, expect, it } from 'vitest'
import { clearNuxtState, useNuxtApp, useState } from '#imports'
import { usePageImages } from '../../composables/usePageImages.js'
import { pageImageKey } from '../../lib/seo/page-images.js'
import makeRecord from '../../data/seo/page-images/blog/make-vs-zapier-vs-n8n/record.json'

// A figure the build found stale stays out of the page (docs/seo/images/README.md,
// "Stale images"), and out of the payload the server sends with it: the record
// kept in the page's state is the one the page shows.
const PATH = '/blog/make-vs-zapier-vs-n8n'
const FIGURE = 'webhook-flow'
const figureOf = (id: string) => (makeRecord as any).figures.find((figure: any) => figure.id === id)
const hashesOf = (id: string): string[] => figureOf(id).files
  .map((file: any) => String(file.src).match(/\.([0-9a-f]{12})\.[a-z]+$/)![1])

// What the payload carries for the page's images: the state's own entry, as
// serialized for the browser.
function payloadOfPage() {
  const state = useNuxtApp().payload.state as Record<string, unknown>
  const key = Object.keys(state).find(name => name.endsWith(`page-images:${pageImageKey(PATH)}`))
  expect(key, 'the page keeps its images in the state').toBeTruthy()
  return JSON.stringify(state[key!])
}

async function load(stale: string[]) {
  clearNuxtState()
  useNuxtApp().$config.public.pageImagesStale = stale
  return usePageImages(PATH)
}

afterEach(() => {
  clearNuxtState()
  useNuxtApp().$config.public.pageImagesStale = []
})

describe('usePageImages and the payload', () => {
  it('the record has the figure and its files to begin with', async () => {
    expect(figureOf(FIGURE)).toBeTruthy()
    expect(hashesOf(FIGURE).length).toBeGreaterThan(0)
    const images = await load([])
    const payload = payloadOfPage()
    for (const hash of hashesOf(FIGURE)) expect(payload).toContain(hash)
    expect(images.value?.figures?.map((figure: any) => figure.id)).toContain(FIGURE)
  })

  it('keeps a stale figure out of the payload, and the rest of the record in it', async () => {
    const images = await load([`${PATH}#${FIGURE}`])
    const payload = payloadOfPage()
    for (const hash of hashesOf(FIGURE)) expect(payload, hash).not.toContain(hash)
    for (const hash of hashesOf('cover')) expect(payload, hash).toContain(hash)
    expect(payload).toContain((makeRecord as any).card.src)
    // The state is the record the page shows.
    const kept = useState(`page-images:${pageImageKey(PATH)}`).value as any
    expect(kept.figures.map((figure: any) => figure.id)).toEqual(['cover'])
    expect(images.value?.figures?.map((figure: any) => figure.id)).toEqual(['cover'])
  })
})
