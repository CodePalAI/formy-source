import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createFetch } from 'ofetch'
import {
  BILLING_UPDATING_CODE,
  BILLING_UPDATING_DEFAULT_RETRY_AFTER_SECONDS,
  BILLING_UPDATING_TOAST_ID,
  billingUpdating,
  billingUpdatingToast,
} from '~/lib/billing-updating.js'
import { isApplicationGatewayRefusal } from '~/lib/sentry/apiFailure.js'
import { shouldRetryApiMutation } from '~/lib/api-retry.js'
import he from '~/i18n/lang/he.json'
import en from '~/i18n/lang/en.json'

/**
 * While a re-seal holds the entitlement write freeze, the API refuses billing
 * and entitlement writes with 503 `billing_updating` before changing anything
 * (api/app/Service/Plans/EntitlementWritesFrozen.php). The browser must tell
 * that apart from an outage, say billing is being updated, and offer a retry.
 */
const body = { code: BILLING_UPDATING_CODE, retry_after: 120, message: 'Billing is being updated.' }

async function fetchError(status: number, payload: string, contentType = 'application/json') {
  const fetch = createFetch({
    fetch: () => Promise.resolve(new Response(payload, { status, headers: { 'Content-Type': contentType } })),
  })
  return fetch('/subscription/change-plan', { method: 'POST', body: {}, retry: 0 }).catch((error) => error)
}

describe('billingUpdating', () => {
  it('is the code the API sends', () => {
    const exception = readFileSync(
      new URL('../../../api/app/Service/Plans/EntitlementWritesFrozen.php', import.meta.url),
      'utf8',
    )
    expect(exception).toContain(`'${BILLING_UPDATING_CODE}'`)
  })

  it('reads the refusal off a real ofetch rejection', async () => {
    const error = await fetchError(503, JSON.stringify(body))
    expect(billingUpdating(error)).toEqual({ retryAfter: 120 })
  })

  it('reads it off the shapes this app throws', () => {
    expect(billingUpdating({ statusCode: 503, data: body })).toEqual({ retryAfter: 120 })
    expect(billingUpdating({ response: { status: 503, _data: body } })).toEqual({ retryAfter: 120 })
    expect(billingUpdating({ statusCode: 503, data: JSON.stringify(body) })).toEqual({ retryAfter: 120 })
    expect(billingUpdating(new Error('wrapped', { cause: { statusCode: 503, data: body } }))).toEqual({ retryAfter: 120 })
  })

  it('takes a minute when the body names no wait', () => {
    for (const retryAfter of [undefined, null, 0, -5, 'soon']) {
      expect(billingUpdating({ statusCode: 503, data: { code: BILLING_UPDATING_CODE, retry_after: retryAfter } }))
        .toEqual({ retryAfter: BILLING_UPDATING_DEFAULT_RETRY_AFTER_SECONDS })
    }
    expect(billingUpdating({ statusCode: 503, data: { code: BILLING_UPDATING_CODE, retry_after: 44.2 } }))
      .toEqual({ retryAfter: 45 })
  })

  it('is nothing else: an outage, another 503 code, or the same code on another status', async () => {
    expect(billingUpdating(await fetchError(503, '<html>503</html>', 'text/html'))).toBeNull()
    expect(billingUpdating({ statusCode: 503, data: { code: 'maintenance', retry_after: 30 } })).toBeNull()
    expect(billingUpdating({ statusCode: 500, data: body })).toBeNull()
    expect(billingUpdating({ statusCode: 422, data: body })).toBeNull()
    expect(billingUpdating(null)).toBeNull()
    expect(billingUpdating('billing_updating')).toBeNull()
    expect(billingUpdating(new TypeError('Failed to fetch'))).toBeNull()
  })
})

describe('billingUpdatingToast', () => {
  const t = (key: string) => `t:${key}`

  it('is one calm toast, localized', () => {
    const toast = billingUpdatingToast({ t })
    expect(toast).toMatchObject({
      id: BILLING_UPDATING_TOAST_ID,
      color: 'info',
      title: 't:billing_updating.title',
      description: 't:billing_updating.description',
    })
    expect(toast.color).not.toBe('error')
    expect(toast).not.toHaveProperty('actions')
  })

  it('offers to try again when the caller can', () => {
    const retry = vi.fn()
    const toast = billingUpdatingToast({ t, retry })
    expect(toast.actions).toHaveLength(1)
    expect(toast.actions[0].label).toBe('t:billing_updating.retry')

    toast.actions[0].onClick()
    expect(retry).toHaveBeenCalledOnce()
  })

  it('has its copy in both languages', () => {
    for (const messages of [he, en] as Array<Record<string, any>>) {
      expect(messages.billing_updating.title).toBeTruthy()
      expect(messages.billing_updating.description).toBeTruthy()
      expect(messages.billing_updating.retry).toBeTruthy()
    }
    expect(he.billing_updating.title).toMatch(/[\u0590-\u05FF]/)
    expect(en.billing_updating.description).toMatch(/try again in a few minutes/i)
  })
})

describe('billing being updated is no outage', () => {
  it('is an application refusal, so the gateway report skips it', () => {
    expect(isApplicationGatewayRefusal(body)).toBe(true)
    expect(isApplicationGatewayRefusal({ code: 'billing_updated' })).toBe(false)
  })

  it('is not retried a second later by a mutation', () => {
    expect(shouldRetryApiMutation(0, { statusCode: 503, data: body })).toBe(false)
    expect(shouldRetryApiMutation(0, { statusCode: 503, data: '<html>503</html>' })).toBe(true)
  })

  it('is dropped by the Sentry client filter', () => {
    const config = readFileSync(new URL('../../sentry.client.config.ts', import.meta.url), 'utf8')
    expect(config).toContain('if (billingUpdating(hint?.originalException))')
  })
})
