// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { clearNuxtState } from '#app'

enableAutoUnmount(afterEach)

/**
 * The allowance counter is shared by every surface that spends AI: the form
 * chat, build-with-AI and add-a-field. What matters is that they agree, that a
 * failure never stops a surface opening, and that "unknown" is never mistaken
 * for "you have none left" — that mistake would lock an unlimited tier out of
 * its own feature the moment a request failed.
 */

const usage = vi.fn()

vi.mock('~/api/forms', () => ({
  formsApi: { ai: { usage: (...args: unknown[]) => usage(...args) } },
}))

import { useAiQuota } from '~/composables/forms/useAiQuota'

function mountQuota() {
  return mount(defineComponent({
    setup: () => useAiQuota(),
    render: () => h('div'),
  }))
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

beforeEach(() => {
  clearNuxtState(['ai-generation-quota', 'ai-generation-quota-loading', 'ai-generation-quota-loaded'])
  usage.mockReset()
  usage.mockResolvedValue({ ai_usage: { used: 3, limit: 30, remaining: 27 } })
})

describe('useAiQuota', () => {
  it('reads the allowance and reports what is left', async () => {
    const quota = mountQuota().vm

    await quota.refresh()

    expect(quota.remaining).toBe(27)
    expect(quota.isExhausted).toBe(false)
    expect(quota.hasLoaded).toBe(true)
  })

  it('shares one reading across surfaces instead of asking twice', async () => {
    // Two AI controls can be on screen at once; each opening should not cost
    // its own request.
    const first = mountQuota().vm
    const second = mountQuota().vm

    await Promise.all([first.refresh(), second.refresh()])

    expect(usage).toHaveBeenCalledTimes(1)
    expect(second.remaining).toBe(27)
  })

  it('treats a spent allowance as exhausted', async () => {
    usage.mockResolvedValue({ ai_usage: { used: 30, limit: 30, remaining: 0 } })
    const quota = mountQuota().vm

    await quota.refresh()

    expect(quota.isExhausted).toBe(true)
  })

  it('never reports exhausted for an allowance it does not know', async () => {
    // `null` is an unlimited tier, a self-hosted install, or a failed read.
    // Blocking on it would lock people out of a feature they do have.
    usage.mockResolvedValue({ ai_usage: null })
    const quota = mountQuota().vm

    await quota.refresh()

    expect(quota.remaining).toBeNull()
    expect(quota.isExhausted).toBe(false)
  })

  it('stays quiet when the reading fails rather than blocking the surface', async () => {
    usage.mockRejectedValue(new Error('offline'))
    const quota = mountQuota().vm

    await expect(quota.refresh()).resolves.toBeNull()
    expect(quota.isExhausted).toBe(false)
  })

  it('adopts the post-charge figure an AI response reported', async () => {
    // Every AI response carries the allowance after its own charge, so the
    // counter stays live without another round trip.
    const quota = mountQuota().vm

    quota.apply({ used: 29, limit: 30, remaining: 1 })

    expect(quota.remaining).toBe(1)
    expect(usage).not.toHaveBeenCalled()
  })

  it('ignores a response that carried no allowance', async () => {
    // An unmetered install reports nothing; that must not blank a figure the
    // client already has.
    const quota = mountQuota().vm
    quota.apply({ used: 29, limit: 30, remaining: 1 })

    quota.apply(null)
    quota.apply({})

    expect(quota.remaining).toBe(1)
  })
})

/**
 * A read issued before a charge can resolve after it.
 *
 * The chat modal fires `refresh()` on open and the user can send immediately;
 * `POST /forms/ai/chat` returns as soon as the job is dispatched, so it
 * routinely beats a slow `GET /forms/ai/usage`. The stale read had no idea a
 * charge had happened and put the pre-charge figure back — the counter then
 * said the message was free, and on the last message of an allowance it said
 * one was still available when the next send would be refused.
 */
describe('useAiQuota ordering', () => {
  it('shares a fresh refund read after a charge invalidates the pending modal-open read', async () => {
    const openingResponse = deferred<unknown>()
    const refundResponse = deferred<unknown>()
    usage.mockReturnValueOnce(openingResponse.promise).mockReturnValueOnce(refundResponse.promise)
    const first = mountQuota().vm
    const second = mountQuota().vm
    const opening = first.refresh()
    expect(second.refresh()).toBe(opening)
    await Promise.resolve()

    first.apply({ used: 30, limit: 30, remaining: 0 })
    const refund = second.refresh()
    expect(first.refresh()).toBe(refund)
    expect(refund).not.toBe(opening)
    await Promise.resolve()
    expect(usage).toHaveBeenCalledTimes(2)

    openingResponse.resolve({ ai_usage: { used: 29, limit: 30, remaining: 1 } })
    await opening
    expect(first.remaining).toBe(0)
    expect(first.refresh()).toBe(refund)
    expect(usage).toHaveBeenCalledTimes(2)

    refundResponse.resolve({ ai_usage: { used: 29, limit: 30, remaining: 1 } })
    await refund
    expect(first.remaining).toBe(1)
    expect(second.remaining).toBe(1)
    expect(first.isExhausted).toBe(false)
  })

  it('does not overwrite a refunded allowance when the invalidated read settles last', async () => {
    const openingResponse = deferred<unknown>()
    const refundResponse = deferred<unknown>()
    usage.mockReturnValueOnce(openingResponse.promise).mockReturnValueOnce(refundResponse.promise)
    const quota = mountQuota().vm
    const opening = quota.refresh()
    await Promise.resolve()
    quota.apply({ used: 30, limit: 30, remaining: 0 })
    const refund = quota.refresh()

    refundResponse.resolve({ ai_usage: { used: 29, limit: 30, remaining: 1 } })
    await refund
    openingResponse.resolve({ ai_usage: { used: 25, limit: 30, remaining: 5 } })
    await opening

    expect(quota.remaining).toBe(1)
    expect(quota.isExhausted).toBe(false)
    expect(usage).toHaveBeenCalledTimes(2)
  })

  it('does not let a replacement read overwrite a subsequent charge', async () => {
    const openingResponse = deferred<unknown>()
    const refundResponse = deferred<unknown>()
    usage.mockReturnValueOnce(openingResponse.promise).mockReturnValueOnce(refundResponse.promise)
    const quota = mountQuota().vm
    const opening = quota.refresh()
    await Promise.resolve()
    quota.apply({ used: 29, limit: 30, remaining: 1 })
    const refund = quota.refresh()
    await Promise.resolve()
    quota.apply({ used: 30, limit: 30, remaining: 0 })

    refundResponse.resolve({ ai_usage: { used: 28, limit: 30, remaining: 2 } })
    openingResponse.resolve({ ai_usage: { used: 27, limit: 30, remaining: 3 } })
    await Promise.all([opening, refund])

    expect(quota.remaining).toBe(0)
    expect(quota.isExhausted).toBe(true)
  })

  it('keeps failed reads non-blocking without losing the fresh read or its next retry', async () => {
    const openingResponse = deferred<unknown>()
    const refundResponse = deferred<unknown>()
    usage.mockReturnValueOnce(openingResponse.promise).mockReturnValueOnce(refundResponse.promise)
    const quota = mountQuota().vm
    const opening = quota.refresh()
    await Promise.resolve()
    quota.apply({ used: 30, limit: 30, remaining: 0 })
    const refund = quota.refresh()

    openingResponse.reject(new Error('old read offline'))
    await expect(opening).resolves.toMatchObject({ remaining: 0 })
    expect(quota.refresh()).toBe(refund)
    expect(usage).toHaveBeenCalledTimes(2)

    refundResponse.reject(new Error('refund read offline'))
    await expect(refund).resolves.toMatchObject({ remaining: 0 })
    expect(quota.isExhausted).toBe(true)

    usage.mockResolvedValueOnce({ ai_usage: { used: 29, limit: 30, remaining: 1 } })
    await quota.refresh()
    expect(usage).toHaveBeenCalledTimes(3)
    expect(quota.remaining).toBe(1)
    expect(quota.isExhausted).toBe(false)
  })

  it('keeps synchronous read failures quiet and permits a later refresh', async () => {
    usage.mockImplementationOnce(() => { throw new Error('offline') })
    const quota = mountQuota().vm
    quota.apply({ used: 30, limit: 30, remaining: 0 })

    await expect(quota.refresh()).resolves.toMatchObject({ remaining: 0 })
    await quota.refresh()

    expect(usage).toHaveBeenCalledTimes(2)
    expect(quota.remaining).toBe(27)
  })

  it('does not let a read that started before a charge undo it', async () => {
    let settleRead: (value: unknown) => void = () => {}
    usage.mockReturnValueOnce(new Promise((resolve) => { settleRead = resolve }))

    const quota = mountQuota().vm
    const reading = quota.refresh()

    // The charge lands while the read is still in flight.
    quota.apply({ used: 30, limit: 30, remaining: 0 })
    expect(quota.remaining).toBe(0)

    // The read answers with what the server knew before the charge.
    settleRead({ ai_usage: { used: 29, limit: 30, remaining: 1 } })
    await reading

    expect(quota.remaining).toBe(0)
    expect(quota.isExhausted).toBe(true)
  })

  it('still adopts a read that started after the last charge', async () => {
    const quota = mountQuota().vm

    quota.apply({ used: 29, limit: 30, remaining: 1 })
    usage.mockResolvedValueOnce({ ai_usage: { used: 28, limit: 30, remaining: 2 } })
    await quota.refresh()

    // Nothing was charged during the read, so the server is the better source —
    // this is the path that makes a server-side refund visible.
    expect(quota.remaining).toBe(2)
  })
})
