import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// A public copy button that changes its label when a copy succeeds also says
// so in a live region; otherwise a screen reader hears nothing. On the rental
// tools a failed copy is announced by its own role="alert" message. DevCode
// says nothing when a copy fails
// (docs/seo/decision-log/2026-11-13-blank-icons.md, "B7").

const clientRoot = resolve(__dirname, '../..')

const BUTTONS: Array<[path: string, words: string, region: string]> = [
  ['components/tools/RentalExtensionAppendix.vue', 'הנוסח הועתק', 'copyAnnouncement'],
  ['components/tools/RentalGuaranteeLetter.vue', 'הנוסח הועתק', 'copyAnnouncement'],
  ['components/pages/developers/DevCode.vue', 'Copied', 'announcement'],
]

describe('copy buttons announce a successful copy', () => {
  it.each(BUTTONS)('%s', (path, words, region) => {
    const source = readFileSync(resolve(clientRoot, path), 'utf8')
    // The visible label says the words when a copy succeeds.
    expect(source).toMatch(new RegExp(`\\{\\{ copied \\? '${words}' : '[^']+' \\}\\}`))
    // The region stays in the page, with text of its own apart from the label.
    expect(source).toContain(`<span class="sr-only" aria-live="polite">{{ ${region} }}</span>`)
    // A copy empties the region at once and fills it 150 ms later, in a later
    // task. test/nuxt/copy-button-announcements.spec.ts checks the order.
    expect(source).toMatch(new RegExp(
      `${region}\\.value = ''\\n[\\s\\S]*?setTimeout\\(\\(\\) => \\{ ${region}\\.value = '${words}' \\}, 150\\)`,
    ))
  })
})
