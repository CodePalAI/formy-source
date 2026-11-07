import { readFileSync } from 'node:fs'
import v8 from 'node:v8'
import vm from 'node:vm'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { QueryClient, VueQueryPlugin, useQuery } from '@tanstack/vue-query'
import { describe, expect, it } from 'vitest'
import { CLIENT_QUERY_GC_TIME, defaultQueryGcTime } from '../../lib/query/gc-time.js'

v8.setFlagsFromString('--expose-gc')
const collectGarbage = vm.runInNewContext('gc') as () => void

// One server render of a page that fetches a query: a QueryClient for the
// request, as plugins/01.vue-query.ts creates it, and a page that awaits the
// query's suspense() as /templates/[slug] does. The query function closes over
// `request`, which stands in for everything a real render's query functions
// reach through the Nuxt app: the event, the response, the payload.
async function renderPage(gcTime: number) {
  const request = { payload: Array.from({ length: 1000 }, (_, index) => ({ index })) }
  const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime } } })
  const app = createSSRApp(defineComponent({
    async setup() {
      const query = useQuery({
        queryKey: ['templates', 'slug', 'demo'],
        queryFn: () => Promise.resolve(request.payload.length),
      })
      await query.suspense()
      return () => h('main', String(query.data.value))
    },
  }))
  app.use(VueQueryPlugin, { queryClient })
  const html = await renderToString(app)
  return { html, request: new WeakRef(request), queryClient: new WeakRef(queryClient) }
}

async function isCollected(ref: WeakRef<object>) {
  // A WeakRef keeps its target alive until the current job ends.
  await new Promise(resolve => setTimeout(resolve, 0))
  collectGarbage()
  return ref.deref() === undefined
}

describe('a server render that fetches a query', () => {
  it('is garbage as soon as it is rendered', async () => {
    const pages = []
    for (let render = 0; render < 5; render += 1) {
      pages.push(await renderPage(defaultQueryGcTime({ server: true })))
    }
    expect(pages.map(page => page.html)).toEqual(Array(5).fill('<main>1000</main>'))
    for (const page of pages) {
      expect(await isCollected(page.request)).toBe(true)
    }
  })

  // The browser's gcTime arms a timer that holds the whole render until it
  // fires: ten minutes of every template page, which ran production out of
  // memory. This shows the check above can see that.
  it('stays in memory for the gcTime with the browser default', async () => {
    const page = await renderPage(defaultQueryGcTime({ server: false }))
    expect(await isCollected(page.request)).toBe(false)
    page.queryClient.deref()?.clear()
    expect(await isCollected(page.request)).toBe(true)
  })
})

describe('the application query client', () => {
  it('keeps unused queries ten minutes in the browser and arms no gc timer on the server', () => {
    expect(defaultQueryGcTime({ server: false })).toBe(CLIENT_QUERY_GC_TIME)
    expect(CLIENT_QUERY_GC_TIME).toBe(10 * 60 * 1000)
    expect(defaultQueryGcTime({ server: true })).toBe(Infinity)
    const plugin = readFileSync(new URL('../../plugins/01.vue-query.ts', import.meta.url), 'utf8')
    expect(plugin).toContain('gcTime: defaultQueryGcTime({ server: import.meta.server })')
  })
})
