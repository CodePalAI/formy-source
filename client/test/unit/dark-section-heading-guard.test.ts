import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  baseHeadingColour,
  contrast,
  findViolations,
  inspectHeadings,
  parseColour,
  scanTree,
} from '../../scripts/check-dark-section-headings.mjs'

/**
 * A heading on a dark surface names its own colour.
 *
 * The base rule in css/app.css paints h1–h6 `text-neutral-900`, and a rule on
 * the element itself beats the `text-white` a section hands down. 47 closing
 * bands (`bg-ink-950 text-white`) across /features, /integrations and
 * /changelog shipped their heading near-black at 1.1:1; the audit of
 * 2026-10-24 found it on /features/paper-form-to-digital. axe filed it as
 * incomplete because it cannot parse the `oklch(… none)` Tailwind's greys
 * compute to, so nothing in the browser suite failed.
 *
 * The rules are pinned on synthetic templates, because scanning the tree only
 * ever proves the tree is clean today.
 */

const sfc = (template: string, style = '') =>
  `<template>${template}</template>${style ? `<style scoped>${style}</style>` : ''}`
const count = (template: string, style = '') => findViolations(sfc(template, style)).length

describe('the premise: what the base rule paints', () => {
  it('still paints h1–h6 neutral-900 in app.css', () => {
    // If the base rule stops painting near-black, revisit this guard rather
    // than keep it green by accident.
    const css = readFileSync(fileURLToPath(new URL('../../css/app.css', import.meta.url)), 'utf8')
    expect(css).toMatch(/h1,\s*h2,\s*h3,\s*h4,\s*h5,\s*h6\s*\{\s*@apply text-neutral-900 dark:text-white text-inherit;/)
  })

  it('reads near-black at 1.1:1 on ink-950, the closing band', () => {
    expect(contrast(baseHeadingColour(), parseColour('#0a0a10')!)).toBeLessThan(1.2)
  })
})

describe('a dark surface without a heading colour is flagged', () => {
  it('flags the paper-form closing band as it shipped', () => {
    expect(
      findViolations(sfc(
        '<section class="bg-ink-950 px-5 py-14 text-white"><div><h2 id="paper-final-heading" class="text-3xl font-bold">{{ heading }}</h2></div></section>',
      )),
    ).toEqual([
      { file: 'anonymous.vue', line: 1, tag: 'h2', id: 'paper-final-heading', surface: '#0a0a10', ratio: 1.1 },
    ])
  })

  it.each([
    ['ink-900', 'bg-ink-900'],
    ['an arbitrary #0a0a10', 'bg-[#0a0a10]'],
    ['neutral-950', 'bg-neutral-950'],
    ['black', 'bg-black'],
    ['a Tailwind gradient', 'bg-gradient-to-br from-ink-950 via-ink-900 to-brand-900'],
    ['the brand gradient', 'bg-brand-gradient-strong'],
    ['an arbitrary gradient', 'bg-[linear-gradient(135deg,#0a0a10,#162044)]'],
    ['a dark surface from md up', 'bg-white md:bg-ink-950'],
  ])('on %s', (_, surface) => {
    expect(count(`<section class="${surface} text-white"><h3 class="text-xl font-bold">x</h3></section>`)).toBe(1)
  })

  it('flags the dark arm of a bound class', () => {
    expect(count('<div :class="night ? \'bg-ink-950 text-white\' : \'bg-white\'"><h2>x</h2></div>')).toBe(1)
  })

  it('flags a surface painted by the component\'s own style', () => {
    expect(count('<section class="band"><h2>x</h2></section>', '.band { background: #0a0a10; color: #fff; }')).toBe(1)
  })

  it('does not take a style rule for some other element as the heading\'s colour', () => {
    expect(count('<section class="band bg-ink-950"><h2>x</h2></section>', '.band p { color: #fff; }')).toBe(1)
  })

  it('flags an inline background', () => {
    expect(count('<section style="background-color: #15151c"><h2>x</h2></section>')).toBe(1)
  })

  it('composites a translucent layer over the dark one below', () => {
    // white/10 over ink-950 is still near-black under near-black text.
    expect(count('<section class="bg-ink-950"><div class="bg-white/10"><h3>x</h3></div></section>')).toBe(1)
  })

  it('flags a dynamic heading element', () => {
    expect(count('<section class="bg-ink-950"><component :is="headingLevel" class="text-2xl">x</component></section>')).toBe(1)
  })

  it('does not count a state or dark-scheme colour as the heading\'s own', () => {
    expect(count('<section class="bg-ink-950"><h2 class="hover:text-white dark:text-white">x</h2></section>')).toBe(1)
  })

  it('looks under a layer that is light only from some size or in some state', () => {
    // Below lg, or while `light` is false, nothing paints there: the heading
    // sits on the band.
    expect(count('<section class="bg-ink-950 text-white"><div class="lg:bg-white"><h2 class="text-3xl">x</h2></div></section>')).toBe(1)
    expect(count('<section class="bg-ink-950 text-white"><div :class="{ \'bg-white\': light }"><h2>x</h2></div></section>')).toBe(1)
  })

  it('does not count a colour that applies only from some size', () => {
    expect(count('<section class="bg-ink-950"><h2 class="lg:text-white">x</h2></section>')).toBe(1)
  })
})

describe('what is left alone', () => {
  it('a heading that names its colour', () => {
    expect(count('<section class="bg-ink-950 text-white"><h2 class="text-3xl font-bold text-white">x</h2></section>')).toBe(0)
  })

  it.each([
    ['text-inherit', 'class="text-inherit"'],
    ['text-current', 'class="text-current"'],
    ['a translucent white', 'class="text-white/90"'],
    ['an arbitrary colour', 'class="text-[#f7f7f9]"'],
    ['a bound colour', ':class="on ? \'text-white\' : \'text-ink-200\'"'],
    ['an inline colour', 'style="color: #fff"'],
    ['gradient text', 'class="text-brand-gradient"'],
  ])('a heading coloured with %s', (_, attribute) => {
    expect(count(`<section class="bg-ink-950"><h2 ${attribute}>x</h2></section>`)).toBe(0)
  })

  it('a heading coloured by its component\'s style', () => {
    expect(count('<section class="bg-ink-950"><h2 class="title">x</h2></section>', '.title { color: #fff; }')).toBe(0)
    expect(count('<section class="band bg-ink-950"><div><h2>x</h2></div></section>', '.band :deep(h2) { color: #fff; }')).toBe(0)
  })

  it('a light card inside a dark section', () => {
    expect(count('<section class="bg-ink-950"><div class="rounded-xl bg-white p-6"><h3 class="text-lg">x</h3></div></section>')).toBe(0)
    // Light at every size, only a different light from lg.
    expect(count('<section class="bg-ink-950"><div class="bg-white lg:bg-surface-muted"><h3>x</h3></div></section>')).toBe(0)
  })

  it('a dark surface only in the dark scheme', () => {
    // The base rule's own `dark:text-white` covers that scheme.
    expect(count('<section class="bg-white dark:bg-neutral-900"><h2>x</h2></section>')).toBe(0)
  })

  it('a light or faint surface', () => {
    expect(count('<section class="bg-surface-sunken/50"><h2>x</h2></section>')).toBe(0)
    expect(count('<section class="bg-ink-950/5"><h2>x</h2></section>')).toBe(0)
    expect(count('<div class="bg-brand-gradient opacity-[0.06] blur-3xl" /><h2>x</h2>')).toBe(0)
  })

  it('a heading on the page\'s own white', () => {
    expect(count('<section class="px-5 py-14"><h2 class="text-3xl">x</h2></section>')).toBe(0)
  })

  it('a surface it cannot resolve', () => {
    // bg-form is the respondent's chosen colour; this cannot know it.
    expect(count('<div class="bg-form"><h2>x</h2></div>')).toBe(0)
  })
})

describe('the tree', () => {
  // It parses every template with a heading in it: well under a second here,
  // but past the unit project's 5 s default on a loaded two-core CI runner
  // (cloud CI, 2026-10-25), so it gets room of its own.
  it('has no heading near-black on a dark surface', () => {
    expect(scanTree()).toEqual([])
  }, 60_000)

  it('still sees the closing band it was written for', () => {
    // Proof the scan reaches the finding, not only that it is quiet: the
    // paper-form heading sits on ink-950 and now carries its own white.
    const path = fileURLToPath(new URL('../../pages/features/paper-form-to-digital.vue', import.meta.url))
    const heading = inspectHeadings(readFileSync(path, 'utf8'), 'paper-form-to-digital.vue')
      .find(h => h.id === 'paper-final-heading')
    expect(heading).toMatchObject({ surface: '#0a0a10', namesColour: true })
    expect(heading!.ratio).toBeLessThan(1.2)
  })
})
