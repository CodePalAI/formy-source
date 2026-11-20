import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const accessSource = readFileSync(resolve(__dirname, '../../lib/backoffice/access.js'), 'utf8')
const lookupPageSource = readFileSync(resolve(__dirname, '../../pages/admin/lookup.vue'), 'utf8')
const actionsSource = readFileSync(
  resolve(__dirname, '../../components/backoffice/lookup/LookupActions.vue'),
  'utf8',
)
const searchSource = readFileSync(
  resolve(__dirname, '../../components/backoffice/lookup/LookupSearch.vue'),
  'utf8',
)

describe('moderator landing experience', () => {
  it('redirects a moderator off an admin-only console route instead of dead-ending on 403', () => {
    expect(accessSource).toContain("export const MODERATOR_HOME = '/admin/lookup'")
    expect(accessSource).toMatch(/role === 'admin' && user\.moderator && to\.path !== MODERATOR_HOME/)
    // `runWithContext` is load-bearing, not decoration: the redirect runs after
    // an `await`, and a bare `navigateTo` there loses the Nuxt instance and
    // renders a 500 instead — the exact dead end this redirect exists to avoid.
    expect(accessSource).toContain(
      'return nuxtApp.runWithContext(() => navigateTo(MODERATOR_HOME, { replace: true }))',
    )
  })

  it('does not redirect an ordinary user, who still gets the error page', () => {
    // The redirect is conditional on the moderator flag; a plain user falls
    // through to `createError`.
    expect(accessSource).toMatch(/throw createError\(\{\s*\n\s*statusCode,/)
  })
})

describe('lookup UI derives visibility from capabilities', () => {
  it('never re-derives the role inline', () => {
    for (const source of [lookupPageSource, actionsSource, searchSource]) {
      expect(source).not.toMatch(/\buser\.admin\b\s*[?&|=]/)
      expect(source).not.toMatch(/authStore\.user\?\.admin/)
    }
    expect(lookupPageSource).toContain('backofficeCapabilities(authStore.user)')
  })

  it('hides admin-only deep links and support actions behind the capability', () => {
    expect(lookupPageSource).toContain(':can-open-form="capabilities.canFollowAdminLinks"')
    expect(lookupPageSource).toContain('v-if="capabilities.canRunSupportActions"')
    expect(lookupPageSource).toContain(':can-run-actions="capabilities.canRunSupportActions"')
  })

  it('refuses to open an admin account from the chooser', () => {
    // `fetch-user` rejects admin targets, so offering the row as clickable
    // would guarantee a failed request.
    expect(searchSource).toContain(':disabled="candidate.is_admin"')
    expect(searchSource).toContain('admin_not_openable')
  })
})

describe('privileged actions are safe', () => {
  it('routes every mutation through the confirmation dialog', () => {
    // A bare `adminApi.<verb>` call in the template would bypass the dialog.
    expect(actionsSource).toContain('@click="ask(')
    expect(actionsSource).not.toMatch(/@click="\s*adminApi\./)
    expect(actionsSource).toContain('<BackofficeLookupConfirm')
  })

  it('blocks a second submit while one is in flight', () => {
    expect(actionsSource).toContain('if (!action || pending.value) return')
    expect(actionsSource).toContain(':disabled="Boolean(pending)"')
  })

  it('never reports success for a failed request', () => {
    // The success toast and the dialog close both live after `await`, inside
    // `try`, so a rejection cannot reach them.
    expect(actionsSource).toMatch(/const response = await action\.request\(reason\)\s*\n\s*confirmOpen\.value = false/)
    expect(actionsSource).toContain('catch (error) {')
    expect(actionsSource).toContain('dialogError.value =')
  })

  it('requires a written reason for the destructive ones', () => {
    for (const key of ['block:', 'unblock:', 'disable_2fa:']) {
      const block = actionsSource.slice(actionsSource.indexOf(`  ${key}`))
      expect(block.slice(0, 700)).toContain('requireReason: true')
    }
  })

  it('states up front that unavailable billing actions cannot work', () => {
    expect(actionsSource).toContain('billing_actions_unavailable')
    expect(actionsSource).toContain('adminApi.applyDiscount')
    expect(actionsSource).toContain('confirm_apply_discount')
    expect(actionsSource).not.toContain('adminApi.extendTrial')
  })
})
