// Loads code that a server-rendered part of the page needs while it hydrates.
//
// The server already rendered that part. If its code then fails to load in the
// browser, Vue hydrates it as empty (an async component renders nothing, an
// async setup that throws takes its whole subtree with it), and the server
// markup is thrown away. For a person the chunk recovery in
// plugins/0.error-handler.client.js reloads or explains. A crawler is never
// reloaded, so it would index the page with that part missing: a template
// page without its form, a feature page without its body.
//
// So for a crawler or automated browser, a load that fails while the page is
// hydrating never settles. That part of the page stays exactly as the server
// rendered it, and everything around it hydrates as usual. Everyone else gets
// the original rejection.

import { isAutomatedClient } from './automated-client.js'

/**
 * @template T
 * @param {() => Promise<T>} load the dynamic import
 * @param {{ isHydrating?: boolean } | null | undefined} nuxtApp read when the load starts
 * @param {Navigator} [nav]
 * @returns {Promise<T>}
 */
export function importDuringHydration(load, nuxtApp, nav = globalThis.navigator) {
  const hydrating = Boolean(nuxtApp?.isHydrating)
  return Promise.resolve()
    .then(load)
    .catch((error) => {
      if (!hydrating || !isAutomatedClient(nav)) throw error
      console.warn('[formy] Kept the server-rendered markup: code it needs did not load.', error)
      return new Promise(() => {})
    })
}
