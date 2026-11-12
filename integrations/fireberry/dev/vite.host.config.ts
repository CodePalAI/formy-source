import { resolve } from 'node:path'
import { defineConfig } from 'vite'

/*
 * A local stand-in for app.fireberry.com (port 5180): it frames the
 * component dev servers and answers the SDK's postMessage protocol from
 * fixtures, so every state can be reviewed and tested without Fireberry.
 * Development only; never built or shipped.
 */
export default defineConfig({
  root: resolve(import.meta.dirname, 'host'),
  server: { host: 'localhost', port: 5180, strictPort: true },
})
