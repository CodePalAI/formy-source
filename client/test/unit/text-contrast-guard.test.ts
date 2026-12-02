import { describe, expect, it } from 'vitest'
import { findViolations } from '../../scripts/check-text-contrast.mjs'

/**
 * What the contrast guard counts, and what it lets through.
 *
 * The sibling token test asserts the ratios; this asserts the classification.
 * They fail differently: a wrong ratio makes the guard pointless, a wrong
 * classification makes it lie — either waving through something unreadable, or
 * demanding a change that makes contrast worse.
 *
 * Both of those happened. The rule started as "ink-400 must not carry text",
 * which is true and incomplete: an icon that is the only thing naming what a
 * button does is not text, and WCAG 1.4.11 still wants 3:1 on it. A lock
 * marker shipped at 2.7:1 with the guard green.
 *
 * The correction then over-reached in the other direction and flagged a copy
 * button sitting on an `ink-900` code block, where ink-400 is 6.8:1 and the
 * prescribed ink-500 would have been 3.3:1 — a guard demanding a regression.
 *
 * Synthetic templates rather than the real tree, because scanning the tree
 * only ever proves the tree is currently clean.
 */

const sfc = (template: string) => `<template>${template}</template>`
const lines = (template: string) => findViolations(sfc(template)).length

describe('what the contrast guard counts as readable', () => {
  it('flags plain text in the tone', () => {
    expect(lines('<p class="text-ink-400">1 מתוך 3</p>')).toBe(1)
  })

  it('flags an interpolation, not just literal text', () => {
    expect(lines('<span class="text-ink-400">{{ remaining }}</span>')).toBe(1)
  })

  it('flags a bound class, not just a static one', () => {
    expect(lines('<p :class="[\'text-ink-400\', pad]">שלום</p>')).toBe(1)
  })

  it('leaves an unnamed icon alone', () => {
    // The tone exists for exactly this. A glyph nobody has to identify, beside
    // a label that carries the meaning.
    expect(lines('<UIcon name="i-heroicons-star" class="text-ink-400" />')).toBe(0)
  })

  it('leaves aria-hidden ornament alone', () => {
    expect(lines('<span aria-hidden="true" class="text-ink-400">•</span>')).toBe(0)
  })

  it('leaves a conditional pair alone', () => {
    // ink-400 as the disabled arm of a two-state expression is legitimate; the
    // enabled arm is what a user reads.
    expect(
      lines('<p :class="on ? \'text-ink-700\' : \'text-ink-400\'">שלום</p>'),
    ).toBe(0)
  })
})

describe('a graphic with a name is content, not ornament', () => {
  it('flags an icon-only button that ink-400 is the whole of', () => {
    // The failure this was written for: nothing here renders text, so the text
    // rule never looked at it, and the only thing telling an author which
    // button deletes was a 2.7:1 glyph.
    expect(
      lines(
        '<button aria-label="מחיקה" class="text-ink-400"><UIcon name="i-heroicons-trash" /></button>',
      ),
    ).toBe(1)
  })

  it('flags a role="img" wrapper', () => {
    expect(
      lines('<span role="img" aria-label="לא נתמך" class="text-ink-400"><Icon /></span>'),
    ).toBe(1)
  })

  it('flags a named icon component, overriding the icon exemption', () => {
    expect(lines('<UIcon aria-label="נעול" class="text-ink-400" />')).toBe(1)
  })

  it('still leaves a named graphic alone when it is aria-hidden', () => {
    // Contradictory markup, but hidden wins: it is not exposed, so nobody has
    // to perceive it.
    expect(
      lines('<span aria-hidden="true" aria-label="x" class="text-ink-400"><Icon /></span>'),
    ).toBe(0)
  })

  it('does not count title or alt as a name', () => {
    // Deliberate, and load-bearing: a tooltip is painted by browser chrome and
    // alt text only appears on a broken image. Neither is drawn in this
    // element's text colour.
    expect(
      lines('<button title="העתקה" class="text-ink-400"><UIcon name="i-copy" /></button>'),
    ).toBe(0)
  })
})

describe('the rule inverts on a dark surface', () => {
  it('leaves a control that hovers its text toward white', () => {
    // ink-400 is 6.8:1 on ink-900. Demanding ink-500 here would take it to
    // 3.3:1 — the guard would be the regression.
    expect(
      lines(
        '<button aria-label="העתקה" class="text-ink-400 hover:text-ink-50"><UIcon name="i-copy" /></button>',
      ),
    ).toBe(0)
  })

  it('leaves a control with a translucent white overlay', () => {
    expect(
      lines(
        '<button aria-label="העתקה" class="text-ink-400 hover:bg-white/10"><UIcon name="i-copy" /></button>',
      ),
    ).toBe(0)
  })

  it('does not let a light-surface hover masquerade as a dark one', () => {
    // `hover:bg-rose-50` is a light-surface idiom. Only hovering *text* toward
    // white, or a translucent white wash, implies dark.
    expect(
      lines(
        '<button aria-label="מחיקה" class="text-ink-400 hover:bg-rose-50"><UIcon name="i-trash" /></button>',
      ),
    ).toBe(1)
  })
})

/**
 * The same rule, stated in CSS instead of a class list.
 *
 * The template scan was the whole guard, so a component could paint the exact
 * same paragraph by naming the token in `<style>` and ship green. It did: the
 * form-style disclaimer was fixed where it used the utility class and
 * re-introduced, verbatim, in the component that used scoped CSS.
 *
 * In CSS the structural question has a different answer than in the template.
 * There are no children to inspect, but a rule that sets `font-size` is sizing
 * glyphs — so its `color` is the colour of text.
 */
const styled = (css: string) => findViolations(`<template><p /></template><style scoped>${css}</style>`).length

describe('the contrast guard reads scoped CSS', () => {
  it('flags the tone on a rule that sizes text', () => {
    expect(styled('.disclaimer { font-size: 0.75rem; color: var(--color-ink-400, #9d9dad); }')).toBe(1)
  })

  it('leaves an icon rule that only sets a box', () => {
    // What the tone is for. No glyphs are sized here, so nothing is read.
    expect(styled('.row-arrow { height: 1rem; width: 1rem; color: var(--color-ink-400); }')).toBe(0)
  })

  it('leaves the tone used for a border or background', () => {
    expect(styled('.card { font-size: 0.75rem; border-color: var(--color-ink-400); }')).toBe(0)
  })

  it('finds it inside a media query', () => {
    expect(
      styled('@media (min-width: 40rem) { .note { font-size: 0.8125rem; color: var(--color-ink-400); } }'),
    ).toBe(1)
  })

  it('reports the selector and the line the colour is on', () => {
    const source = [
      '<template><p /></template>',
      '<style scoped>',
      '.note {',
      '  font-size: 0.75rem;',
      '  color: var(--color-ink-400);',
      '}',
      '</style>',
    ].join('\n')

    expect(findViolations(source, 'Note.vue')).toEqual([
      { file: 'Note.vue', line: 5, tag: '.note' },
    ])
  })
})
