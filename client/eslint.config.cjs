const globals = require("globals")
const js = require("@eslint/js")
const pluginVue = require("eslint-plugin-vue")
const { readFileSync, existsSync, readdirSync } = require("node:fs")
const { join } = require("node:path")

// Nuxt auto-imports are bare identifiers at author time, so plain ESLint sees
// them as undefined. This file used to answer that by switching `no-undef`
// off wholesale -- which meant nothing caught a genuinely undefined symbol.
// Three separate ReferenceErrors reached production that way
// (`workspaceHasPlanFeature`, `useLocalizedTemplateContent`, `useStorage`);
// the first alone broke a public template page for 43 users.
//
// Instead, teach ESLint what is actually auto-imported by reading the
// manifests Nuxt writes during `nuxt prepare`, then leave `no-undef` on.

// `declare global { const NAME: typeof import(...) }`
const GLOBAL_DECL = /^\s*(?:const|function|class)\s+([A-Za-z_$][\w$]*)\s*[:(<]/gm
// `export { a, b, c } from '...'`
const REEXPORT = /export\s*\{([^}]*)\}\s*from/g

function readNames(file) {
    const names = new Set()
    if (!existsSync(file)) return names
    const src = readFileSync(file, "utf8")
    for (const m of src.matchAll(GLOBAL_DECL)) names.add(m[1])
    for (const m of src.matchAll(REEXPORT)) {
        for (const part of m[1].split(",")) {
            // handles `a`, `a as b`, and `type A`
            const raw = part.trim()
            if (!raw || raw.startsWith("type ")) continue
            const name = raw.split(/\s+as\s+/).pop().trim()
            if (name) names.add(name)
        }
    }
    return names
}

function nuxtAutoImports(manifests) {
    const paths = manifests.map((f) => join(__dirname, f))
    if (!paths.some(existsSync)) {
        throw new Error(
            "eslint.config.cjs: .nuxt auto-import manifests are missing, so `no-undef` " +
            "would report hundreds of false positives. Run `npx nuxt prepare` " +
            "(this normally happens automatically via `postinstall`) and re-run lint.",
        )
    }
    const names = new Set()
    for (const file of paths) for (const n of readNames(file)) names.add(n)
    return names
}

// Pinia stores are auto-imported by @pinia/nuxt from `stores/`, but it does not
// contribute them to the manifests above, so derive them from the source.
function piniaStores() {
    const names = new Set()
    const dir = join(__dirname, "stores")
    if (!existsSync(dir)) return names
    for (const file of readdirSync(dir)) {
        if (!file.endsWith(".js") && !file.endsWith(".ts")) continue
        const src = readFileSync(join(dir, file), "utf8")
        for (const m of src.matchAll(/export\s+const\s+(use[A-Za-z0-9_$]*)\s*=\s*defineStore/g)) {
            names.add(m[1])
        }
    }
    return names
}

// Names that are real globals but must not be resolved from the auto-import
// manifests. Two different reasons land a name here:
//
//   1. `$fetch` is declared globally by @nuxt/schema, not by a manifest.
//   2. Module composables. These DO appear in `.nuxt/types/imports.d.ts` after
//      a normal `nuxt prepare` -- but nuxt.config sets `modules: []` when
//      VITEST is set, so running `vitest --project nuxt` rewrites the manifest
//      without them. Without this list, lint results would depend on whether
//      tests or `nuxt prepare` ran last, and a dev who linted after running
//      tests would face hundreds of false positives -- the exact pressure that
//      got `no-undef` switched off in the first place.
//
// Keep this list minimal: every entry is a name `no-undef` can no longer
// protect, so an over-broad list silently recreates the bug class this rule
// exists to catch. THE TEST FOR MEMBERSHIP IS NOT "it looks auto-imported" --
// it is "a module in nuxt.config's `modules` array provides it".
//
// `useQueryClient` used to be listed here and failed that test:
// `@tanstack/vue-query` is a plain Vue library and is NOT a Nuxt module, so the
// name was never auto-imported anywhere. Allowlisting it hid a real production
// bug -- two auth providers called `useQueryClient()` bare inside
// `try { } catch { }`, so the ReferenceError was swallowed and the query cache
// was never cleared on logout. It is imported explicitly now, like the other
// ~31 call sites already did.
const MODULE_AUTO_IMPORTS = [
    "$fetch", // nuxt/ofetch, declared globally by @nuxt/schema rather than a manifest
    "useI18n", // @nuxtjs/i18n
    "storeToRefs", // @pinia/nuxt
    "useToast", "useOverlay", "defineShortcuts", "extractShortcuts", "useColorMode", // @nuxt/ui
    "useClipboard", "useMouse", "useElementHover", "refDebounced", // @vueuse/nuxt
    "useGtm", // @zadigetvoltaire/nuxt-gtm
]

// Nitro auto-imports (`useStorage`, `defineEventHandler`, ...) only exist inside
// `server/`. Keeping them out of the app-side globals matters: `useStorage` is a
// Nitro global, and a client file that called it -- expecting VueUse's version --
// is one of the ReferenceErrors that reached production. Merging the two sets
// would let exactly that mistake through again.
const APP_AUTO_IMPORTS = [
    ...nuxtAutoImports([
        ".nuxt/types/imports.d.ts", // app-level composables/utils
        ".nuxt/imports.d.ts", // re-exported #app/#vue built-ins
    ]),
    ...piniaStores(),
    ...MODULE_AUTO_IMPORTS,
]
const NITRO_AUTO_IMPORTS = [...nuxtAutoImports([".nuxt/types/nitro-imports.d.ts"])]

const asGlobals = (names) => Object.fromEntries(names.map((n) => [n, "readonly"]))

const formy = { rules: { "api-path-segment": require("./eslint-rules/api-path-segment.cjs") } }

module.exports = [
    js.configs.recommended,
    { ignores: [".nuxt/**", ".output/**", "node_modules/**", "dist/**"] },
    {
        files: ["**/*.{js,mjs,cjs,vue}"],
        languageOptions: {
            globals: {
                ...globals.browser,
                ...globals.node,
                ...asGlobals(APP_AUTO_IMPORTS),
            },
            parser: require("vue-eslint-parser"),
            parserOptions: {
                ecmaVersion: "latest",
                sourceType: "module"
            }
        },
        plugins: {
            vue: pluginVue
        },
        rules: {
            "vue/require-default-prop": "off",
            "vue/no-mutating-props": "off",
            semi: ["error", "never"],
            "vue/no-v-html": "off",
            "prefer-rest-params": "off",
            "vue/valid-template-root": "off",
            "no-undef": "error",
            "no-unused-vars": ["error", {
                "argsIgnorePattern": "^_",
            }],
        },
    },
    {
        // Same extensions as the base block -- .ts is deliberately not linted
        // here (no TS parser is configured), so do not widen the glob.
        files: ["server/**/*.{js,mjs,cjs}"],
        languageOptions: { globals: asGlobals(NITRO_AUTO_IMPORTS) },
    },
    {
        // The app code that sends API requests with the visitor's session.
        files: ["{api,components,composables,layouts,lib,middleware,pages,plugins,stores}/**/*.{js,mjs,cjs,vue}", "*.vue"],
        plugins: { formy },
        rules: { "formy/api-path-segment": "error" },
    },
]
