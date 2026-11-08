import { readFile } from 'node:fs/promises'

// Vite spells "give me this file as a string" as a `?raw` query suffix. Nitro
// bundles the server with Rollup, and its own raw plugin uses a `raw:` *prefix*
// and an extension allowlist (.md/.txt/.css/.htm/.html/.sql) instead — so it
// never claims `./x.js?raw`, and Rollup's default loader then tries to open a
// file whose name literally ends in `?raw` and dies with ENOENT.
//
// That split is invisible to the whole test suite, because Vitest is Vite: a
// `?raw` import passes every test and every lint, then fails only in the Nitro
// leg of `nuxt build` — i.e. inside the Docker image build, after merge. It is
// how `lib/forms/pdf/buildPdfHtml.js` (imported by `server/routes/__pdf/`) took
// production deploys down while `main` was green.
//
// Teaching Nitro the Vite convention is the fix that leaves one convention
// rather than two: `?raw` now means the same thing in every bundler this app
// builds with, so shared `lib/` code cannot resolve differently depending on
// which side of the SSR boundary imports it.
const RAW_QUERY = /\?raw$/
const RESOLVED_PREFIX = '\0formy-raw:'

export function nitroRawQueryPlugin() {
  return {
    name: 'formy:raw-query',

    // `order: 'pre'` rather than relying on array position: Nitro merges user
    // plugins into a config it also pushes its own onto, and Rollup resolves
    // with the first plugin that claims the id. Declaring precedence keeps this
    // correct regardless of where the merge lands us.
    resolveId: {
      order: 'pre',
      async handler(id, importer, options) {
        if (!RAW_QUERY.test(id)) {
          return null
        }

        const resolved = await this.resolve(id.replace(RAW_QUERY, ''), importer, {
          ...options,
          skipSelf: true,
        })

        // Unresolvable or externalised: fall through and let Rollup report it
        // against the original specifier rather than inventing a virtual id.
        if (!resolved || resolved.external) {
          return null
        }

        return `${RESOLVED_PREFIX}${resolved.id}`
      },
    },

    load: {
      order: 'pre',
      async handler(id) {
        if (!id.startsWith(RESOLVED_PREFIX)) {
          return null
        }

        const file = id.slice(RESOLVED_PREFIX.length)
        const source = await readFile(file, 'utf8')

        // Without this, editing the inlined module during `nuxt dev` leaves the
        // stale string baked into the server bundle.
        this.addWatchFile(file)

        // Base64, not a plain string literal, and this is not paranoia.
        //
        // Nitro runs `@rollup/plugin-replace` over every module with
        // `{'typeof window': '"undefined"'}` and `\b` delimiters. That is a
        // *textual* substitution: it does not parse the module, so it rewrites
        // matches inside string literals too. `measuredPagination.js` contains
        // `typeof window !== 'undefined'`, so emitting it as
        // `export default "…typeof window…"` had the replacement inject bare
        // double quotes into the middle of the literal and cut it in half:
        //
        //   const measuredPaginationSource = "…view || ("undefined" !== 'un…
        //
        // `nuxt build` reported success. The chunk it wrote was not parseable
        // JavaScript, so the PDF route died on import at runtime — the failure
        // mode is a 500 on the deployed server, not a red build.
        //
        // The base64 alphabet is `[A-Za-z0-9+/=]`: no spaces, no dots. Every
        // value Nitro replaces is either multi-word (`typeof window`,
        // `globalThis.process.`) or dotted (`import.meta.`), and `\b` anchors
        // mean a single-word token could only match a payload equal to it in
        // full. So nothing in this encoding can be rewritten, whatever Nitro
        // adds to that table later.
        const payload = Buffer.from(source, 'utf8').toString('base64')

        return [
          `const encoded = "${payload}"`,
          'const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))',
          'export default new TextDecoder().decode(bytes)',
        ].join('\n')
      },
    },
  }
}

export const __testing = { RAW_QUERY, RESOLVED_PREFIX }
