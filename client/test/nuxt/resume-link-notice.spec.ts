// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import ResumeLinkNotice from '~/components/open/forms/save-for-later/ResumeLinkNotice.vue'

/**
 * The resume link's notice keeps one size from the first paint to the open
 * draft. The server renders it held, the browser takes it over as loading,
 * and its lines stand where the open notice's will. Whether a held notice is
 * shown at all is the stylesheet's (css/app.css), and the page measured in a
 * browser is the CLS check; this holds the markup both rely on.
 */

enableAutoUnmount(afterEach)

// Nuxt UI's alert as far as the notice uses it: its slots, its title, and
// the close button it draws from the `close` prop.
const UAlert = {
  name: 'UAlert',
  inheritAttrs: false,
  props: ['title', 'close', 'icon', 'color', 'variant'],
  template: `<div v-bind="$attrs">
    <slot name="leading" /><p>{{ title }}</p><slot name="description" /><slot name="actions" />
    <button v-if="close" type="button" v-bind="typeof close === 'object' ? close : {}" />
  </div>`,
}

const mountNotice = (props: Record<string, unknown>) => mountSuspended(ResumeLinkNotice, {
  props,
  global: { stubs: { UAlert, UButton: true, Icon: { props: ['name'], template: '<i :data-icon="name" />' } } },
})

beforeEach(() => {
  // Keys echoed with what they are given, so a spec can tell which copy and
  // which stand-in reached the notice.
  vi.stubGlobal('useI18n', () => ({
    locale: ref('he'),
    t: (key: string, ...args: unknown[]) => [key, ...args.map(arg => JSON.stringify(arg))].join(' '),
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the resume link notice before the draft opens', () => {
  it('renders nothing when there is neither a link nor a held place', async () => {
    const wrapper = await mountNotice({ notice: null })
    expect(wrapper.find('[data-testid="resume-link-notice"]').exists()).toBe(false)
  })

  it('holds the loading state, hidden unless the page was opened from a link', async () => {
    const wrapper = await mountNotice({ notice: null, held: true })
    const root = wrapper.get('[data-testid="resume-link-notice"]')
    expect(root.attributes('data-status')).toBe('held')
    expect(root.classes()).toContain('formy-resume-held')
    expect(wrapper.find('[data-testid="resume-link-skeleton"]').exists()).toBe(true)
    // The open notice's own lines, with fixed stand-ins for its dates, so
    // the server and the browser render the same text.
    expect(wrapper.findAll('.resume-link-line').map(line => line.text())).toEqual([
      'forms.resume_link.open_body {"date":"00 0000000 0000 00:00"}',
      'forms.resume_link.until {"date":"00 0000000 0000"}',
    ])
    // Nothing is announced before the browser knows of a link.
    expect(wrapper.get('[data-testid="resume-link-live"]').text()).toBe('')
  })

  it('keeps the same lines once the browser is loading the draft', async () => {
    const wrapper = await mountNotice({ notice: { status: 'loading' }, held: false, mayOpen: true })
    const root = wrapper.get('[data-testid="resume-link-notice"]')
    expect(root.attributes('data-status')).toBe('loading')
    expect(root.classes()).not.toContain('formy-resume-held')
    expect(wrapper.findAll('.resume-link-line')).toHaveLength(2)
    expect(wrapper.get('[data-testid="resume-link-live"]').text()).not.toBe('')
  })

  it('keeps to one line where the link cannot open a draft', async () => {
    // A form that no longer offers drafts: the link can only say why not.
    const wrapper = await mountNotice({ notice: { status: 'loading' }, signature: true })
    expect(wrapper.get('[data-testid="resume-link-notice"]').attributes('data-status')).toBe('loading')
    expect(wrapper.find('[data-testid="resume-link-skeleton"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="resume-link-notice"] button').exists()).toBe(false)
    expect(wrapper.get('[data-testid="resume-link-live"]').text()).not.toBe('')
  })

  it('makes room for the line about signing again only on a form with a signature', async () => {
    const plain = await mountNotice({ notice: null, held: true })
    const signed = await mountNotice({ notice: null, held: true, signature: true })
    expect(plain.findAll('.resume-link-line')).toHaveLength(2)
    expect(plain.find('.resume-link-icon').exists()).toBe(false)
    expect(signed.findAll('.resume-link-line')).toHaveLength(3)
    expect(signed.find('.resume-link-icon').exists()).toBe(true)
    // Like the open notice, it ends with the status line, empty until a switch.
    expect(signed.get('[data-testid="resume-link-skeleton"] p:last-child').text()).toBe('')
  })

  it('keeps the close button\'s room without a button anyone can reach', async () => {
    const wrapper = await mountNotice({ notice: null, held: true })
    const button = wrapper.get('[data-testid="resume-link-notice"] button')
    expect(button.classes()).toContain('invisible')
    expect(button.attributes('tabindex')).toBe('-1')
  })

  it('leaves the skeleton once the draft is open', async () => {
    const wrapper = await mountNotice({
      notice: { status: 'open', use: 'link', savedAt: '2026-11-10T10:00:00Z', expiresAt: '2026-12-10T10:00:00Z', hasSignature: true },
    })
    const root = wrapper.get('[data-testid="resume-link-notice"]')
    expect(root.attributes('data-status')).toBe('open')
    expect(root.classes()).not.toContain('formy-resume-held')
    expect(wrapper.find('[data-testid="resume-link-skeleton"]').exists()).toBe(false)
    const close = wrapper.get('[data-testid="resume-link-notice"] button')
    expect(close.classes()).not.toContain('invisible')
  })
})
