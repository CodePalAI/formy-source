import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/*
 * The state gallery (port 5184): the side panel's states from one set of
 * fixtures, one per URL (?s=01|03|07|09|10|13), at the side panel's real
 * 450×844. No Fireberry, no Formy API, no Docker: development only, for
 * review captures.
 */
export default defineConfig({
  root: resolve(import.meta.dirname, 'gallery'),
  plugins: [react()],
  define: { __COMPONENT__: JSON.stringify('side') },
  server: { host: 'localhost', port: 5184, strictPort: true, fs: { allow: [resolve(import.meta.dirname, '..')] } },
})
