import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/*
 * One Vite build per Fireberry component. Fireberry serves each component
 * from the root of its own origin (https://1-<componentId>.apps.fireberry.com/),
 * so every build is self-contained in dist/<component> with base "/".
 * `COMPONENT=side|record|global` picks which.
 */
const COMPONENTS = ['side', 'record', 'global'] as const
type Component = (typeof COMPONENTS)[number]

const component = (process.env.COMPONENT ?? 'side') as Component
if (!COMPONENTS.includes(component)) {
  throw new Error(`COMPONENT must be one of ${COMPONENTS.join(', ')}`)
}

const here = import.meta.dirname

/*
 * Fireberry serves the components with no Content-Security-Policy of its
 * own, so each built page brings one: scripts and fonts from itself only,
 * network calls to Formy's API only, nothing framed, no forms posted away.
 * (frame-ancestors cannot be set from a meta tag; the SDK wrapper checks
 * the parent instead.)
 */
function contentSecurityPolicy(apiBase: string): Plugin {
  const api = (() => {
    try {
      return new URL(apiBase).origin
    } catch {
      return ''
    }
  })()
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    `connect-src ${api || "'none'"}`,
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "frame-src 'none'",
  ].join('; ')
  return {
    name: 'formy-csp',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`),
  }
}

export default defineConfig(({ mode }) => ({
  root: resolve(here, 'src/surfaces', component),
  base: '/',
  envDir: here,
  publicDir: false,
  plugins: [react(), contentSecurityPolicy(loadEnv(mode, here, 'VITE_').VITE_FORMY_API_BASE ?? '')],
  define: {
    __COMPONENT__: JSON.stringify(component),
  },
  build: {
    outDir: resolve(here, 'dist', component),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    reportCompressedSize: false,
  },
  server: {
    host: 'localhost',
    cors: true,
    fs: { allow: [here] },
  },
}))
