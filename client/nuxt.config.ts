// https://nuxt.com/docs/api/configuration/nuxt-config
import {fileURLToPath} from 'node:url'
import './lib/ensure-server-local-storage'
import runtimeConfig from "./runtimeConfig"
import sitemap from "./sitemap"
import {nitroRawQueryPlugin} from "./scripts/nitro-raw-query-plugin.mjs"
import {templateCatalogVitePlugin} from "./scripts/templates/template-catalog-vite-plugin.mjs"
import {publicFormChunkGuard} from "./scripts/public-form-chunk-guard.mjs"
import {publicFormManualChunks} from "./scripts/public-form-chunks.mjs"
import {selfHostedFontFamilies} from "./scripts/self-hosted-font-families.mjs"
import {queryAutoImports} from "./query-auto-imports.js"
import {MCP_HANDOFF_SCRIPT} from "./lib/mcp/handoff.js"

// JavaScript files a respondent's browser fetches before a public form can be
// used: the app entry, the form page's static import closure, its layout and
// the inputs it renders by name, every kind of input, so the bound holds for
// any form (scripts/public-form-chunk-guard.mjs). Each is one more file a
// lossy network can drop (FORMY-PHP-35). 38 on the measured build, where a
// form of text fields needs 32; counted the same way, 49 before the layout and
// inputs were bundled, and the page alone needed 83 before any bundling. The
// count moves by one or two between build environments, so the cap leaves
// room for that and fails on anything more. Lower it when the count falls;
// raise it only with a reason in the commit.
const PUBLIC_FORM_MAX_FILES = 40

// Absolute path to the app's own `lib/`, used to keep Nitro from externalising
// first-party source. A bare `/lib/` regex would also match `node_modules/*/lib/`
// and drag third-party packages into the server bundle; an absolute prefix
// matches only our code.
const FIRST_PARTY_LIB_DIR = fileURLToPath(new URL('./lib/', import.meta.url))

// Absolute path to the app's own `data/`: plain JavaScript and JSON content
// modules with no Vue in them. The server reaches them through `lib/` (the
// /changelog RSS feed, server/routes/changelog/feed.xml.get.js, imports
// lib/changelog.js, which reads data/changelog/, data/seo/capability-directory.js,
// data/help/catalog.js and data/authors.js), and a new month or catalog module
// joins that graph without anyone editing a list, so the whole directory is
// inlined, like `lib/`.
const FIRST_PARTY_DATA_DIR = fileURLToPath(new URL('./data/', import.meta.url))

// First-party JavaScript outside `lib/` that the server bundle imports. It needs
// inlining for the same reason as `lib/`, but the directories it lives in are
// otherwise Vue the server never loads, so it is listed one file at a time.
// test/unit/nitro-first-party-lib-inlining.test.ts walks every import reachable
// from `server/` and fails when it finds first-party JavaScript that is outside
// `lib/` and `server/` and missing from this list.
const FIRST_PARTY_SERVER_MODULES = [
    // Formats mention values in PDF text blocks (lib/forms/pdf/PdfDocumentModel.js).
    fileURLToPath(new URL('./components/forms/components/FormSubmissionFormatter.js', import.meta.url)),
]

// The fonts the PDF is drawn in (public/fonts/pdf, fetched by
// scripts/fetch-pdf-fonts.mjs). The server's PDF render route embeds them into
// each document, so Chromium never fetches a font.
const PDF_FONT_DIR = fileURLToPath(new URL('./public/fonts/pdf/', import.meta.url))

// Formy: Hebrew-only product mode. The locale list is intentionally restricted
// to Hebrew so no runtime code path (Accept-Language detection, per-form
// language switching, user preferences, etc.) can swap the active locale away
// from Hebrew. If multi-locale support is ever reintroduced, expand this list
// and revisit `useAppDirection` + the locale lock plugins.
const FORMY_DEFAULT_LOCALE = 'he'

function resolveSiteUrl() {
    const appUrl = process.env.NUXT_PUBLIC_APP_URL?.trim()

    if (!appUrl || appUrl.startsWith('/')) {
        return undefined
    }

    try {
        const parsed = new URL(appUrl)
        if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
            throw new Error('Expected an HTTP(S) origin')
        }
        return parsed.origin
    } catch {
        throw new Error(`NUXT_PUBLIC_APP_URL must be absolute when provided, received \"${appUrl}\"`)
    }
}

function normalizeDevHostname(value) {
    const raw = String(value || '').trim()

    if (!raw) {
        return ''
    }

    try {
        return new URL(raw).hostname.toLowerCase()
    } catch {
        return raw
            .replace(/^https?:\/\//i, '')
            .split('/')[0]
            .split(':')[0]
            .toLowerCase()
    }
}

function splitDevHosts(value) {
    return String(value || '')
        .split(',')
        .map((host) => normalizeDevHostname(host))
        .filter(Boolean)
}

function resolveViteAllowedHosts() {
    return Array.from(new Set([
        'dev.formy.co.il',
        '.formy.co.il',
        normalizeDevHostname(process.env.NUXT_PUBLIC_APP_URL),
        ...splitDevHosts(process.env.FORMY_DEV_ALLOWED_HOSTS),
        ...splitDevHosts(process.env.NUXT_VITE_ALLOWED_HOSTS),
    ].filter(Boolean)))
}

function disableSsrResourcePrefetch(manifest: Record<string, { prefetch?: boolean }>) {
    for (const chunk of Object.values(manifest)) {
        chunk.prefetch = false
    }
}

const siteUrl = resolveSiteUrl()
const viteAllowedHosts = resolveViteAllowedHosts()

// RFC 5861 defines `stale-while-revalidate` as taking a delta-seconds
// argument. Nitro only emits one when `staleMaxAge` is set; otherwise it
// appends the bare directive (see the `opts.staleMaxAge` branch in
// nitropack/dist/runtime/internal/cache.mjs), so every SWR route shipped
// `Cache-Control: s-maxage=3600, stale-while-revalidate`. A valueless
// directive leaves the stale window unbounded, which lets shared caches — and
// the fetchers in front of crawler rendering pipelines — replay an expired
// marketing document for hours.
//
// That is the upstream half of the "Failed to fetch dynamically imported
// module" errors reported for Googlebot on /, /templates and /blog/*. Every
// deploy rewrites ~83% of the hashed filenames under /_nuxt (Rollup cascades a
// changed chunk's hash through everything that imports it) and the running
// image only ever contains the current build, so a stale document points at
// chunks that now 404 and hydration dies. Bounding the grace window keeps the
// latency win of SWR while giving the HTML an explicit, finite expiry.
//
// This only reaches the response header: cache.mjs reads `staleMaxAge` solely
// on the `opts.swr === false` branch, so server-side cache behaviour and the
// stored entries are unchanged.
const SWR_STALE_GRACE_SECONDS = 600

type SwrCacheRule = {cache?: false | {swr?: boolean, staleMaxAge?: number}}

// Applied to Nitro's *resolved* route rules rather than the `routeRules`
// literal below, because `experimental.inlineRouteRules` lets pages declare
// their own `defineRouteRules({swr})` (pages/about.vue, pages/sitemap.vue and
// several pages/features/*). Those never pass through this file, so bounding
// the literal alone left 20 of 150 SWR rules — including their generated
// `_payload.json` companions — still emitting the valueless directive.
export function boundSwrStaleWindow(routeRules: Record<string, SwrCacheRule> | undefined): number {
    let bounded = 0
    for (const rule of Object.values(routeRules || {})) {
        const cache = rule?.cache
        // `cache: false` opts a route out of response caching entirely, and a
        // rule without `swr` never emits the directive; neither wants a window.
        if (!cache || typeof cache !== 'object' || cache.swr !== true) continue
        if (typeof cache.staleMaxAge === 'number') continue
        cache.staleMaxAge = SWR_STALE_GRACE_SECONDS
        bounded += 1
    }
    return bounded
}

// A release build is named after its commit, not given Nuxt's random UUID per
// compile. With the asset CDN on, `_nuxt/builds/latest.json` is one shared copy
// in the bucket rather than a file inside each task. Redeploying a commit that
// is already live (a workflow_dispatch to apply a flag, or "Re-run all jobs")
// rebuilds the image under the same tag. The task definition does not change,
// so ECS keeps the running digest, while publish-build-manifest would announce
// the new compile's id. Every open tab would read that as a release and reload
// on its next navigation, hourly, until the next real deploy. Same precedence
// as runtimeConfig's appVersion; local and unversioned builds keep the default.
export function releaseBuildId(env: Record<string, string | undefined> = process.env): string | undefined {
    const version = env.APP_VERSION || env.NUXT_APP_VERSION
    return version && /^[0-9a-f]{40}$/.test(version) ? version : undefined
}

type FormyNuxtPage = {
    name?: string
    meta?: Record<string, unknown>
    children?: FormyNuxtPage[]
}

function preserveFormEditorSession(pages: FormyNuxtPage[]) {
    for (const page of pages) {
        if (page.name === 'forms-create' || page.name === 'forms-slug-edit') {
            page.meta = {
                ...page.meta,
                key: 'form-editor-session',
                layout: 'empty',
                middleware: page.name === 'forms-slug-edit'
                    ? ['auth', 'readonly-block']
                    : ['auth'],
            }
        }

        if (page.children?.length) {
            preserveFormEditorSession(page.children)
        }
    }
}

export default defineNuxtConfig({
    loglevel: process.env.NUXT_LOG_LEVEL || 'info',
    // Keep Nuxt devtools opt-in: the always-on path can touch localStorage
    // during SSR in this Node environment and crash uncached page renders.
    devtools: {enabled: process.env.NUXT_DEVTOOLS === 'true'},
    css: ['~/css/app.css'],

    // CSS delivery strategy.
    //
    // Globally we keep component CSS as cacheable static <link> stylesheets
    // (rather than inlining ~300 KB into every SSR HTML response, which was the
    // original motivation for disabling inlineStyles).
    //
    // The exception is the marketing landing components (`components/landing/*`),
    // which power the homepage above the fold. Their layout lives entirely in
    // `<style scoped>` blocks that — with code-splitting — are only injected
    // client-side when the route chunk hydrates. On a throttled connection that
    // is ~5 s after first paint, during which the hero renders with bare
    // Tailwind utilities at ~3x its final height and then collapses, producing a
    // catastrophic ~0.9 CLS on the most SEO-critical page. Inlining just these
    // components' critical CSS into the SSR <head> makes their scoped styles
    // apply on first paint, eliminating the shift, while every other route keeps
    // the cacheable-link strategy.
    features: {
        inlineStyles: (id) => typeof id === 'string' && id.includes('/components/landing/'),
    },

    // Disable certain plugins during testing
    // Formy: load @sentry/nuxt/module for every production build and skip it
    // during local `nuxt dev`. The decisive signal is NODE_ENV — Nuxt sets it to
    // 'production' for `nuxt build` and our prod image hard-sets
    // `ENV NODE_ENV=production` in docker/Dockerfile.client, while `nuxt dev`
    // runs as 'development'. The earlier gate keyed off SENTRY_DSN_PUBLIC /
    // NUXT_PUBLIC_ENV, but the prod Docker build (and deploy-prod.yml build args)
    // export neither, so the module silently never bundled — the live site
    // shipped with no Sentry SDK at all and env='local'. NODE_ENV is reliably
    // present in any real build and absent in dev, which also avoids Sentry's
    // import-in-the-middle ESM loader hook that otherwise breaks Nuxt's internal
    // virtual imports (e.g. `#internal/nuxt/paths`) during dev SSR and 500s pages
    // like /forms/create.
    //
    // Bundling the module is necessary but NOT sufficient: the DSN is a separate
    // failure mode. runtimeConfig.js resolves its production fallback at build
    // time behind a NUXT_PUBLIC_ENV gate this build does not satisfy, so the
    // image ships an empty DSN and the SDK initialises disabled. Deployed
    // environments supply it at runtime via NUXT_PUBLIC_SENTRY_DSN_PUBLIC
    // (infra/terraform/service_client.tf); lib/sentry/dsn.js logs loudly if it is
    // ever missing again, and scripts/check-sentry-wiring.sh guards the wiring.
    modules: process.env.VITEST ? [] : [
        '@pinia/nuxt',
        '@vueuse/nuxt',
        '@nuxtjs/sitemap',
        '@nuxt/ui',
        '@nuxtjs/i18n',
        '@nuxt/icon',
        ...((process.env.NODE_ENV === 'production' || process.env.SENTRY_DSN_PUBLIC || process.env.NUXT_PUBLIC_ENV === 'production') ? ['@sentry/nuxt/module'] : []),
        '@zadigetvoltaire/nuxt-gtm',
        // Hides in-content images that show an older version of their page
        // (docs/seo/images/README.md, "Stale images").
        './scripts/seo/page-images/stale-module.mjs',
    ],

    // Skip plugin initialization during tests
    plugins: process.env.VITEST ? [
        // Only include plugins safe for testing
    ] : [
        // Full plugin list for production/dev
    ],

    build: {
        transpile: ["vue-signature-pad", "@zxing/library"],
    },

    imports: {
        imports: queryAutoImports,
    },

    i18n: {
        locales: [
            {code: 'he', name: 'Hebrew', iso: 'he-IL', file: 'he.json', dir: 'rtl'},
            {code: 'en', name: 'English', iso: 'en-US', file: 'en.json', dir: 'ltr'},
        ],
        defaultLocale: FORMY_DEFAULT_LOCALE,
        lazy: true,
        langDir: 'lang/',
        strategy: 'no_prefix',
        detectBrowserLanguage: false,
        // The dashboard remains Hebrew-first. Public forms explicitly switch
        // to their resolved per-form locale and restore Hebrew on route leave.
        fallbackLocale: 'he',
        bundle: {
            optimizeTranslationDirective: false,
        },
        // Formy: surface missing-key and fallback-key warnings so translation
        // gaps show up as console noise during development. Vue-i18n silences
        // these in production via `missingWarn: false`.
        vueI18n: './i18n.config.ts',
    },

    experimental: {
        inlineRouteRules: true,
        // Keep `app:chunkError` but drop Nuxt's own `nuxt:chunk-reload` plugin:
        // plugins/0.error-handler.client.js is the one place that decides
        // whether a page whose code failed to load reloads, and it never
        // reloads a crawler (Googlebot recorded those reloads as redirects).
        emitRouteChunkError: 'manual',
        defaults: {
            nuxtLink: {
                // Warm route chunks for in-viewport links so a click renders
                // from cache instead of paying a cold chunk fetch at tap time.
                // Paired with the build:manifest hook (which strips the wholesale
                // SSR prefetch hints), this keeps the homepage HTML lean while
                // still prefetching only the links a user scrolls into view.
                // Crawlers and automated browsers prefetch on interaction only
                // (see plugins/0.error-handler.client.js): Googlebot renders in
                // one very tall viewport, where every link counts as visible.
                prefetchOn: {visibility: true, interaction: true},
            },
        },
    },

    hooks: {
        // Creating the first draft changes only the form's persistence state
        // and URL. Keep one page/component identity across that route replace
        // so the editor does not lose focus or repaint from scratch.
        'pages:extend': preserveFormEditorSession,
        // Nuxt/vue-bundle-renderer marks every dynamic chunk as prefetchable,
        // which printed 100+ <link rel="prefetch"> hints into the homepage and
        // nudged browsers to fetch editor/dashboard code a guest does not need.
        'build:manifest': disableSsrResourcePrefetch,
        // Bundles what the public form needs into a few files (FORMY-PHP-35;
        // scripts/public-form-chunks.mjs). Browser build only: the server reads
        // its chunks from disk. `onlyExplicitManualChunks` keeps each assigned
        // module from pulling its unassigned imports along, so code outside the
        // form's closure is split exactly as before.
        'vite:extendConfig'(config, {isClient}) {
            if (!isClient) return
            const rollupOptions = (config.build ??= {}).rollupOptions ??= {}
            const output = rollupOptions.output ??= {}
            if (Array.isArray(output)) throw new Error('public-form chunks: expected one client output')
            output.manualChunks = publicFormManualChunks()
            output.onlyExplicitManualChunks = true
        },
        // Runs after `inlineRouteRules` has merged the pages' own
        // `defineRouteRules` into Nitro's config (nuxt applies those during
        // `nitro:init`), so this is the latest point where every SWR rule —
        // whatever declared it — is visible in one place.
        'nitro:build:before'(nitro) {
            boundSwrStaleWindow(nitro.options.routeRules as Record<string, SwrCacheRule>)
        },
    },

    sentry: {
        // Instrument the Nitro (SSR) server so server-side render errors and
        // route-handler exceptions reach Sentry, not just browser errors. The
        // prod image starts the server with a fixed `node ./server/index.mjs`
        // CMD (docker/Dockerfile.client) that we cannot decorate with an
        // `--import` flag, so we use the module's build-time injection: it adds a
        // top-level import of the compiled sentry.server.config to the Nitro
        // entry. This is the documented, container-safe alternative to `--import`
        // and captures unhandled SSR errors + tracing without changing the CMD.
        autoInjectServerSentry: 'top-level-import',
        // No Sentry plugin in the build. Its Vite and Rollup plugins inject
        // debug ids while chunks render and upload maps from inside the
        // build, at the Vue phase's memory peak. scripts/sentry-sourcemaps.mjs
        // does both with sentry-cli instead, outside the build's heap: the
        // client ids in a sentry-cli subprocess from the Vue phase's hook, before
        // Nitro copies and measures the files (infra/README.md), the server ids
        // and the upload after the build. Uploads never fail the build.
        sourceMapsUploadOptions: {
            enabled: false,
            telemetry: false,
        },
    },

    sourcemap: {client: 'hidden', server: true},

    // @nuxt/fonts (bundled via @nuxt/ui) scans the @font-face rules in
    // css/fonts.css and, by default, auto-injects a `<link rel="preload"
    // as="font">` for every face that has a url() src and no unicode-range.
    // That matched our full 110 KB Rubik variable face and pushed a wasteful
    // preload onto the critical path of every page. The Hebrew-first content
    // above the fold is fully covered by the 44 KB subset face, which we
    // preload explicitly in app.vue; the full face is only needed for rare
    // out-of-subset glyphs, so it must be fetched on demand, never preloaded.
    // Disabling the module's default preload keeps our single intentional
    // subset preload as the only font hint.
    //
    // `families`: the module also resolves the first family of any
    // `font-family` in a stylesheet that does not declare that family itself,
    // and injects its own faces for it there: whole files, no unicode-range.
    // A scoped `font-family: Rubik` in HowToVideoPlayer.vue got those faces
    // into a chunk that NuxtLink prefetch loads after hydration on most pages.
    // Declared last, they outranked the faces in fonts.css, so every line of
    // text fell back, re-wrapped, and re-wrapped again when the 110 KB full
    // face arrived (CLS 0.26 on template pages). fonts.css is the one place a
    // self-hosted family is declared, so the module resolves none of them.
    //
    // `provider: 'local'` turns off the remote providers. Google, Google Icons,
    // bunny, Fontshare and Fontsource each download their catalogue when a
    // build starts, whether or not a family needs it, and the last family they
    // resolved, JetBrains Mono, is self-hosted now too. So a build fetches no
    // font and no font list from anywhere.
    fonts: {
        defaults: {
            preload: false,
        },
        families: selfHostedFontFamilies().map((name) => ({name, provider: 'none'})),
        provider: 'local',
    },

    ui: {
        theme: {
            colors: [
                'primary',
                'secondary',
                'success',
                'error',
                'warning',
                'info',
                'neutral',
                'form'
            ]
        }
    },

    components: [
        {
            path: '~/components/forms/core',
            pathPrefix: false,
            global: true,
        },
        {
            path: '~/components/forms/heavy',
            pathPrefix: false,
            global: false,
        },
        {
            path: '~/components/global',
            pathPrefix: false,
        },
        {
            path: '~/components/pages',
            pathPrefix: false,
        },
        '~/components',
    ],

    colorMode: {
        preference: 'light',
        fallback: 'light',
        classPrefix: '',
    },

    buildId: releaseBuildId(),

    app: {
        // Editorial Minimal page transition — softens route changes with a
        // small fade + 8px lift. Honors prefers-reduced-motion via the global
        // CSS guard in tokens.css.
        pageTransition: {name: 'fade-up', mode: 'out-in'},
        layoutTransition: {name: 'fade-up', mode: 'out-in'},
        head: {
            script: [{
                key: 'mcp-private-handoff',
                innerHTML: MCP_HANDOFF_SCRIPT,
                tagPriority: 'critical',
            }],
            // Preload of the primary Hebrew UI face lives in app.vue, not
            // here. It has to be built from `useRuntimeConfig().app.cdnURL` so
            // that it keeps matching the `@font-face` URL once assets move to
            // the CDN, and this static block cannot read runtime config. A
            // duplicate here also emitted a second identical <link rel=preload>
            // into every page, because it carried no `key` to deduplicate
            // against the app.vue one.
            // Measurement scripts are injected client-side only after the user
            // grants the matching cookie category. A GTM noscript iframe would
            // bypass that choice, so no global noscript fallback is emitted.
        },
    },

    icon: {
        // Move the Nuxt Icon runtime endpoint off `/api` so it does not
        // collide with the Laravel backend mounted at `/api/*` in production
        // (formy.co.il). The default `/api/_nuxt_icon` is intercepted by the
        // PHP app and returned as 404, breaking SSR icon hydration for any
        // glyph not pre-bundled client-side.
        localApiEndpoint: '/_nuxt_icon',
        // `serverBundle` defaults to 'local', which inlines all ten installed
        // @iconify-json collections into the SSR bundle as generated JS —
        // ~20 MB of `chunks/_/icons*.mjs`, every byte of which rollup then has
        // to parse, tree-shake and emit a sourcemap for. That single default
        // was ~25% of the whole `npm run build` wall clock (measured: 246s ->
        // 183s locally). Externalizing keeps the exact same icons available to
        // the local API endpoint — nitro traces the JSON into
        // .output/server/node_modules — but routes them around the bundler.
        //
        // Requires the two nitro settings below to emit a Node-22+-legal
        // `import ... with { type: 'json' }`; without them the server throws
        // ERR_IMPORT_ATTRIBUTE_MISSING on the first icon request.
        serverBundle: {
            externalizeIconsJson: true,
        },
        customCollections: [
            {
                prefix: 'opnform',
                dir: './public/icons'
            },
        ],
        clientBundle: {
            includeCustomCollections: true,
            scan: {
                globInclude: ['**/*.vue', '**/*.json'],
                // The client bundle is inlined into the SHARED Nuxt entry chunk,
                // so every icon matched here is downloaded and parsed by every
                // visitor to every route before the page can render — including
                // `/` and `/login`, which use a handful of icons between them.
                // Scanning the whole repo put 534 icons (243 KB raw / 65 KB
                // gzip) on that critical path.
                //
                // The trees excluded below are all SSR-rendered and SWR-cached
                // (see `routeRules`), which means Nuxt Icon already resolves
                // their glyphs from the *server* bundle and inlines the SVG
                // directly into the delivered HTML. Bundling them client-side
                // buys those pages nothing and taxes every other page. The
                // three worst offenders alone — pages/features (143 unique
                // icons), pages/tools (93) and pages/templates (50) — are
                // marketing surfaces a logged-in user may never open.
                //
                // Anything excluded here still renders: on a client-side
                // navigation the icon resolves through the `/_nuxt_icon`
                // runtime endpoint configured above, which batches a
                // collection's misses into a single cached request.
                //
                // On the server those collections must already be in memory,
                // or a busy render gives up on the endpoint after 1.5 s and
                // ships the icon blank: server/plugins/icon-preload.js loads
                // them at boot (the list is in server/utils/iconPreload.js),
                // and test/unit/icon-preload.test.ts fails when server-rendered
                // code outside this scan and the `icons` list below uses a
                // collection the preload list misses.
                //
                // Keep app-shell, dashboard and form-builder components IN the
                // bundle: `/home` and `/forms/*/edit` are `ssr: false`, so they
                // have no server-rendered HTML to inline icons into and would
                // visibly pop icons in without them.
                globExclude: [
                    'node_modules/**',
                    'dist/**',
                    '.output/**',
                    '.nuxt/**',
                    'test/**',
                    'pages/features/**',
                    'pages/tools/**',
                    'pages/templates/**',
                    'pages/solutions/**',
                    'pages/compare/**',
                    'pages/integrations/**',
                    'pages/blog/**',
                    'pages/videos/**',
                    'components/landing/**',
                ],
            },
            // Server-rendered icons the scan cannot see (it reads .vue and
            // .json files only) from collections too big to load on the
            // server for so few icons: material-symbols, tabler and cib
            // hold 10.6 MB of JSON between them, and the site uses these six.
            // Icons listed here join the client bundle, which the server
            // render reads as well
            // (docs/seo/decision-log/2026-11-15-icon-preload.md).
            icons: [
                'material-symbols:add-to-drive', // data/integrations/directory.js
                'cib:zapier', // data/integrations/directory.js
                'tabler:brand-google', // composables/query/useOAuth.js
                'tabler:brand-facebook',
                'tabler:brand-apple',
                'tabler:brand-stripe',
            ],
        },
    },

    devServer: {
        host: process.env.NUXT_HOST || 'localhost',
        port: Number(process.env.NUXT_PORT) || 3000,
    },

    vite: {
        // The template card index and gallery search text, built from
        // data/templates/content/ (lib/templates/template-card-index.js).
        plugins: [
            templateCatalogVitePlugin(),
            // Fails the production client build when a public form needs more
            // JavaScript files than this before it can be used (FORMY-PHP-35).
            publicFormChunkGuard({maxFiles: PUBLIC_FORM_MAX_FILES}),
        ],
        build: {
            // Vite's report measures every client chunk's gzip size, leaving
            // hundreds of zlib handles that release the finished client build
            // only after their weak callbacks have run. With more chunks they
            // outlasted scripts/build-stage.mjs's release check in most cold
            // builds. Nothing reads the gzip column.
            reportCompressedSize: false,
        },
        server: {
            allowedHosts: viteAllowedHosts,
            // Three things break live reload when the checkout is bind-mounted
            // into a container, and all three have to be answered before a
            // saved file reaches the browser. Each is gated on an environment
            // variable the Docker dev service sets, so a host `npm run dev` —
            // where none of this applies — is left exactly as it was.
            //
            // A macOS or Windows bind mount does not deliver inotify events to
            // the container, so Vite's native watcher never learns the file
            // changed and keeps serving the old render until someone restarts
            // the container. Polling is the only thing that sees those writes,
            // and it costs CPU, so it is opt-in.
            ...(process.env.NUXT_DEV_POLL === 'true'
                ? {watch: {usePolling: true, interval: 300}}
                : {}),
            // Vite serves HMR from its own port, and the container publishes
            // that port under a different number so several stacks can run at
            // once. The browser is told to connect to the port Vite listens on,
            // which on the host is nothing at all, so the socket fails and even
            // a rebuild that did happen is never applied. `clientPort` is the
            // published number, which is the only one a browser can reach.
            ...(process.env.NUXT_DEV_HMR_CLIENT_PORT
                ? {hmr: {clientPort: Number(process.env.NUXT_DEV_HMR_CLIENT_PORT)}}
                : {}),
        },
        // With the port answered the socket still closed, because Vite guards
        // it: a request carrying an `Origin` header — which is every request a
        // browser makes — must also carry a token matching the dev server's.
        // Nuxt serves the client from one Vite environment and runs the HMR
        // socket from another, so the token the page was built with is not the
        // one the socket validates against, and the handshake is refused with
        // a 400 that reads like a networking fault.
        //
        // `skipWebSocketTokenCheck` is Vite's own escape hatch for a dev server
        // reached through a port mapping. The token exists to stop a website
        // you visit from opening a socket into your dev server; this turns it
        // off only inside the Docker dev container, only when the port mapping
        // that needs it is configured, and never in any build.
        ...(process.env.NUXT_DEV_HMR_CLIENT_PORT
            ? {legacy: {skipWebSocketTokenCheck: true}}
            : {}),
    },

    site: {
        ...(siteUrl ? { url: siteUrl } : {}),
        name: process.env.NUXT_PUBLIC_APP_NAME || 'Formy',
        defaultLocale: FORMY_DEFAULT_LOCALE,
        trailingSlash: false,
        indexable: (process.env.NUXT_PUBLIC_ENV || 'local') === 'production',
    },

    routeRules: {
        '/': {swr: 3600},
        '/templates': {swr: 3600},
        // Detail pages include private templates and owner actions. Shared SWR
        // strips authentication; only the public catalog hubs may inherit it.
        '/templates/**': {swr: false, cache: false},
        '/templates/types/**': {swr: 3600},
        '/templates/industries/**': {swr: 3600},
        '/templates/israeli-government-forms': {swr: 3600},
        '/templates/survey-templates': {swr: 3600},
        '/integrations': {swr: 3600},
        '/integrations/**': {swr: 3600},
        '/solutions': {swr: 3600},
        '/solutions/**': {swr: 3600},
        // Out of the index, still linked from /solutions (NOINDEXED_MARKETING_PAGES).
        '/solutions/forms-for-clinics': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/compare': {swr: 3600},
        '/compare/**': {swr: 3600},
        // Switching pages still out of the index (NOINDEXED_MARKETING_PAGES).
        '/compare/microsoft-forms': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/compare/surveymonkey': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/compare/wix': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/compare/fillout': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/compare/isign': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/blog': {swr: 3600},
        '/blog/**': {swr: 3600},
        // Tax and National Insurance guides, out of the index until a qualified
        // professional reviews them (NOINDEXED_MARKETING_PAGES).
        '/blog/form-100-explained': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/blog/form-101-explained': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/blog/form-106-explained': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/blog/form-116-explained': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/blog/form-119-explained': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/blog/form-161-explained': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/blog/form-1500-explained': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/blog/form-1514-explained': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        // The blog's RSS feed sets its own Cache-Control and ETag
        // (server/routes/blog/feed.xml.get.js), so the page cache stays off it.
        '/blog/feed.xml': {swr: false, cache: false},
        '/videos': {swr: 3600},
        '/videos/**': {swr: 3600},
        '/help': {swr: 3600},
        '/help/**': {swr: 3600},
        '/guides': {swr: 3600},
        '/guides/**': {swr: 3600},
        '/developers': {swr: 3600},
        '/developers/**': {swr: 3600},
        // The changelog and its monthly digests (plan item #33). The RSS feed
        // under the same prefix sets its own Cache-Control, ETag and
        // Last-Modified from the changelog data (server/routes/changelog/
        // feed.xml.get.js), so the page cache stays off it.
        '/changelog': {swr: 3600},
        '/changelog/**': {swr: 3600},
        '/changelog/feed.xml': {swr: false, cache: false},
        '/annual-reports': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/annual-reports/**': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/annual-report/**': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer'}},
        // Employee onboarding: the HR console renders on the client (its gate is a
        // per-workspace query), and a hire's personal link `/k/{token}` is a
        // bearer credential that must not reach a cache, a crawler or a Referer.
        '/employees': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/employees/**': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/k/**': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer'}},
        // Marketing surfaces — SWR-cached at the edge so crawlers see fast TTFB
        // (a Core Web Vitals signal) and human visitors hit warm cache.
        '/features': {swr: 3600},
        '/features/ai-form-builder': {swr: 3600},
        '/features/paper-form-to-digital': {swr: 3600},
        '/features/document-studio': {swr: 3600},
        '/features/digital-signature': {swr: 3600},
        '/features/send-for-signature': {swr: 3600},
        '/features/hebrew-rtl-forms': {swr: 3600},
        '/features/pdf-export': {swr: 3600},
        '/features/multi-step-forms': {swr: 3600},
        '/features/conditional-logic': {swr: 3600},
        // Out of the index until the feature is public (NOINDEXED_MARKETING_PAGES).
        '/features/payment-forms': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/features/file-upload': {swr: 3600},
        '/features/embed-forms': {swr: 3600},
        '/features/accessibility': {swr: 3600},
        '/features/webhooks': {swr: 3600},
        '/features/team-collaboration': {swr: 3600},
        '/features/white-label': {swr: 3600},
        '/features/email-notifications': {swr: 3600},
        '/features/zapier-make-integration': {swr: 3600},
        '/features/google-sheets-integration': {swr: 3600},
        '/features/qr-code-forms': {swr: 3600},
        '/features/quiz-builder': {swr: 3600},
        '/features/save-and-resume': {swr: 3600},
        // Out of the index until the feature ships (NOINDEXED_MARKETING_PAGES).
        '/features/custom-domain': {swr: 3600, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/features/anti-spam-captcha': {swr: 3600},
        '/features/privacy-compliance': {swr: 3600},
        '/features/appointment-booking': {swr: 3600},
        '/pricing': {swr: 3600},
        // Free interactive tools — SWR-cached marketing surfaces (the /tools/* family).
        '/tools': {swr: 3600},
        '/tools/signature-maker': {swr: 3600},
        '/tools/signature-verification': {swr: 3600},
        '/tools/tax-credit-points-calculator': {swr: 3600},
        '/tools/work-hours-calculator': {swr: 3600},
        '/tools/price-quote-generator': {swr: 3600},
        // Every legacy marketing route is permanently consolidated by
        // server/middleware/canonical-marketing-redirect.js. Keeping the redirect
        // out of routeRules is intentional: Nitro preserves the incoming query
        // there, which would turn ?ref= URLs into a two-hop redirect chain.
        // Public marketing aliases use the 301 alone, without a noindex header.
        // LEGACY_MARKETING_REDIRECTS in lib/seo/indexability-contract.js keeps
        // their sources sitemap-excluded and their destinations indexable.
        // Board rows 8 + 44: the thin half of the `/templates/types/*` taxonomy.
        // Each URL below renders one template or none (6 render none and print
        // "לא נמצאו תבניות."), and has never earned a single impression over
        // the property's whole GSC history — verified per URL, two independent
        // ways, on 2026-07-30. A category page wrapping a single item cannot
        // out-rank that item, so these are noindexed and dropped from the
        // sitemap; `follow` keeps the internal link to the wrapped template
        // alive. The 11 type URLs with any impressions and the 34 that
        // aggregate 2+ templates are deliberately untouched. Mirrored in
        // lib/seo/indexability-contract.js (PRUNED_TEMPLATE_TYPE_SLUGS ->
        // NOINDEX_ROUTE_RULE_PATTERNS + SITEMAP_EXCLUDE_PATTERNS).
        '/templates/types/absence_reporting_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/abstract_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 0 templates, 0 impressions (crawled - not indexed)
        '/templates/types/account_statement_request_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/authorization_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/award_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/beneficiary_assistance_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/benefits_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/business_partnership_proposal_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/calculation_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 0 templates, 0 impressions (crawled - not indexed)
        '/templates/types/cancellation_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/career_development_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (submitted and indexed)
        '/templates/types/checklist_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/collaboration_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/customer_feedback_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (submitted and indexed)
        '/templates/types/customer_information_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (submitted and indexed)
        '/templates/types/dispute_resolution_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/employee_feedback_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/escalation_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/expense_reimbursement_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/field_trip_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/financial_education_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/fundraising_campaign_sign_up_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/fundraising_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/interview_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 0 templates, 0 impressions (unknown to Google)
        '/templates/types/IT_helpdesk_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/leave_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/loan_application_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (submitted and indexed)
        '/templates/types/maintenance_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (submitted and indexed)
        '/templates/types/medical_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/medical_release_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/network_access_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/non-disclosure_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/permission_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/polls': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/product_review_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/proposal_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/purchase_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/purchase_order_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (submitted and indexed)
        '/templates/types/quiz_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/recommendation_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 0 templates, 0 impressions (unknown to Google)
        '/templates/types/report_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/reservation_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 0 templates, 0 impressions (crawled - not indexed)
        '/templates/types/sales_lead_capture_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/software_license_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/technical_support_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/telecommuting_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (excluded by noindex tag)
        '/templates/types/testimonial_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (crawled - not indexed)
        '/templates/types/vendor_registration_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/voting_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        '/templates/types/wedding_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 0 templates, 0 impressions (crawled - not indexed)
        '/templates/types/workshop_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions (unknown to Google)
        // 2026-10-11 second pass: zero-impression type hubs rendering two
        // templates or fewer. See PRUNED_TEMPLATE_TYPE_SLUGS.
        '/templates/types/alumni_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 0 impressions
        '/templates/types/product_inquiry_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions
        '/templates/types/sponsorship_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 0 impressions
        '/templates/types/warranty_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 0 impressions
        // 2026-11-02 third pass: type hubs with no impression in the whole retained
        // GSC history (all countries, to 2026-10-31) and under 300 words of their
        // own in the server HTML. See PRUNED_TEMPLATE_TYPE_SLUGS.
        '/templates/types/application_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 34 templates, 0 impressions
        '/templates/types/appointment_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 8 templates, 0 impressions
        '/templates/types/audit_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 5 templates, 0 impressions
        '/templates/types/booking_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 9 templates, 0 impressions
        '/templates/types/consent_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 13 templates, 0 impressions
        '/templates/types/contact_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 31 templates, 0 impressions
        '/templates/types/content_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 4 templates, 0 impressions
        '/templates/types/employment_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 18 templates, 0 impressions
        '/templates/types/enrollment_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 12 templates, 0 impressions
        '/templates/types/feedback_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 25 templates, 0 impressions
        '/templates/types/file_upload_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 5 templates, 0 impressions
        '/templates/types/incident_report_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 4 templates, 0 impressions
        '/templates/types/inspection_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 11 templates, 0 impressions
        '/templates/types/membership_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 6 templates, 0 impressions
        '/templates/types/newsletter_subscription_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 4 templates, 0 impressions
        '/templates/types/order_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 8 templates, 0 impressions
        '/templates/types/petition_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 3 templates, 0 impressions
        '/templates/types/questionnaire_templates': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 15 templates, 0 impressions
        '/templates/types/quote_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 3 templates, 0 impressions
        '/templates/types/registration_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 63 templates, 0 impressions
        '/templates/types/subscription_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 0 impressions
        '/templates/types/survey_templates': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 29 templates, 0 impressions
        '/templates/types/tracking_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 16 templates, 0 impressions
        '/templates/types/training_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 4 templates, 0 impressions
        '/templates/types/volunteer_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 4 templates, 0 impressions
        // 2026-11-05 fourth pass, the helpful content audit (item 9 of the owner's
        // list): browse lists with no click in 90 days. See PRUNED_TEMPLATE_TYPE_SLUGS.
        '/templates/types/donation_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // a browse list, 0 impressions in 90 days
        '/templates/types/evaluation_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // a browse list, 0 impressions in 90 days
        '/templates/types/event_registration_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 34 impressions in 90 days for queries /solutions/event-registration answers
        '/templates/types/field_report_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // a browse list, 0 impressions in 90 days
        '/templates/types/lead_generation_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 6 impressions in 90 days; /solutions/lead-generation-forms serves the reader
        '/templates/types/legal_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 impression in 90 days; a scope line says Formy does not draft contracts
        '/templates/types/payment_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 0 impressions in 90 days; in-form payment is not available today
        '/templates/types/request_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // the largest browse list, 0 impressions in 90 days
        '/templates/types/research_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // two unrelated templates and no page to merge into
        // Thin industry hubs: two templates or fewer and no click over the
        // whole retained GSC history (2025-06-12 -> 2026-10-08). Mirrored in
        // lib/seo/indexability-contract.js (PRUNED_TEMPLATE_INDUSTRY_SLUGS).
        '/templates/industries/accounting_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 1 impressions, 0 clicks
        '/templates/industries/animal_shelter_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions, 0 clicks
        '/templates/industries/church_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 4 impressions, 0 clicks
        '/templates/industries/cybersecurity_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions, 0 clicks
        '/templates/industries/event_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 4 templates, 1 impression, 0 clicks; /solutions/event-registration owns the intent
        '/templates/industries/fan_clubs_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 3 impressions, 0 clicks
        '/templates/industries/food_drive_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 0 impressions, 0 clicks
        '/templates/industries/music_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 14 impressions, 0 clicks
        '/templates/industries/networking_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 1 impressions, 0 clicks
        '/templates/industries/patient_satisfaction_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 5 impressions, 0 clicks
        '/templates/industries/performing_arts_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 2 impressions, 0 clicks
        '/templates/industries/product_review_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 3 impressions, 0 clicks
        '/templates/industries/research_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 0 impressions, 0 clicks
        '/templates/industries/salon_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 0 impressions, 0 clicks
        '/templates/industries/seo_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 0 impressions, 0 clicks
        '/templates/industries/student_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 1 impressions, 0 clicks
        '/templates/industries/university_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 1 impressions, 0 clicks
        '/templates/industries/vendor_registration_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 9 impressions, 0 clicks
        '/templates/industries/veterinary_service_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 2 templates, 0 impressions, 0 clicks
        '/templates/industries/warranty_registration_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 1 template, 1 impressions, 0 clicks
        // 2026-11-02: no impression in the whole retained history and no guide of
        // its own. See PRUNED_TEMPLATE_INDUSTRY_SLUGS.
        '/templates/industries/travel_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 3 templates, 0 impressions, 0 clicks
        // 2026-11-05, the helpful content audit (item 9 of the owner's list): browse
        // pages out of the index. See PRUNED_TEMPLATE_INDUSTRY_SLUGS.
        '/templates/industries/alumni_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 17 of its 19 cards are on the education hub
        '/templates/industries/auction_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // its steps have no templates; the unsourced tax answer is cut
        '/templates/industries/banking_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // a bank's own forms
        '/templates/industries/charity_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // /solutions/forms-for-nonprofits serves the reader
        '/templates/industries/customer_service_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // /solutions/customer-service-forms owns its one query
        '/templates/industries/defense_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // its offline and access claims are cut
        '/templates/industries/ecommerce_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // a paid order cannot take money today
        '/templates/industries/education_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // /solutions/forms-for-schools serves the reader
        '/templates/industries/entertainment_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // /solutions/event-registration serves the reader
        '/templates/industries/event_planning_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // /solutions/event-registration serves the reader, as for event_forms
        '/templates/industries/financial_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // /templates/israeli-government-forms serves the reader
        '/templates/industries/food_and_beverage_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // the HACCP claims are cut; no such templates
        '/templates/industries/healthcare_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // medical-data templates /solutions/forms-for-clinics says not to rely on
        '/templates/industries/insurance_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // the claim and policy templates an agency needs do not exist
        '/templates/industries/it_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // the technology hub's cards
        '/templates/industries/marketing_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // /solutions/agency-forms and /solutions/lead-generation-forms serve the reader
        '/templates/industries/medical_device_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // none of its cards is a device form
        '/templates/industries/pharmacy_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // 44 impressions in 90 days for prescriptions Formy cannot issue
        '/templates/industries/photography_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // the booking and shoot-brief templates do not exist
        '/templates/industries/services_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // /solutions/field-service-forms serves the reader
        '/templates/industries/sports_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // the club registration templates do not exist
        '/templates/industries/technology_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // the IT hub's cards; its tagging claims are cut
        '/templates/industries/tutoring_forms': {headers: {'X-Robots-Tag': 'noindex, follow'}}, // one card
        '/privacy-policy': {swr: 3600 * 6},
        '/terms-conditions': {swr: 3600 * 6},
        // The licence notice: footer-linked, kept out of the index. Mirrored in
        // lib/seo/indexability-contract.js.
        '/open-source': {swr: 3600 * 6, headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/refund-policy': {swr: 3600 * 6},
        '/accessibility-statement': {swr: 3600 * 6},
        '/security-policy': {swr: 3600 * 6},
        '/editorial-policy': {swr: 3600 * 6},
        // Growth #41: the partner program and its terms (indexed since 2026-10-18).
        '/partners': {swr: 3600},
        '/partners/terms': {swr: 3600 * 6},
        '/authors/tomer-gal': {swr: 3600 * 6},
        // Hashed Nuxt build output (JS/CSS chunks) is content-addressed and
        // therefore safe to cache forever. Without this the Amplify deploy
        // manifest serves /_nuxt/* with TTL 0, so repeat visitors re-download
        // ~580 KB of immutable assets every navigation (PageSpeed "efficient
        // cache lifetimes" insight).
        '/_nuxt/**': {headers: {'Cache-Control': 'public, max-age=31536000, immutable'}},
        // Unlike hashed chunks and builds/meta/<id>.json, this build pointer
        // changes in place. Match the short-lived CDN publication policy.
        '/_nuxt/builds/latest.json': {headers: {'Cache-Control': 'public, max-age=60, must-revalidate'}},
        '/img/**': {headers: {'Cache-Control': 'public, max-age=31536000, immutable'}},
        // How-to clips, posters and captions (files carry a version in their
        // names, see scripts/how-to-videos/publish.mjs).
        '/video/**': {headers: {'Cache-Control': 'public, max-age=86400'}},
        '/fonts/**': {headers: {'Cache-Control': 'public, max-age=31536000, immutable'}},
        // First-party Google Fonts proxy (server/routes/_font-proxy). Not under
        // `/_fonts`: @nuxt/fonts owns that prefix as a non-fallthrough public
        // asset directory, which answered every proxy request with a 404.
        // Used by the public form-fill page so respondents behind Israeli content filters
        // (NetFree etc.) only contact our origin. Cache hard at the edge so a
        // respondent never pays the server->Google round-trip on a warm cache:
        // the CSS rarely changes per family and the binaries are immutable.
        '/_font-proxy/css': {headers: {'Cache-Control': 'public, max-age=86400, s-maxage=604800'}},
        '/_font-proxy/s': {headers: {'Cache-Control': 'public, max-age=31536000, immutable'}},
        '/icons/**': {headers: {'Cache-Control': 'public, max-age=31536000, immutable'}},
        '/widgets/**': {headers: {'Cache-Control': 'public, max-age=31536000, immutable'}},
        '/favicon.ico': {headers: {'Cache-Control': 'public, max-age=86400'}},
        '/apple-touch-icon.png': {headers: {'Cache-Control': 'public, max-age=86400'}},
        '/icon-192.png': {headers: {'Cache-Control': 'public, max-age=86400'}},
        '/icon-512.png': {headers: {'Cache-Control': 'public, max-age=86400'}},
        '/site.webmanifest': {headers: {'Cache-Control': 'public, max-age=86400'}},
        // These app surfaces already refuse to render their content on the
        // server — `/home` gates its forms query on `import.meta.client` and
        // wraps the dashboard in <ClientOnly>, the editor gates its form query
        // the same way and loads FormEditor as an async component, and the
        // admin console is deliberately <ClientOnly> because SSR'ing
        // viewer-dependent UI produced hydration mismatches (see
        // test/unit/admin-console-client-render.test.ts).
        //
        // So SSR here rendered a skeleton, paid for the blocking two-call auth
        // bootstrap in middleware/01.check-auth.global.js, then had the client
        // throw the result away and fetch everything again. They are all
        // noindex, so there is no SEO cost to skipping it.
        '/admin': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/admin/**': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/home': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        // Document Studio: a workspace tool whose every screen depends on the
        // signed-in workspace, rendered on the client like /home.
        '/studio': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/studio/**': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        // "עין שנייה" proposal review: the same, over a customer's signed proposals.
        '/review': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/review/**': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        // CashCow (קאש קאו) App Market: the settings page CashCow frames inside
        // a store's admin, and the popup that links a store. Per store and per
        // link request, never for search. Framing, referrer and cache headers
        // come from server/plugins/embeddable.js.
        '/cashcow/**': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        // Formy for Fireberry: the popup that approves linking an organization
        // (its state rides in the fragment, which only the client can read),
        // and a personal fill link, whose answers load by POST in the browser.
        // Framing, referrer and cache headers come from server/plugins/embeddable.js.
        '/fireberry/**': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/r/**': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/home-backup': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/trash': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/contacts': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/bulk-send': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/plan-trial': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/discount-request': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/setup': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/login': {headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/register': {headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/password/**': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        // The post-sign-up phone step greets one account by name.
        '/onboarding/**': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'}},
        '/oauth/**': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/auth/**': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'}},
        '/email/verify/**': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'}},
        '/email/unsubscribe': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'}},
        '/email/preferences': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'}},
        '/email/resubscribe': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'}},
        '/pro-offer/**': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'}},
        '/signing/**': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'}},
        '/evidence/copies/**': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer'}},
        '/redirect/**': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/subscriptions/**': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        // Personal notification settings. `no-store` for the same reason
        // `/signing/**` has it: the URL carries a signature naming one
        // address, and a shared or intermediary cache holding that response
        // would serve one person's settings to the next reader.
        '/settings/**': {headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'}},
        '/settings/mcp/**': {
            ssr: false,
            headers: {
                'Cache-Control': 'private, no-store',
                'Referrer-Policy': 'no-referrer',
                'Content-Security-Policy': "frame-ancestors 'none'",
                'X-Frame-Options': 'DENY',
            },
        },
        '/settings/mcp': {
            ssr: false,
            headers: {
                'Cache-Control': 'private, no-store',
                'Referrer-Policy': 'no-referrer',
                'Content-Security-Policy': "frame-ancestors 'none'",
                'X-Frame-Options': 'DENY',
            },
        },
        // SSR cannot see the fragment: boot the scrubber before the auth guard.
        '/settings/mcp/consent': {ssr: false},
        '/forms/create': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/forms/create/**': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        // Defense-in-depth: dashboard surfaces nested under /forms/{slug}/...
        // ship a noindex header at the edge so leaked previews never enter
        // the search index even if the per-page meta is missed downstream.
        // The public form (/forms/{slug}) is intentionally NOT covered so
        // form authors can opt-in to indexing via the per-form
        // `can_be_indexed` toggle, which still emits its own robots meta.
        '/forms/*/edit': {ssr: false, headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/forms/*/show': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/forms/*/show/**': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/report-abuse': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/report-content': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        '/verify': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        // Respondent landing for the "נוצר עם Formy" credit: noindexed, but its
        // links to the home and solution pages stay followable.
        '/made-with-formy': {headers: {'X-Robots-Tag': 'noindex, follow'}},
        '/welcome': {headers: {'X-Robots-Tag': 'noindex, nofollow'}},
        // This authenticated shelf must not inherit the public gallery's SWR
        // cache, which strips its auth cookie and caches a redirect to /login.
        '/templates/my-templates': {
            swr: false,
            cache: false,
            headers: {'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store'},
        },
    },

    nitro: {
        // Nitro externalises first-party source rather than bundling it, and
        // for anything under this app's own `lib/` that has never worked in
        // `nuxt dev`. Two separate failure modes, both fatal, both invisible to
        // a production build:
        //
        //  1. The specifier Nitro emits into `.nuxt/dev/index.mjs` is relative
        //     with the wrong depth, so it resolves outside the project. Every
        //     SSR render then dies on `Cannot find module '/lib/...'` and dev
        //     answers 500 on every route while reporting a successful build.
        //     Seen on `lib/sentry/dsn.js` (imported by sentry.server.config.ts
        //     and the /_e tunnel route) and again on
        //     `lib/forms/computed/timeDifference.js`.
        //
        //  2. An externalised module never reaches Rollup, so the plugins
        //     configured below never run on it. `lib/forms/pdf/buildPdfHtml.js`
        //     inlines its sibling packer's source with Vite's `?raw` suffix,
        //     which `nitroRawQueryPlugin` exists to resolve. Left external,
        //     Node resolved the query to the real module — which has no default
        //     export — and dev 500'd on
        //     `The requested module './measuredPagination.js?raw' does not
        //     provide an export named 'default'`.
        //
        // Both were previously patched one directory at a time, which meant the
        // next `lib/` module the server bundle happened to reach broke `nuxt
        // dev` again for whoever pulled next. Inlining the whole directory
        // fixes the class: it does not change *what* the server imports, only
        // whether Nitro bundles it or hands it to Node, and bundling first-party
        // source is what it should have been doing.
        //
        // `data/` is inlined whole for the same reason: the /changelog feed
        // route reaches data/changelog/*.js, data/seo/capability-directory.js,
        // data/help/catalog.js and data/authors.js through lib/changelog.js,
        // and left external they too were emitted as
        // `../../../../../../data/...`, so `nuxt dev` answered 500 on every
        // route while `nuxt build` stayed green.
        //
        // The same applies to first-party JavaScript outside `lib/` and `data/`
        // that the server reaches, listed in FIRST_PARTY_SERVER_MODULES. In dev, Nitro's
        // externals plugin marks such a file external, and @rollup/plugin-node-resolve
        // then hands Rollup `false` for the relative import. Rollup renders that
        // relative to Nitro's runtime directory inside node_modules, so the
        // specifier lands outside the checkout.
        //
        // `lodash` is inlined for a failure that only the production server
        // shows. A production build emits a package import exactly as written,
        // and the PDF route reaches `lodash/isEqual`
        // (lib/forms/FormLogicConditionChecker.js). lodash has no "exports" map,
        // so Node's ESM resolver looks for a file named exactly `isEqual`, finds
        // none, and every PDF answered 500 on ERR_MODULE_NOT_FOUND. Pages kept
        // working because their Vite SSR chunks import `lodash/isEqual.js`.
        // Bundling lodash removes the specifier.
        // test/unit/nitro-first-party-lib-inlining.test.ts fails on any package
        // subpath the server reaches that Node cannot load, unless that package
        // is listed here.
        externals: {
            inline: [FIRST_PARTY_LIB_DIR, FIRST_PARTY_DATA_DIR, ...FIRST_PARTY_SERVER_MODULES, 'lodash'],
        },
        // The production image ships only .output, so the PDF render route
        // (server/routes/__pdf/render.post.ts) reads the PDF fonts as server
        // assets, which Nitro bundles into the server build, rather than from
        // public/ on disk.
        serverAssets: [{baseName: 'pdf-fonts', dir: PDF_FONT_DIR, pattern: '**/*.woff2'}],
        // Nitro hands esbuild `target: 'es2019'` by default. The image runs
        // Node 24 (client/.nvmrc, docker/Dockerfile.client, kept in step by
        // scripts/check-node-version-parity.sh), so every downlevel transform
        // to a 2019 baseline is work spent making modern syntax worse. Raising
        // the floor to node22 also stops esbuild from rewriting the icon JSON
        // import attribute, and is worth ~5% of the build on its own.
        esbuild: {
            options: {target: 'node22'},
        },
        // Rollup 4 still defaults `importAttributesKey` to the *removed*
        // `assert { type: 'json' }` spelling for backwards compatibility. Node
        // dropped `assert` in v22, so any externalized JSON import (see
        // `icon.serverBundle.externalizeIconsJson` above) is emitted in a form
        // the production server cannot load and fails at request time, not
        // build time. Pin the modern `with` spelling.
        rollupConfig: {
            output: {importAttributesKey: 'with'},
            // Nitro's Rollup does not understand Vite's `?raw` suffix, so a
            // shared `lib/` module that inlines a sibling's source builds fine
            // for the browser and fails only in the server leg. See the plugin
            // for why that is invisible to CI.
            plugins: [nitroRawQueryPlugin()],
        },
        compressPublicAssets: {brotli: true, gzip: true},
        // After the server build, Nitro gzips all 146 MB of .output/server
        // (sourcemaps and traced node_modules included) only to print a
        // "(N kB gzip)" column in the build log: 20 s of build-client in deploy
        // runs 43556358383 and 43751064176. Nothing reads that column, and the
        // tree still lists each file's size. The precompressed public assets
        // above are separate.
        logging: {compressedSizes: false},
        // Nitro's experimental sourcemap minification empties the whole map of
        // any server chunk with a source under node_modules, so Sentry could
        // resolve no frame in them: 49 chunks on 2026-11-03, among them
        // chunks/nitro/nitro.mjs (the Nitro runtime and server routes) and
        // chunks/build/server.mjs (the SSR entry). Kept whole, the server
        // maps grow from 14 to 18 MiB and the build's heap does not (infra/
        // README.md, "Client build performance").
        experimental: {sourcemapMinify: false},
        storage: {
            // The `swr: 3600` route rules above cover ~500 marketing URLs, and
            // Nitro's node-server preset mounts NO `cache` driver in production
            // (nitropack only defaults `devStorage.cache` to `fs`). Everything
            // therefore lands in unstorage's in-memory root storage, which has
            // no eviction: each distinct URL a crawler visits permanently adds
            // its rendered response to the heap. Measured on production
            // 2026-07-30 — a burst of ~250 requests took the client task from
            // 24% to 80% of its 1 GB limit and it never came back down; the
            // full-sitemap walk that morning pushed it to 96% and the container
            // was killed, which is what produced 122 ALB 502s inside one
            // minute. An LRU with a hard entry cap turns "crawl the sitemap"
            // from an out-of-memory event into an ordinary cache miss.
            cache: {
                driver: 'lruCache',
                // Deliberately entry-count-only: unstorage's lru-cache driver
                // only installs a `sizeCalculation` when `maxSize` is set, and
                // that calculation JSON.stringifies every write and throws if
                // it ever computes 0. A plain count cap costs nothing per write
                // and cannot fail inside the SSR path. 200 entries comfortably
                // covers the 186 URLs that earned an impression in the last
                // 90 days; anything colder is re-rendered on demand.
                max: 200,
            },
        },
    },

    sitemap,
    runtimeConfig,
    compatibilityDate: '2024-10-30'
})
