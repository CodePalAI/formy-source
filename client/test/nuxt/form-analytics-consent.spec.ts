// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import {
  buildTrackingConsent,
  trackingConsentStorageKey,
} from '../../lib/privacy/form-tracking-consent.js'

const embedded = { value: false }
const headConfigs: Array<{ value: unknown }> = []

mockNuxtImport('useIsIframe', () => () => embedded.value)
mockNuxtImport('useHead', () => (config: { value: unknown }) => {
  headConfigs.push(config)
})

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import FormAnalyticsScript from '../../components/open/forms/FormAnalyticsScript.vue'

const FORM = {
  id: 42,
  slug: 'intake',
  analytics: { provider: 'meta_pixel', tracking_id: '1234567890' },
}

function injectedScripts() {
  const latest = headConfigs.at(-1)
  return (latest?.value as { script?: unknown[] } | undefined)?.script ?? []
}

function mountScript(form: unknown = FORM) {
  return mount(FormAnalyticsScript, {
    props: { form },
    global: {
      mocks: { $t: (key: string) => key },
    },
  })
}

beforeEach(() => {
  embedded.value = false
  headConfigs.length = 0
  window.localStorage.clear()
})

describe('a form owner\'s tracking scripts', () => {
  it('does not load until the respondent has answered', async () => {
    const wrapper = mountScript()
    await nextTick()

    expect(injectedScripts()).toEqual([])
    expect(wrapper.find('[data-testid="form-tracking-consent"]').exists()).toBe(true)
    // The bar is fixed over the page, so the form must reserve room for it or
    // the submit button ends up underneath it at the bottom of the scroll.
    expect(document.body.classList.contains('has-form-tracking-consent')).toBe(true)
  })

  it('loads after the respondent agrees, and remembers the answer', async () => {
    const wrapper = mountScript()
    await nextTick()

    await wrapper.find('[data-testid="form-tracking-consent-accept"]').trigger('click')
    await nextTick()

    expect(injectedScripts()).toHaveLength(1)
    expect(wrapper.find('[data-testid="form-tracking-consent"]').exists()).toBe(false)
    expect(document.body.classList.contains('has-form-tracking-consent')).toBe(false)

    const stored = window.localStorage.getItem(trackingConsentStorageKey(FORM.id)!)
    expect(JSON.parse(stored!)).toMatchObject({ form_id: '42', granted: true })
  })

  it('stays away for good once the respondent declines', async () => {
    const wrapper = mountScript()
    await nextTick()

    await wrapper.find('[data-testid="form-tracking-consent-decline"]').trigger('click')
    await nextTick()

    expect(injectedScripts()).toEqual([])
    expect(wrapper.find('[data-testid="form-tracking-consent"]').exists()).toBe(false)

    // And a decline is not re-asked on the next visit.
    const revisit = mountScript()
    await nextTick()
    expect(injectedScripts()).toEqual([])
    expect(revisit.find('[data-testid="form-tracking-consent"]').exists()).toBe(false)
  })

  it('does not report a submission the respondent never agreed to', async () => {
    const wrapper = mountScript()
    await nextTick()

    const fbq = vi.fn()
    vi.stubGlobal('fbq', fbq)

    wrapper.vm.trackFormSubmit()
    expect(fbq).not.toHaveBeenCalled()

    await wrapper.find('[data-testid="form-tracking-consent-accept"]').trigger('click')
    await nextTick()
    wrapper.vm.trackFormSubmit()
    expect(fbq).toHaveBeenCalledWith('track', 'Lead')

    vi.unstubAllGlobals()
  })

  it('never asks or tracks inside an embed, where the surrounding page is not ours', async () => {
    embedded.value = true
    window.localStorage.setItem(
      trackingConsentStorageKey(FORM.id)!,
      JSON.stringify(buildTrackingConsent(FORM.id, true)),
    )

    const wrapper = mountScript()
    await nextTick()

    expect(injectedScripts()).toEqual([])
    expect(wrapper.find('[data-testid="form-tracking-consent"]').exists()).toBe(false)
  })

  it('ignores a provider it has no prompt for', async () => {
    const wrapper = mountScript({
      ...FORM,
      analytics: { provider: 'hotjar', tracking_id: '999' },
    })
    await nextTick()

    expect(injectedScripts()).toEqual([])
    expect(wrapper.find('[data-testid="form-tracking-consent"]').exists()).toBe(false)
  })
})
