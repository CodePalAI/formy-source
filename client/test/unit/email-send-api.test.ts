import { beforeEach, describe, expect, it, vi } from 'vitest'

const service = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: service }))

import { backofficeApi } from '~/api/backoffice'

beforeEach(() => service.post.mockReset().mockResolvedValue({ accepted: true }))

const data = { email: 'person@example.test' }
const calls: { label: string, path: string, payload: object, send: (options?: object) => Promise<unknown> }[] = [
  { label: 'campaign test', path: '/admin/email-broadcasts/campaign/test', payload: data, send: options => backofficeApi.testEmailBroadcast('campaign', data, options) },
  { label: 'template test', path: '/admin/email-templates/template/test', payload: data, send: options => backofficeApi.testEmailTemplate('template', data, options) },
  { label: 'message resend', path: '/admin/emails/message/resend', payload: {}, send: options => backofficeApi.resendEmail('message', options) },
  { label: 'campaign transition', path: '/admin/email-broadcasts/campaign/transition', payload: data, send: options => backofficeApi.transitionEmailBroadcast('campaign', data, options) },
  { label: 'named-user send', path: '/admin/users/12/send-email', payload: data, send: options => backofficeApi.sendUserEmail(12, data, options) },
]

describe('single-attempt email transport requests', () => {
  it.each(calls)('disables HTTP retries for $label while retaining request options', async ({ path, payload, send }) => {
    await send()
    expect(service.post).toHaveBeenLastCalledWith(path, payload, { retry: 0 })
    const signal = new AbortController().signal
    await send({ retry: 3, signal, timeout: 1000 })
    expect(service.post).toHaveBeenLastCalledWith(path, payload, { retry: 0, signal, timeout: 1000 })
  })
})
