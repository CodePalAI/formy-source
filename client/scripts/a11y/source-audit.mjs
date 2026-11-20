import { readdirSync, readFileSync } from 'node:fs'
import { extname, join, relative } from 'node:path'

export const SOURCE_ROOTS = [
    'client',
    'api/resources',
    'api/app/Service',
    'docs',
]
const EXCLUDED = new Set([
    'node_modules',
    'vendor',
    'test',
    'tests',
    'dist',
    'coverage',
    'storage',
    'audits',
])
const SOURCE_TYPES = new Set([
    '.vue',
    '.svelte',
    '.html',
    '.jsx',
    '.tsx',
    '.js',
    '.mjs',
    '.ts',
    '.css',
    '.scss',
    '.php',
    '.md',
    '.mdx',
    '.json',
])
const DOCUMENT_TYPES = new Set(['.pdf', '.docx', '.xlsx'])

export function isDocumentLink(href, download = '') {
    if (DOCUMENT_TYPES.has(extname(download).toLowerCase())) return true
    const url = new URL(href, 'https://audit.invalid')
    return DOCUMENT_TYPES.has(
        extname(decodeURIComponent(url.pathname)).toLowerCase(),
    )
}

export function inspectSource(source, file) {
    const candidates = []
    const add = (match, rule, message) =>
        candidates.push({
            file,
            line: source.slice(0, match.index).split('\n').length,
            rule,
            message,
            status: 'manual-review-required',
        })

    for (const match of source.matchAll(/<(?:img|nuxt-?img)\b[^>]*>/gi)) {
        if (!/\balt(?:\s*=|\s|\/?>)/i.test(match[0])) {
            add(
                match,
                'image-alternative',
                'Verify a meaningful alternative, or alt="" for decorative images; inspect bound props.',
            )
        }
    }
    for (const match of source.matchAll(
        /<(?:div|span)\b[^>]*(?:@click\b|v-on:click\b|onClick\s*=)[^>]*>/g,
    )) {
        add(
            match,
            'native-interaction',
            'Review semantics and keyboard operation. Prefer a button for actions; never blindly replace a container with nested controls.',
        )
    }
    for (const match of source.matchAll(
        /outline\s*:\s*(?:none|0)\b|(?:focus(?:-visible)?:)?outline-(?:none|hidden)\b/g,
    )) {
        add(
            match,
            'focus-indicator',
            'Verify a visible replacement, including forced colors, dark mode and clipping.',
        )
    }
    for (const match of source.matchAll(
        /<(?:video|audio)\b[^>]*>|(?:hcaptcha|recaptcha|CaptchaInput)\b/gi,
    )) {
        add(
            match,
            'media-or-captcha',
            'Review captions, transcript, audio description or an accessible CAPTCHA alternative as applicable.',
        )
    }
    for (const match of source.matchAll(
        /user-scalable\s*=\s*(?:no|0)|maximum-scale\s*=\s*1(?:\.0)?\b|font-size\s*:\s*\d+(?:\.\d+)?px/gi,
    )) {
        add(
            match,
            'text-resize',
            'Test 200% text resizing and 320 CSS-pixel reflow. Pixels alone do not establish a WCAG failure.',
        )
    }
    for (const match of source.matchAll(
        /<(?:input|select|textarea)\b[^>]*>/gi,
    )) {
        if (!/\b(?:id|aria-label|aria-labelledby)\s*=/.test(match[0])) {
            add(
                match,
                'field-name',
                'Verify the rendered control has a programmatic label; a wrapping label or bound props may already provide it.',
            )
        }
    }

    const documents = []
    const seen = new Set()
    const links =
        /[^\s"'`<>{}()[\]\\]*\.(?:pdf|docx|xlsx)(?:[?#][^\s"'`<>{}()[\]\\]*)?/gi
    for (const match of source.matchAll(links)) {
        if (seen.has(match[0])) continue
        seen.add(match[0])
        documents.push({
            file,
            line: source.slice(0, match.index).split('\n').length,
            reference: match[0],
            kind: 'source-reference',
            status: 'manual-review-required',
            accessibleHtmlEquivalent: 'not-verified',
        })
    }
    return { candidates, documents }
}

export function inventorySources(root, roots = SOURCE_ROOTS) {
    const result = {
        roots,
        excludedDirectories: ['.*', ...EXCLUDED],
        files: [],
        candidates: [],
        documents: [],
    }
    function walk(directory) {
        for (const entry of readdirSync(directory, {
            withFileTypes: true,
        }).sort((a, b) => a.name.localeCompare(b.name))) {
            if (entry.name.startsWith('.') || EXCLUDED.has(entry.name)) continue
            const path = join(directory, entry.name)
            if (entry.isDirectory()) {
                walk(path)
                continue
            }
            if (!entry.isFile() || entry.name.endsWith('-lock.json')) continue
            const file = relative(root, path)
            const extension = extname(file).toLowerCase()
            if (DOCUMENT_TYPES.has(extension)) {
                result.documents.push({
                    file,
                    reference: file,
                    kind: 'local-document',
                    status: 'manual-review-required',
                    accessibleHtmlEquivalent: 'not-verified',
                })
            } else if (SOURCE_TYPES.has(extension)) {
                result.files.push(file)
                const findings = inspectSource(readFileSync(path, 'utf8'), file)
                result.candidates.push(...findings.candidates)
                result.documents.push(...findings.documents)
            }
        }
    }
    for (const sourceRoot of roots) walk(join(root, sourceRoot))
    return result
}
