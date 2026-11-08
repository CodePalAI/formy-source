// @vitest-environment nuxt
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import FormAutomationReference from '~/components/pages/forms/show/FormAutomationReference.vue'

/**
 * The reference screen for wiring an external system to one form.
 *
 * It exists because of a conversation that failed. An owner spent four paid
 * messages asking how to push a package name and a price into a contract form
 * from their CRM. Every capability they needed already shipped; none of it was
 * anywhere they looked. They wrote, accurately:
 *
 *   "עברתי על כל הגדרות השדה ואין בממשק Slug, Field ID, Key או Parameter."
 *
 * These assertions pin the three things whose absence made that true: the ids
 * in one list, a link built from this form rather than a placeholder, and the
 * call that starts a signed document.
 */

let copied = ''

const translate = (key: string) => key

// Auto-imports Nuxt resolves at compile time, so they are mocked at the module
// level rather than stubbed as globals.
vi.mock('@vueuse/core', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useClipboard: () => ({ copy: (value: string) => { copied = value }, copied: { value: false } }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: () => {} }),
}))

const form = {
  id: 42,
  slug: 'ayshvr-htqshrvt',
  definition_revision: 7,
  properties: [
    { id: 'aaaa-1111', name: 'שם העסק', type: 'text' },
    { id: 'bbbb-2222', name: 'חבילת השירות שנרכשה', type: 'text' },
    { id: 'cccc-3333', name: 'תמורה חודשית', type: 'number' },
    { id: 'dddd-4444', name: 'תנאי השירות', type: 'nf-text' },
  ],
}

function mountReference(overrides = {}) {
  return mount(FormAutomationReference, {
    props: { form: { ...form, ...overrides } },
    global: {
      mocks: { $t: translate, t: translate },
      stubs: {
        CopyContent: { props: ['content'], template: '<div data-testid="copy-content-value">{{ content }}</div>' },
        NuxtLink: { props: ['to'], template: '<a :href="to" v-bind="$attrs"><slot /></a>' },
        UIcon: { props: ['name'], template: '<span :data-icon="name" />' },
      },
    },
  })
}

describe('form automation reference', () => {
  it('lists every field the automation can write to, with its id', () => {
    const rows = mountReference().findAll('[data-testid="automation-field-row"]')

    expect(rows).toHaveLength(3)
    expect(rows[1].text()).toContain('חבילת השירות שנרכשה')
    expect(rows[1].text()).toContain('bbbb-2222')
  })

  it('leaves out blocks that hold no answer', () => {
    // A heading has an id too, and prefilling it does nothing. Listing it pads
    // the table someone is scanning for the one field they need.
    expect(mountReference().text()).not.toContain('dddd-4444')
  })

  it('builds the prefill link from this form rather than a placeholder', () => {
    // The answer that failed was a correct, generic `?field_id=value`. What was
    // needed was a URL that can be pasted.
    const url = mountReference().find('[data-testid="copy-content-value"]').text()

    expect(url).toContain('/forms/ayshvr-htqshrvt?')
    expect(url).toContain('aaaa-1111=')
    expect(url).toContain('bbbb-2222=')
  })

  it('shows the call that sends a filled-in document for signature', () => {
    const snippet = mountReference().find('[data-testid="automation-api-snippet"]').text()

    expect(snippet).toContain('/external/forms/ayshvr-htqshrvt/signing-requests')
    expect(snippet).toContain('"aaaa-1111"')
    expect(snippet).toContain('"expected_form_revision": 7')
    expect(snippet).toContain('Authorization: Bearer')
  })

  it.each([undefined, null, 0, '7', Number.MAX_SAFE_INTEGER + 1])('does not manufacture a reviewed version from %s', (definition_revision) => {
    const wrapper = mountReference({ definition_revision })

    expect(wrapper.find('[data-testid="automation-api-snippet"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="automation-copy-api-snippet"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="automation-api-revision-required"]').text()).toContain('forms.automation.api_revision_required')
  })

  it('says so plainly when there is nothing to map yet', () => {
    const wrapper = mountReference({ properties: [] })

    expect(wrapper.findAll('[data-testid="automation-field-row"]')).toHaveLength(0)
    expect(wrapper.text()).toContain('forms.automation.no_fields')
  })

  it('links to where the token in the snippet is created', () => {
    // The snippet asks for a token. Naming one without saying where to get it
    // is the shape of the failure this screen exists to stop.
    const link = mountReference().find('[data-testid="automation-token-link"]')

    expect(link.exists()).toBe(true)
    expect(link.attributes('href')).toBe('/home?user-settings=access-tokens')
  })

  it('never emits a host-less curl when the API base is unset', () => {
    // `apiBase` is empty in this environment, which is the case that matters:
    // an empty one does not shorten the example, it produces
    // `curl -X POST /external/...`, which cannot work anywhere.
    const snippet = mountReference().find('[data-testid="automation-api-snippet"]').text()

    expect(snippet).not.toContain('POST /external/')
    expect(snippet).toContain('https://formy.co.il/api/external/forms/ayshvr-htqshrvt/signing-requests')
  })

  it('lets the request be copied rather than selected by hand', async () => {
    // The prefill URL one line above copies in a click. This one is multi-line
    // and lives in a horizontal scroller, so it is the fiddliest thing on the
    // card to select — the inconsistency was backwards.
    copied = ''
    const wrapper = mountReference()
    const button = wrapper.find('[data-testid="automation-copy-api-snippet"]')

    expect(button.exists()).toBe(true)

    await button.trigger('click')

    expect(copied).toContain('signing-requests')
    expect(copied).toContain('<access_token>')
  })

  describe('the example values', () => {
    /**
     * These used to be two fixed strings applied by position — the first field
     * always got "Package 1", the second always got "8000". On the form that
     * prompted this work that rendered as `"biz_name": "Package 1"` and
     * `"signer": "8000"`: an example that reads as nonsense, and one that fails
     * validation outright if the field happens to be an email or a number.
     */
    it('does not put a package name in a company-name field', () => {
      const snippet = mountReference().find('[data-testid="automation-api-snippet"]').text()

      expect(snippet).not.toContain('Package 1')
      expect(snippet).not.toContain('חבילה 1')
    })

    it('quotes text but not numbers, so the snippet can actually be run', () => {
      const snippet = mountReference({
        properties: [
          { id: 'name', name: 'שם', type: 'text' },
          { id: 'monthly', name: 'תמורה חודשית', type: 'number' },
        ],
      }).find('[data-testid="automation-api-snippet"]').text()

      expect(snippet).toContain('"monthly": 1000')
      expect(snippet).not.toContain('"monthly": "1000"')
    })

    it('uses an address for an email field and a boolean for a checkbox', () => {
      const snippet = mountReference({
        properties: [
          { id: 'mail', name: 'דוא"ל', type: 'email' },
          { id: 'agree', name: 'אישור', type: 'checkbox' },
        ],
      }).find('[data-testid="automation-api-snippet"]').text()

      expect(snippet).toContain('"mail": "client@example.com"')
      expect(snippet).toContain('"agree": true')
    })

    it("prefers the field's own first choice over any invented value", () => {
      // The most concrete example available is always the owner's own data.
      const snippet = mountReference({
        properties: [
          { id: 'package', name: 'חבילה', type: 'select', select: { options: [{ name: 'חבילת זהב' }, { name: 'חבילת כסף' }] } },
          { id: 'plan', name: 'מסלול', type: 'multi_select', options: ['שנתי'] },
        ],
      }).find('[data-testid="automation-api-snippet"]').text()

      expect(snippet).toContain('"package": "חבילת זהב"')
      expect(snippet).toContain('"plan": "שנתי"')
    })

    it('carries the same values into the prefill link', () => {
      const url = mountReference({
        properties: [
          { id: 'package', name: 'חבילה', type: 'select', select: { options: ['חבילת זהב'] } },
          { id: 'monthly', name: 'תמורה', type: 'number' },
        ],
      }).find('[data-testid="copy-content-value"]').text()

      expect(url).toContain(`package=${encodeURIComponent('חבילת זהב')}`)
      expect(url).toContain('monthly=1000')
    })
  })

  describe('on a phone', () => {
    /**
     * This was a two-column table inside an `overflow-hidden` wrapper. On a
     * 390px viewport the table wanted 397px, so the id column — the only reason
     * anyone opens this card — sat off-screen with no way to scroll to it.
     */
    it('does not lay the ids out in a table that can clip them away', () => {
      const wrapper = mountReference()

      expect(wrapper.findAll('table')).toHaveLength(0)
      expect(wrapper.findAll('[data-testid="automation-copy-field-id"]')).toHaveLength(3)
    })

    it('labels each id, because the column header is hidden at that width', () => {
      const row = mountReference().findAll('[data-testid="automation-field-row"]')[0]

      expect(row.find('.sm\\:hidden').exists()).toBe(true)
      expect(row.find('.sm\\:hidden').text()).toBe('forms.automation.column_id')
    })
  })
})
