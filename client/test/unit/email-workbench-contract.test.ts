import { describe, expect, it, vi } from 'vitest'
import { computed, ref, type ComputedRef } from 'vue'
import { readEmailLedger, readEmailMessage, readEmailSummary } from '../../lib/backoffice/email-workbench.js'

type CapturedQuery = {
  queryKey: ComputedRef<unknown[]>
  queryFn: (context: { signal?: AbortSignal }) => Promise<unknown>
  placeholderData?: unknown
}

const { api, requests } = vi.hoisted(() => ({
  api: { emails: vi.fn(), emailsSummary: vi.fn(), email: vi.fn() },
  requests: [] as CapturedQuery[],
}))
vi.mock('~/api/backoffice', () => ({ backofficeApi: api }))
vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))
vi.mock('@tanstack/vue-query', () => ({
  useQuery: (options: CapturedQuery) => { requests.push(options); return options },
  useMutation: vi.fn(),
  useQueryClient: vi.fn(),
  keepPreviousData: (data: unknown) => data,
}))

import { useBackofficeEmail, useBackofficeEmails, useBackofficeEmailSummary } from '../../composables/query/useBackoffice.js'

describe('email workbench read contracts', () => {
  it('keeps an empty, successfully read log distinct from a malformed success', () => {
    const empty = { data: [], meta: { total: 0 } }
    expect(readEmailLedger(empty)).toBe(empty)
    for (const value of [null, {}, { data: [] }, { data: [], meta: { total: -1 } }]) {
      expect(() => readEmailLedger(value)).toThrow()
    }
  })

  it('rejects the wrong record before exposing resend controls', () => {
    const message = { uuid: 'one', to_email: 'person@example.test', status: 'sent', events: [], resend: { can: true } }
    expect(readEmailMessage(message, 'one')).toBe(message)
    expect(() => readEmailMessage(message, 'two')).toThrow()
    expect(() => readEmailMessage({ ...message, events: undefined }, 'one')).toThrow()
  })

  it('does not replace missing summary data with healthy zeroes', () => {
    expect(() => readEmailSummary({})).toThrow()
    const summary = { counts: {}, rates: {}, engagement: {}, top_templates: [] }
    expect(readEmailSummary(summary)).toBe(summary)
  })

  it('makes log requests cancellable and keeps their key tied to the applied filter', async () => {
    api.emails.mockResolvedValue({ data: [], meta: { total: 0 } })
    const filters = ref({ q: 'example', status: 'failed' })
    useBackofficeEmails(filters)
    const request = requests.at(-1)!
    const signal = new AbortController().signal
    await request.queryFn({ signal })
    expect(api.emails).toHaveBeenCalledWith(filters.value, { signal })
    expect(request.queryKey.value).toEqual(['backoffice', 'emails', filters.value])
    filters.value.status = 'delivered'
    expect(request.queryKey.value).toEqual(['backoffice', 'emails', { q: 'example', status: 'delivered' }])
  })

  it('never presents a previous window summary under a new window label', async () => {
    const days = ref(7)
    const summary = { counts: {}, rates: {}, engagement: {}, top_templates: [] }
    api.emailsSummary.mockResolvedValue(summary)
    useBackofficeEmailSummary(computed(() => ({ days: days.value, category: 'all' })))
    const request = requests.at(-1)!
    expect(request.placeholderData).toBeUndefined()
    days.value = 30
    const signal = new AbortController().signal
    expect(await request.queryFn({ signal })).toBe(summary)
    expect(api.emailsSummary).toHaveBeenCalledWith({ days: 30, category: 'all' }, { signal })
  })

  it('binds response identity to the request that was actually sent', async () => {
    let resolve!: (value: unknown) => void
    api.email.mockReturnValue(new Promise(yes => { resolve = yes }))
    const uuid = ref('one')
    useBackofficeEmail(uuid)
    const request = requests.at(-1)!
    const pending = request.queryFn({ signal: undefined })
    uuid.value = 'two'
    const message = { uuid: 'one', to_email: 'person@example.test', status: 'sent', events: [] }
    resolve(message)
    expect(await pending).toBe(message)
    expect(request.queryKey.value).toEqual(['backoffice', 'email', 'two'])
  })
})
