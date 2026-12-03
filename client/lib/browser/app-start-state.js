/**
 * Whether this document's Vue app has mounted.
 *
 * An error raised before the mount is an app-start failure: the visitor is
 * still looking at the server HTML (or a blank page) and the app never took
 * over. Sentry events read this to tell those apart from errors in a running
 * app. Module scope is per document, so a reload starts over at false.
 */
let mounted = false

export function markAppMounted () {
  mounted = true
}

export function appHasMounted () {
  return mounted
}
