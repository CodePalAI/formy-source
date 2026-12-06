import { installMediaQueryListEvents } from '~/lib/browser/media-query-events.js'

// Before any component mounts and calls useMediaQuery. Browsers with a real
// MediaQueryList are left untouched; see lib/browser/media-query-events.js.
export default defineNuxtPlugin(() => {
  installMediaQueryListEvents(window)
})
