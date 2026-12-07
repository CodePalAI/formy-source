import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, effectScope } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { useBackofficeEmailTemplateMutations, useBackofficeEmailBroadcastMutations, useBackofficeEmailResend, useBackofficeUserEmailMutations } from '../../composables/query/useBackoffice.js'
import { backofficeApi } from '../../api/backoffice.js'

vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))
vi.mock('~/api/backoffice', () => ({
  backofficeApi: {
    createEmailTemplate: vi.fn().mockResolvedValue({ uuid: 'template' }),
    updateEmailTemplate: vi.fn().mockResolvedValue({ uuid: 'template' }),
    updateEmailTemplateStatus: vi.fn().mockResolvedValue({ uuid: 'template' }),
    deleteEmailTemplate: vi.fn().mockResolvedValue({}),
    rollbackEmailTemplate: vi.fn().mockResolvedValue({ uuid: 'template' }),
    testEmailTemplate: vi.fn().mockResolvedValue({ sent: true }),
    testEmailBroadcast: vi.fn().mockResolvedValue({ sent: true }),
    transitionEmailBroadcast: vi.fn().mockResolvedValue({ uuid: 'broadcast' }),
    resendEmail: vi.fn().mockResolvedValue({ sent: true }),
    sendUserEmail: vi.fn().mockResolvedValue({ sent: true }),
  },
}))

const cleanups: (() => void)[] = []

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: 1, retryDelay: 0 } } })
  const app = createApp({})
  app.use(VueQueryPlugin, { queryClient: client })
  const scope = effectScope()
  const hooks = app.runWithContext(() => scope.run(() => ({
    templates: useBackofficeEmailTemplateMutations(),
    broadcasts: useBackofficeEmailBroadcastMutations(),
    resend: useBackofficeEmailResend(),
    users: useBackofficeUserEmailMutations(),
  })))!
  for (const name of ['email-templates', 'email-template-options', 'email-automation-options', 'email-broadcast-options', 'emails', 'emails-summary']) {
    client.setQueryData(['backoffice', name], { cached: true })
  }
  cleanups.push(() => { scope.stop(); client.unmount(); client.clear() })
  return { ...hooks, client }
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => { cleanups.splice(0).forEach(cleanup => cleanup()) })

describe('email catalogue cache coherence', () => {
  it.each(['create', 'update', 'status', 'remove', 'rollback'])('refreshes both dynamic pickers after a template %s', async (operation) => {
    const { client, templates } = setup()
    const actions = {
      create: () => templates.create.mutateAsync({ name: 'New' }),
      update: () => templates.update.mutateAsync({ uuid: 'template', name: 'Renamed' }),
      status: () => templates.updateStatus.mutateAsync({ uuid: 'template', status: 'active' }),
      remove: () => templates.remove.mutateAsync('template'),
      rollback: () => templates.rollback.mutateAsync({ uuid: 'template', version: 1 }),
    }
    await actions[operation as keyof typeof actions]()
    for (const name of ['email-templates', 'email-automation-options', 'email-broadcast-options']) {
      expect(client.getQueryState(['backoffice', name])?.isInvalidated, name).toBe(true)
    }
    expect(client.getQueryState(['backoffice', 'email-template-options'])?.isInvalidated).toBe(false)
  })

  describe('single-attempt email mutations', () => {
    it.each(['broadcast', 'template', 'transition', 'resend', 'user'] as const)('never inherits automatic mutation retries for a %s send', async kind => {
      const { broadcasts, templates, resend, users } = setup()
      const actions = {
        broadcast: { api: backofficeApi.testEmailBroadcast, run: () => broadcasts.sendTest.mutateAsync({ uuid: 'broadcast', email: 'person@example.test' }) },
        template: { api: backofficeApi.testEmailTemplate, run: () => templates.sendTest.mutateAsync({ uuid: 'template', email: 'person@example.test', locale: 'he' }) },
        transition: { api: backofficeApi.transitionEmailBroadcast, run: () => broadcasts.transition.mutateAsync({ uuid: 'broadcast', action: 'send', reviewFingerprint: 'a'.repeat(64) }) },
        resend: { api: backofficeApi.resendEmail, run: () => resend.mutateAsync('message') },
        user: { api: backofficeApi.sendUserEmail, run: () => users.send.mutateAsync({ userId: 12, template_key: 'example' }) },
      }
      const action = actions[kind]
      const failure = { status: 503, message: 'Unknown result after dispatch' }
      vi.mocked(action.api).mockRejectedValueOnce(failure)
      await expect(action.run()).rejects.toBe(failure)
      expect(action.api).toHaveBeenCalledTimes(1)
    })
  })

  it('refreshes the ledger after test sends from either editor', async () => {
    const { client, templates, broadcasts } = setup()
    for (const send of [
      () => templates.sendTest.mutateAsync({ uuid: 'template', email: 'e2e@example.test', locale: 'he' }),
      () => broadcasts.sendTest.mutateAsync({ uuid: 'broadcast', email: 'e2e@example.test' }),
    ]) {
      client.setQueryData(['backoffice', 'emails'], { cached: true })
      client.setQueryData(['backoffice', 'emails-summary'], { cached: true })
      await send()
      expect(client.getQueryState(['backoffice', 'emails'])?.isInvalidated).toBe(true)
      expect(client.getQueryState(['backoffice', 'emails-summary'])?.isInvalidated).toBe(true)
    }
  })

  it('passes the exact reviewed fingerprint and schedule, then refreshes campaign and delivery reads', async () => {
    const { client, broadcasts } = setup()
    client.setQueryData(['backoffice', 'email-broadcast', 'broadcast'], {})
    client.setQueryData(['backoffice', 'email-broadcast-recipients', 'broadcast'], {})
    const fingerprint = 'a'.repeat(64)
    await broadcasts.transition.mutateAsync({
      uuid: 'broadcast', action: 'schedule', reviewFingerprint: fingerprint, scheduledAt: '2099-05-01T08:00:00.000Z',
    })
    expect(backofficeApi.transitionEmailBroadcast).toHaveBeenCalledWith('broadcast', {
      action: 'schedule', review_fingerprint: fingerprint, scheduled_at: '2099-05-01T08:00:00.000Z',
    })
    expect(client.getQueryState(['backoffice', 'email-broadcast', 'broadcast'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['backoffice', 'email-broadcast-recipients', 'broadcast'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['backoffice', 'emails'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['backoffice', 'emails-summary'])?.isInvalidated).toBe(true)
  })
})
