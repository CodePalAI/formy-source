import { eventHandler, setResponseHeader, setResponseStatus } from 'h3'

// The client build keeps its source maps (sourcemap.client 'hidden') so they
// can be uploaded to Sentry, and Nitro copies them into .output/public with
// the scripts. assets.formy.co.il never receives them (deploy-prod.yml leaves
// _nuxt/*.map out of the sync), but Nitro's static handler would still serve
// them on formy.co.il, handing anyone the app's full source. This layer runs
// ahead of the static handler and answers every .map path (and its .gz/.br
// copy) with a plain 404. Development keeps its maps.
const SOURCE_MAP = /\.map(?:\.(?:gz|br))?$/i

export function isSourceMapPath(path) {
  let pathname = String(path ?? '').split(/[?#]/)[0]
  try {
    pathname = decodeURIComponent(pathname)
  }
  catch {
    // A malformed escape is judged on its raw form.
  }
  return SOURCE_MAP.test(pathname.replace(/\/+$/, ''))
}

export const blockSourceMaps = eventHandler((event) => {
  if (!isSourceMapPath(event.path)) return
  setResponseStatus(event, 404)
  setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  return 'Not Found'
})

export default defineNitroPlugin((nitroApp) => {
  if (import.meta.dev) return
  nitroApp.h3App.stack.unshift({ route: '', handler: blockSourceMaps })
})
