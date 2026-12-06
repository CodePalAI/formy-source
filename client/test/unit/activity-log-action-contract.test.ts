import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The activity log renders its sentences client-side from the action key the
 * API sends, which means the two sides hold half a contract each. Add an
 * action to `VISIBLE_ACTIONS` without a label and the customer sees a raw
 * `submission.completed` in their settings screen; the fallback keeps the row
 * visible on purpose, but it is still a bug and nothing else would catch it.
 *
 * Reading the PHP constant directly, rather than restating the list here,
 * is what makes this a contract test instead of a second copy to keep in sync.
 */
const CONTROLLER = readFileSync(
  resolve(__dirname, '../../../api/app/Http/Controllers/Audit/WorkspaceActivityLogController.php'),
  'utf-8',
)

function serverVisibleActions(): string[] {
  const block = CONTROLLER.split('public const VISIBLE_ACTIONS = [')[1]?.split('];')[0] ?? ''
  return [...block.matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((match) => match[1])
}

describe('activity log action contract', () => {
  it('reads a non-empty allowlist from the controller', () => {
    expect(serverVisibleActions().length).toBeGreaterThan(0)
  })

  it.each(['he', 'en'])('labels every server action in %s', (lang) => {
    const bundle = (lang === 'he' ? he : en) as Record<string, any>
    const actions = bundle.workspaces.settings.activity_log.actions

    for (const action of serverVisibleActions()) {
      expect(actions[action], `missing ${lang} label for "${action}"`).toBeTruthy()
    }
  })

  it.each(['he', 'en'])('labels every actor category in %s', (lang) => {
    const bundle = (lang === 'he' ? he : en) as Record<string, any>
    const actor = bundle.workspaces.settings.activity_log.actor

    // `member` is intentionally absent: that branch renders the name the API
    // sent rather than a translated category.
    for (const category of ['staff', 'respondent', 'system']) {
      expect(actor[category], `missing ${lang} label for actor "${category}"`).toBeTruthy()
    }
  })

  it('does not describe itself as a log of who viewed answers', () => {
    // The claim this feature exists to stop overstating. An activity log that
    // calls itself an access log is the copy that was removed from the
    // marketing site; it must not reappear inside the product.
    const note = he.workspaces.settings.activity_log.scope_note

    expect(note).toContain('אינו כולל את תוכן התגובות')
    expect(note).toContain('אינו מתעד צפייה בתגובות')
  })
})
