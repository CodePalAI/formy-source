import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
    inspectSource,
    inventorySources,
    isDocumentLink,
} from '../../scripts/a11y/source-audit.mjs'
import { parseOptions, unparsedContrastChecks } from '../../scripts/a11y-check.mjs'

const temporaryDirectories: string[] = []
afterEach(() => {
    for (const directory of temporaryDirectories.splice(0))
        rmSync(directory, { recursive: true })
})

describe('accessibility source evidence', () => {
    // Incomplete image markup below is intentional detector input, never rendered product UI.
    it('reports review candidates with source lines, not a conformance verdict', () => {
        const result = inspectSource(
            `<template>
<img src="/meaningful.png">
<div @click="save">Save</div>
<video controls />
<input name="email">
</template>
<style>.field { outline: none; font-size: 12px; }</style>`,
            'client/Example.vue',
        )

        expect(result.candidates.map((candidate) => candidate.rule)).toEqual([
            'image-alternative',
            'native-interaction',
            'focus-indicator',
            'media-or-captcha',
            'text-resize',
            'field-name',
        ])
        expect(result.candidates[0]).toMatchObject({
            file: 'client/Example.vue',
            line: 2,
        })
        expect(
            result.candidates.every(
                (candidate) => candidate.status === 'manual-review-required',
            ),
        ).toBe(true)
    })

    it('recognizes empty and bound alt attributes and does not flag pixel focus outlines as text scaling', () => {
        expect(
            inspectSource(
                `<img alt="" src="/decoration.png">
<NuxtImg :alt="description" />
<img alt={description} />
<style>button:focus-visible { outline: 2px solid blue; }</style>`,
                'Image.vue',
            ).candidates,
        ).toEqual([])
    })

    it('inventories uppercase extensions, queries, fragments and unverified HTML alternatives', () => {
        const { documents } = inspectSource(
            '<a href="/files/Guide.PDF?download=1#page=2">Guide</a>\n<a href="./budget.xlsx">Budget</a>',
            'Links.vue',
        )
        expect(documents.map((document) => document.reference)).toEqual([
            '/files/Guide.PDF?download=1#page=2',
            './budget.xlsx',
        ])
        expect(
            documents.every(
                (document) =>
                    document.accessibleHtmlEquivalent === 'not-verified',
            ),
        ).toBe(true)
        expect(
            isDocumentLink('https://example.test/download/42', 'דוח.DOCX'),
        ).toBe(true)
        expect(isDocumentLink('/document%2Epdf?download=1')).toBe(true)
        expect(isDocumentLink('mailto:support@example.test')).toBe(false)
    })

    it('walks actual sources and binary documents without scanning dependencies or test fixtures', () => {
        const root = mkdtempSync(join(tmpdir(), 'formy-a11y-'))
        temporaryDirectories.push(root)
        mkdirSync(join(root, 'client/node_modules'), { recursive: true })
        mkdirSync(join(root, 'client/test'), { recursive: true })
        writeFileSync(join(root, 'client/Page.vue'), '<img src="/photo.jpg">')
        writeFileSync(join(root, 'client/guide.pdf'), 'binary-document-fixture')
        writeFileSync(join(root, 'client/node_modules/Dependency.vue'), '<img>')
        writeFileSync(join(root, 'client/test/Fixture.vue'), '<img>')
        const result = inventorySources(root, ['client'])
        expect(result.files).toEqual(['client/Page.vue'])
        expect(result.candidates).toHaveLength(1)
        expect(result.documents).toEqual([
            expect.objectContaining({
                file: 'client/guide.pdf',
                kind: 'local-document',
                status: 'manual-review-required',
            }),
        ])
    })

    it('surfaces a missing source root rather than returning an empty successful scan', () => {
        const root = mkdtempSync(join(tmpdir(), 'formy-a11y-'))
        temporaryDirectories.push(root)
        expect(() => inventorySources(root, ['missing'])).toThrow()
    })
})

describe('accessibility audit invocation', () => {
    it('requires an explicit target or inventory-only choice', () => {
        expect(() => parseOptions([], {})).toThrow('Provide --base-url')
        expect(parseOptions(['--source-only'], {})['source-only']).toBe(true)
        expect(
            parseOptions(['--source-only'], {
                A11Y_BASE_URL: 'http://127.0.0.1:3417',
            })['source-only'],
        ).toBe(true)
        expect(() =>
            parseOptions(['--source-only', '--route', '/home'], {}),
        ).toThrow('cannot be combined')
    })

    it('supports explicit origins, repeated routes, language and authenticated state', () => {
        const options = parseOptions(
            [
                '--base-url',
                'http://127.0.0.1:3417',
                '--route',
                '/home',
                '--route',
                '/forms/test',
                '--lang',
                'en',
                '--dir',
                'ltr',
                '--storage-state',
                '../.playwright/state.json',
            ],
            {},
        )
        expect(options.urls).toEqual([
            'http://127.0.0.1:3417/home',
            'http://127.0.0.1:3417/forms/test',
        ])
        expect(options.dir).toBe('ltr')
    })

    it.each([
        ['--base-url', 'https://user:password@example.test'],
        ['--base-url', 'file:///tmp/index.html'],
        ['--base-url', 'https://example.test/subpath'],
        [
            '--base-url',
            'https://example.test',
            '--route',
            '//other.example.test',
        ],
        [
            '--base-url',
            'https://example.test',
            '--route',
            '/\\other.example.test',
        ],
        ['--browser', 'missing'],
        ['--color-scheme', 'missing'],
        ['--dir', 'auto'],
        ['--unknown'],
    ])('rejects unsafe or unsupported arguments: %j', (...args) => {
        expect(() => parseOptions(args, {})).toThrow()
    })
})

describe('contrast axe could not rate', () => {
    // What axe 4.13 reports in Chromium for Tailwind v4's neutral greys.
    const GREY = 'oklch(0.556 0 none)'
    const contrastNode = (selector: string, data: Record<string, unknown>) => ({
        target: [selector],
        html: `<p class="${selector.slice(1)}">טקסט משני</p>`,
        any: [{ id: 'color-contrast', data, message: '' }],
        all: [],
        none: [],
    })
    const unparsed = (colour: string) => ({
        bgColor: '#ffffff',
        contrastRatio: 0,
        messageKey: 'colorParse',
        expectedContrastRatio: '4.5:1',
        colorParse: colour,
    })
    const audit = (
        viewport: string,
        incomplete: unknown[],
        url = 'http://127.0.0.1:3417/',
    ) => ({ url, viewport: { name: viewport }, incomplete })

    it('lists each element once per route and colour, with every viewport it was seen at', () => {
        expect(
            unparsedContrastChecks([
                audit('desktop', [
                    {
                        id: 'color-contrast',
                        nodes: [
                            contrastNode('.muted', unparsed(GREY)),
                            contrastNode('.badge', { messageKey: 'bgImage' }),
                        ],
                    },
                    {
                        id: 'link-in-text-block',
                        nodes: [contrastNode('.link', unparsed(GREY))],
                    },
                ]),
                audit('reflow', [
                    {
                        id: 'color-contrast',
                        nodes: [contrastNode('.muted', unparsed(GREY))],
                    },
                ]),
                audit(
                    'desktop',
                    [
                        {
                            id: 'color-contrast',
                            nodes: [contrastNode('.muted', unparsed(GREY))],
                        },
                    ],
                    'http://127.0.0.1:3417/login',
                ),
            ]),
        ).toEqual([
            {
                url: 'http://127.0.0.1:3417/',
                rule: 'color-contrast',
                target: ['.muted'],
                html: '<p class="muted">טקסט משני</p>',
                colour: GREY,
                viewports: ['desktop', 'reflow'],
            },
            {
                url: 'http://127.0.0.1:3417/login',
                rule: 'color-contrast',
                target: ['.muted'],
                html: '<p class="muted">טקסט משני</p>',
                colour: GREY,
                viewports: ['desktop'],
            },
        ])
    })

    it('lists nothing when axe could parse every colour', () => {
        expect(
            unparsedContrastChecks([
                audit('desktop', [
                    {
                        id: 'color-contrast',
                        nodes: [
                            contrastNode('.badge', { messageKey: 'bgImage' }),
                        ],
                    },
                ]),
            ]),
        ).toEqual([])
        expect(unparsedContrastChecks([])).toEqual([])
    })
})
