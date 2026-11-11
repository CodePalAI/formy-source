import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Two authoring mistakes that a Vue compiler, ESLint and a type checker all
// accept happily, and that only a person using the app in the right language
// with the right input device would ever notice.
//
// Both were live in the upgrade modal's confirmation step -- a screen reached
// from the sidebar, billing settings, Pro tags, upgrade banners and form
// cleanings, i.e. the last thing between a user and paying us:
//
//   1. The back control was a bare <Icon> with @click. That renders a <span>:
//      not focusable, not activatable by keyboard, and with no accessible
//      name. Mouse users saw a working button; keyboard and screen-reader
//      users saw nothing at all.
//   2. Its chevron pointed left, and the "compare all plans" arrow pointed
//      right -- backwards in Hebrew, which is the default locale. Formy also
//      ships English, so neither direction can be hardcoded: back is right in
//      Hebrew and left in English. There is no global RTL icon-flip CSS, so
//      an authored direction is the rendered direction.
//
// These guards are cheap and repo-wide because the codebase is already clean
// on both counts.

const clientRoot = resolve(__dirname, '../..')

function vueFilesIn(...roots: string[]): string[] {
  const found: string[] = []

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.nuxt') continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.vue')) found.push(full)
    }
  }

  for (const root of roots) walk(resolve(clientRoot, root))

  return found
}

describe('interactive icon semantics', () => {
  it('has no click handler on a bare icon element', () => {
    // <Icon>/<UIcon> render a span. Attaching @click to one produces a control
    // that only a mouse can operate. Use UButton (or add role + tabindex + a
    // keydown handler) so it is focusable and has an accessible name.
    const offenders: string[] = []

    for (const file of vueFilesIn('components', 'pages')) {
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(/<(?:Icon|UIcon)\b[^>]*>/gs)) {
        const tag = match[0]
        if (/@click/.test(tag) && !/\brole=|\btabindex=/.test(tag)) {
          offenders.push(`${relative(clientRoot, file)}: ${tag.replace(/\s+/g, ' ')}`)
        }
      }
    }

    expect(offenders).toEqual([])
  })
})

describe('direction-aware navigation icons', () => {
  it('keeps back helpers leading and forward helpers trailing across the site', () => {
    const offenders: string[] = []
    for (const file of vueFilesIn('components', 'pages')) {
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(/<UButton\b[^>]*>/gs)) {
        const tag = match[0]
        if (!/\blabel=/.test(tag) && /\/>$/.test(tag)) continue
        const trailingBack = /:trailing-icon="(?:back|previous|leave)\w*Icon"/.test(tag)
        const leadingForward = /:(?:icon|leading-icon)="(?:forward|next)\w*Icon"/.test(tag)
          && !/\btrailing(?:\s|\/?>)/.test(tag)
        if (trailingBack || leadingForward) {
          offenders.push(`${relative(clientRoot, file)}: ${tag.replace(/\s+/g, ' ')}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  const modal = readFileSync(
    resolve(clientRoot, 'components/pages/pricing/SubscriptionModal.vue'),
    'utf8',
  )

  it('resolves the upgrade modal back and forward icons from the active direction', () => {
    expect(modal).toMatch(/backChevronIcon\s*=\s*computed\(\(\)\s*=>\s*isRtl\.value\s*\?/)
    expect(modal).toMatch(/forwardArrowIcon\s*=\s*computed\(\(\)\s*=>\s*isRtl\.value\s*\?/)
    expect(modal).toMatch(/useAppDirection\(\)/)
  })

  it('points back to the right and forward to the left under RTL', () => {
    // Pinning the RTL branch specifically: a mirrored pair is still wrong if
    // both sides are swapped, and Hebrew is what nearly every user sees.
    const back = modal.match(/backChevronIcon\s*=\s*computed\(\(\)\s*=>\s*isRtl\.value\s*\?\s*'([^']+)'\s*:\s*'([^']+)'/)
    const forward = modal.match(/forwardArrowIcon\s*=\s*computed\(\(\)\s*=>\s*isRtl\.value\s*\?\s*'([^']+)'\s*:\s*'([^']+)'/)

    expect(back?.[1]).toContain('chevron-right')
    expect(back?.[2]).toContain('chevron-left')
    expect(forward?.[1]).toContain('arrow-small-left')
    expect(forward?.[2]).toContain('arrow-small-right')
  })

  it('gives the back control an accessible name', () => {
    expect(modal).toMatch(/:aria-label="t\('pricing\.subscription\.back'\)"/)
  })
})
