// Nuxt Icon's server render inlines an icon's CSS only if `loadIcon` resolves
// within its `fetchTimeout` (1.5 s). An icon outside the client bundle comes
// from the `/_nuxt_icon` endpoint, which imports the icon's whole @iconify-json
// collection on first use, and on a busy new task that can take longer. The
// page then goes out with the icon blank, and an SWR route can serve that
// render for up to an hour.
//
// server/plugins/icon-preload.js starts importing these collections when the
// server starts, and plugins/icon-preload.server.js adds each one to Iconify's
// storage, where `loadIcon` finds its icons at once. The list covers every
// collection that server-rendered code outside the client bundle
// (icon.clientBundle in nuxt.config.ts: its scan and its `icons` list) uses,
// and test/unit/icon-preload.test.ts keeps it that way. The six icons the
// site takes from material-symbols, tabler and cib are in that `icons` list
// instead, so the server does not load those collections' 10.6 MB of JSON at
// the start for six icons (docs/seo/decision-log/2026-11-15-icon-preload.md).
export const ICON_PRELOAD_COLLECTIONS = Object.freeze(['lucide', 'heroicons', 'bxl'])

// How long requests wait for the collections after the server starts. After
// that they go on without the ones still loading, which then load on demand as
// they would without the preload, until their import finishes. The load
// balancer's and the container's health checks request `/` and give up after
// 5 s (infra/terraform/alb.tf, service_client.tf), so this wait and a cold
// render of `/` fit inside one check with room to spare.
export const ICON_PRELOAD_WAIT_MS = 2000

// Starts importing the collections and returns:
// - `sets`: the icon sets loaded so far, in the order they finished. It only grows.
// - `ready`: true once every collection has loaded or failed, or false when
//   `waitMs` passed first. It never rejects and never takes longer than `waitMs`.
// A collection that fails to load is logged and left out, and its icons load
// on demand.
export function startIconPreload(collections, {
  names = ICON_PRELOAD_COLLECTIONS,
  waitMs = ICON_PRELOAD_WAIT_MS,
  logger = console,
  now = () => Date.now(),
} = {}) {
  const started = now()
  const sets = []
  const pending = new Set(names)
  const settled = Promise.all(names.map(name => Promise.resolve()
    .then(() => {
      const load = collections?.[name]
      if (typeof load !== 'function') throw new Error(`"${name}" is not in the icon server bundle`)
      return load()
    })
    .then((set) => {
      if (!set?.prefix) throw new Error(`"${name}" loaded without a prefix`)
      sets.push(set)
    })
    .catch((error) => {
      logger.error(`[icon-preload] ${name} did not load; its icons load on demand`, error)
    })
    .finally(() => {
      pending.delete(name)
    })))
    .then(() => {
      logger.info(`[icon-preload] ${sets.map(set => set.prefix).join(', ') || 'nothing'} ready in ${now() - started} ms`)
    })

  let timer
  const waited = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), waitMs)
    timer.unref?.()
  })
  const ready = Promise.race([settled.then(() => true), waited]).then((done) => {
    if (done) {
      clearTimeout(timer)
    } else {
      logger.warn(`[icon-preload] ${[...pending].join(', ')} still loading after ${waitMs} ms; requests go on without them until they load`)
    }
    return done
  })
  return { sets, ready }
}
