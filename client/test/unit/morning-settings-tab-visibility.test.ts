import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Reaching Morning revocation while Morning is unavailable.
 *
 * `MorningConnectionController::destroy` is the only writer of `revoked`
 * anywhere in the codebase, and it is deliberately ungated: a customer whose
 * plan lapsed, or whose deployment flipped the kill switch during an incident,
 * must still be able to retire their own accounting credentials. The workspace
 * settings tab is the only route to that endpoint in the product, so gating the
 * tab on the same flag would have closed the door the server left open.
 *
 * These assertions are made against the file source rather than a render
 * because the tab lives inside `SettingsModal`'s slot machinery; what matters
 * is the condition, and a source assertion cannot be satisfied by a stub.
 */
const modalPath = resolve(
  __dirname,
  '../../components/workspaces/settings/Modal.vue'
)
const morningPath = resolve(
  __dirname,
  '../../components/workspaces/settings/Morning.vue'
)

const modalSource = readFileSync(modalPath, 'utf8')
const morningSource = readFileSync(morningPath, 'utf8')
const cardSource = readFileSync(
  resolve(__dirname, '../../components/morning/MorningConnectionCard.vue'),
  'utf8'
)

describe('Morning workspace settings tab visibility', () => {
  it('does not gate the tab on the kill switch alone', () => {
    const tab = modalSource.slice(
      modalSource.indexOf('id="morning"') - 400,
      modalSource.indexOf('id="morning"')
    )

    expect(tab).toContain('workspace.is_admin')
    expect(tab).toContain('showMorningTab')
    expect(tab).not.toContain('&& morningEnabled')
  })

  it('reveals the tab when the workspace still holds connections', () => {
    expect(modalSource).toMatch(
      /showMorningTab\s*=\s*computed\([\s\S]{0,400}?workspace\.value\?\.has_morning_connections === true/
    )
  })

  it('reveals the tab to a workspace the server says Morning is available to', () => {
    // An account feature flag can open Morning for one customer while the
    // deployment switch stays off. `morning_available` is the server's own
    // verdict across all of its gates, including that override. Without it a
    // flagged customer has no route to connect: the global flag says off, and
    // `has_morning_connections` cannot become true until they have connected —
    // which is the very thing the tab exists to let them do.
    expect(modalSource).toContain('workspace.value?.morning_available === true')
  })

  it('reveals the plan-only preview even when the cached global flag is off', () => {
    expect(modalSource).toMatch(
      /showMorningTab\s*=\s*computed\([\s\S]{0,400}?\|\|\s*workspace\.value\?\.morning_plan_required === true/
    )
  })

  it('keeps the tab admin-only', () => {
    // `has_morning_connections` is admin-only on the server too, so a member
    // never sees the flag; this pins the client half of that.
    const tabCondition = modalSource
      .split('id="morning"')[0]
      .split('<SettingsModalPage')
      .pop() as string

    expect(tabCondition).toContain('workspace.is_admin')
  })

  it('keeps unavailable deployment setup separate from paid-feature discovery', () => {
    expect(morningSource).toContain('v-if="!canManage"')
    expect(morningSource).toContain('v-if="deploymentAllowsSetup && !creating')
    expect(morningSource).toContain(':disabled="managementUnavailable"')
    expect(morningSource).toContain(
      "const morningEnabled = useFeatureFlagRef('integrations.morning', false)"
    )
  })

  it('mirrors both halves of the server gate, not just the kill switch', () => {
    // `MorningAvailability::assertAvailable` throws on the deployment switch,
    // the allowlist, *and* a lapsed plan feature. A client that only mirrored
    // the switch left test and rotate live for a downgraded workspace, where
    // they fail on click with no explanation.
    // The server's own answer covers all three conditions, including the
    // per-workspace allowlist that no install-wide feature flag can express.
    expect(morningSource).toContain('workspace.value?.morning_available')
    expect(morningSource).toContain("usePlanFeatureGate('morning_integration')")
    expect(morningSource).toContain('morningEnabled.value && hasMorningFeature.value')

    // Everything a card offers that exercises the connection — check again,
    // the sample document, renaming — follows the server's whole answer.
    expect(morningSource).toContain(':can-manage="canManage"')
    const recheck = cardSource.indexOf("emit('recheck', connection)")
    expect(cardSource.slice(cardSource.lastIndexOf('<template v-if', recheck), recheck)).toContain('canManage')
    expect(cardSource).toMatch(/<MorningSampleLink\s+v-if="connection\.status === 'verified' && canManage"/)
    expect(cardSource).toContain('v-if="canManage && !renaming"')

    // And the connect card itself only opens for a workspace that may connect.
    expect(morningSource).toMatch(/showConnectFlow = computed\(\(\) => loaded\.value && canManage\.value/)
  })

  it('names the actual reason, and never sells an upgrade that cannot help', () => {
    // `assertAvailable` throws PlanLimitException for a lapsed plan and
    // MorningUnavailableException for the switch and the allowlist —
    // "deliberately not an upsell: there is nothing the customer can buy to
    // change it". A two-way message told an allowlist-excluded workspace its
    // plan was at fault, which is the one remedy that costs money and cannot
    // work. The reason must have as many branches as `canManage` has inputs.
    expect(morningSource).toContain("if (!morningEnabled.value) return 'deployment'")
    expect(morningSource).toContain("if (planLocked.value) return 'plan'")
    expect(morningSource).toContain("availabilityDenial.value === 'unavailable' || hasMorningFeature.value")
    expect(morningSource).toContain("availabilityDenial.value === 'plan'")
    expect(morningSource).toContain("return 'unknown'")

    const messages = morningSource.slice(
      morningSource.indexOf('const unavailableMessage'),
      morningSource.indexOf('function load')
    )
    for (const key of ['deployment:', 'plan:', 'pilot:', 'unknown:']) {
      expect(messages).toContain(key)
    }

    // The pilot branch must not point at the billing page.
    const pilot = messages.slice(messages.indexOf('pilot:'), messages.indexOf('}[unavailableReason'))
    expect(pilot).toContain('שדרוג מסלול לא ישנה את זה')
    expect(pilot).not.toContain('המסלול הנוכחי לא כולל')
  })

  it('does not report an error when the list is empty because Morning is off', () => {
    // The listing endpoint gates only when nothing is stored, so revoking the
    // last key makes the follow-up reload 404. Reporting that as a failure put
    // a false error toast on the last step of the disconnect flow.
    expect(morningSource).toContain('isEmptyBecauseUnavailable(error)')
    expect(morningSource).toContain("type === 'integration_unavailable'")
    expect(morningSource).toContain("type === 'plan_limit'")
  })

  it('still exposes disconnect regardless of the flag', () => {
    // Disconnecting answers only to being an admin — never to the switch, the
    // plan or the allowlist.
    expect(morningSource).toContain(':can-disconnect="isAdmin"')
    expect(morningSource).toContain('@disconnect="disconnect(connection)"')

    const clickIndex = cardSource.indexOf("emit('disconnect', connection)")
    const buttonBlock = cardSource.slice(
      cardSource.lastIndexOf('<UButton', clickIndex),
      clickIndex
    )

    expect(buttonBlock).toContain('canDisconnect')
    expect(buttonBlock).not.toContain('canManage')
    expect(buttonBlock).not.toContain('morningEnabled')
  })
})
