import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import {
  MAX_IMAGES_PER_URL,
  check,
  decodeEntities,
  forwardedHeaders,
  imagesNotShown,
  pageFamily,
  parseArgs,
  parseImages,
  parseSitemapIndex,
  parseSitemapUrls,
  robotsMeta,
  robotsNoindex,
  serverEnv,
} from '../../scripts/seo/sitemap-images-ssr-check.mjs'
import { MAX_SITEMAP_IMAGES_PER_URL } from '../../lib/seo/image-sitemap.js'

// scripts/seo/sitemap-images-ssr-check.mjs reads what @nuxtjs/sitemap and the
// server render write. Its run needs a production build; its parsers do not.

describe('the image sitemap check\'s parsers', () => {
  it('reads the child sitemaps of an index', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://formy.co.il/__sitemap__/pages.xml</loc><lastmod>2026-11-01</lastmod></sitemap>
  <sitemap>
    <loc><![CDATA[https://formy.co.il/__sitemap__/templates.xml?a=1&b=2]]></loc>
  </sitemap>
</sitemapindex>`
    expect(parseSitemapIndex(xml)).toEqual([
      'https://formy.co.il/__sitemap__/pages.xml',
      'https://formy.co.il/__sitemap__/templates.xml?a=1&b=2',
    ])
  })

  it('reads each URL with its image locations, in order', () => {
    const xml = `<urlset xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url><loc>https://formy.co.il/help/a?x=1&amp;y=2</loc>
    <image:image><image:loc>https://assets.formy.co.il/img/a.jpg</image:loc></image:image>
    <image:image><image:loc><![CDATA[https://formy.co.il/img/b c.webp]]></image:loc></image:image>
  </url>
  <url><loc>https://formy.co.il/pricing</loc></url>
</urlset>`
    expect(parseSitemapUrls(xml)).toEqual([
      { loc: 'https://formy.co.il/help/a?x=1&y=2', images: ['https://assets.formy.co.il/img/a.jpg', 'https://formy.co.il/img/b c.webp'] },
      { loc: 'https://formy.co.il/pricing', images: [] },
    ])
  })

  it('reads every <img> with a source, made absolute against the page', () => {
    const html = [
      '<img src="https://assets.formy.co.il/img/a.jpg" alt="  צילום &quot;מסך&quot; ">',
      '<img alt=\'\' src=\'/img/decoration.svg\'>',
      '<img src=/img/c.webp loading="lazy" data-alt="x">',
      '<img data-src="/img/lazy.jpg" alt="no source">',
      '<IMG SRC="relative.png" ALT="Rel" data-note="a > b">',
    ].join('\n')
    expect(parseImages(html, 'https://formy.co.il/help/article')).toEqual([
      { src: 'https://assets.formy.co.il/img/a.jpg', alt: 'צילום "מסך"' },
      { src: 'https://formy.co.il/img/decoration.svg', alt: '' },
      { src: 'https://formy.co.il/img/c.webp', alt: null },
      { src: 'https://formy.co.il/help/relative.png', alt: 'Rel' },
    ])
  })

  it('counts a listed image as shown only where an <img> with an alt text loads it', () => {
    const page = 'https://formy.co.il/features/ai-form-builder'
    const shown = parseImages([
      '<img src="/img/editor.jpg" alt="עורך הטפסים">',
      '<img src="/img/glow.webp" alt="" aria-hidden="true">',
      '<img src="/img/both.webp" alt="">',
      '<img src="/img/both.webp" alt="אותה תמונה, עם תיאור">',
      '<img src="/img/no-alt.png">',
    ].join('\n'), page)
    const listed = ['editor.jpg', 'glow.webp', 'both.webp', 'no-alt.png', 'missing.jpg'].map(file => `https://formy.co.il/img/${file}`)
    expect(imagesNotShown(new Set(listed), shown)).toEqual([
      'https://formy.co.il/img/glow.webp',
      'https://formy.co.il/img/no-alt.png',
      'https://formy.co.il/img/missing.jpg',
    ])
  })

  it('reads the robots directives of the meta tags and tells noindex apart', () => {
    const html = '<meta name="description" content="noindex in a description"><meta content="noindex, nofollow" name="ROBOTS"><meta name="robots" content="max-image-preview:large">'
    expect(robotsMeta(html)).toBe('noindex, nofollow, max-image-preview:large')
    expect(robotsNoindex(robotsMeta(html))).toBe(true)
    expect(robotsNoindex('index, follow, max-image-preview:large')).toBe(false)
    expect(robotsNoindex('noimageindex')).toBe(false)
    expect(robotsNoindex('googlebot: none')).toBe(true)
    expect(robotsNoindex('')).toBe(false)
  })

  it('asks as the production origin, and groups pages by their first path segment', () => {
    expect(forwardedHeaders('https://formy.co.il')).toEqual({ 'x-forwarded-host': 'formy.co.il', 'x-forwarded-proto': 'https' })
    expect(forwardedHeaders(null)).toEqual({})
    expect(pageFamily('https://formy.co.il/')).toBe('home')
    expect(pageFamily('https://formy.co.il/features/webhooks')).toBe('features')
  })

  it('starts the build for the production origin and its asset CDN with --serve', () => {
    const args = parseArgs(['--base', 'http://localhost:3419/', '--origin', 'https://formy.co.il/', '--serve', '--cdn', 'https://assets.formy.co.il/br/', '--all'])
    expect(args).toMatchObject({ base: 'http://localhost:3419', origin: 'https://formy.co.il', serve: true, cdn: 'https://assets.formy.co.il/br', all: true })
    expect(() => parseArgs(['--cdn', 'https://assets.formy.co.il'])).toThrow(/needs --serve/)
    expect(() => parseArgs(['--unknown'])).toThrow(/Unknown option/)

    const env = serverEnv(args, new URL(args.base), { PATH: '/bin', NUXT_PRIVATE_API_BASE: 'http://api.internal' })
    expect(env).toMatchObject({
      PATH: '/bin',
      NUXT_PUBLIC_API_BASE: 'https://formy.co.il/api',
      NUXT_PRIVATE_API_BASE: 'http://api.internal',
      NUXT_PUBLIC_APP_URL: 'https://formy.co.il',
      NUXT_APP_CDN_URL: 'https://assets.formy.co.il/br',
      PORT: '3419',
      NITRO_PORT: '3419',
      HOST: 'localhost',
      NITRO_HOST: 'localhost',
    })
    const local = parseArgs(['--serve'])
    expect(serverEnv(local, new URL(local.base), {})).not.toHaveProperty('NUXT_APP_CDN_URL')
    expect(serverEnv(local, new URL(local.base), {}).NUXT_PUBLIC_APP_URL).toBe('http://localhost:3419')
  })

  it('decodes entities and holds Google\'s limit', () => {
    expect(decodeEntities('a&amp;b &#x5d0; &#1488; &lt;&unknown;')).toBe('a&b א א <&unknown;')
    expect(MAX_IMAGES_PER_URL).toBe(MAX_SITEMAP_IMAGES_PER_URL)
  })
})

describe('the image sitemap check\'s run', () => {
  it('with --all, fails a page that lists images and cannot be fetched, and not one without images', async () => {
    let origin = ''
    const server: Server = createServer((request, response) => {
      const html = (body: string) => {
        response.setHeader('content-type', 'text/html; charset=utf-8')
        response.end(`<!doctype html><html><head></head><body>${body}</body></html>`)
      }
      if (request.url === '/') return html('')
      if (request.url === '/sitemap.xml') {
        response.setHeader('content-type', 'application/xml')
        return response.end(`<urlset xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url><loc>${origin}/shown</loc><image:image><image:loc>${origin}/img/a.jpg</image:loc></image:image></url>
  <url><loc>${origin}/gone-with-images</loc><image:image><image:loc>${origin}/img/a.jpg</image:loc></image:image></url>
  <url><loc>${origin}/gone</loc></url>
</urlset>`)
      }
      if (request.url === '/shown') return html(`<img src="${origin}/img/a.jpg" alt="טופס בטלפון">`)
      if (request.url === '/img/a.jpg') {
        response.setHeader('content-type', 'image/jpeg')
        return response.end(Buffer.from([0xFF, 0xD8, 0xFF, 0xD9]))
      }
      if (request.url?.startsWith('/gone')) return request.socket.destroy()
      response.statusCode = 404
      response.end()
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const { errors } = await check(parseArgs(['--all', '--base', origin]), new URL(origin))
      expect(errors).toEqual([{ url: `${origin}/gone-with-images`, message: expect.stringMatching(/^page fetch failed: /) }])
    } finally {
      log.mockRestore()
      await new Promise(resolve => server.close(resolve))
    }
  })
})
