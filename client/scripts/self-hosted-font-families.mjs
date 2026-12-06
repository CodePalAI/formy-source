import {readFileSync} from 'node:fs'

const FONTS_CSS = new URL('../css/fonts.css', import.meta.url)

/**
 * Every family css/fonts.css declares an @font-face for. nuxt.config.ts keeps
 * @nuxt/fonts from resolving these (see its `fonts` option), so adding a face
 * to fonts.css is all it takes to cover a new family.
 */
export function selfHostedFontFamilies(css = readFileSync(FONTS_CSS, 'utf8')) {
    const families = new Set()
    for (const [, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@font-face\s*\{([^}]*)\}/g)) {
        const family = body.match(/font-family:\s*(["']?)([^"';]+)\1\s*;/)?.[2].trim()
        if (family) families.add(family)
    }
    return [...families]
}
