import { describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { normalizeRule } from '~/lib/studio/normalize'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import GenerateTemplatePicker from '~/components/studio/generate/GenerateTemplatePicker.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import PlanRuleCard from '~/components/studio/plan/PlanRuleCard.vue'

mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn(), confirm: vi.fn() }))

/**
 * A picture the server can no longer give (a missing file, an expired link)
 * falls back to the drawn mark, never the browser's broken-image glyph.
 */
const stubs = {
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
  UDropdownMenu: { template: '<div><slot /></div>' },
  UFormField: true,
  UModal: true,
  USkeleton: true,
  UInput: true,
  USwitch: true,
}

describe('studio pictures that do not load', () => {
  it('shows the drawn page on a template card whose thumbnail fails', async () => {
    const wrapper = await mountSuspended(GenerateTemplatePicker, {
      props: {
        canWrite: false,
        templates: [
          { id: 't1', name: 'נייר המכתבים', status: 'ready', kind: 'quick', thumbnailUrl: 'https://files.example.test/t1.png' },
        ],
      },
      global: { stubs },
    })

    const card = wrapper.find('[data-testid="studio-generate-template-t1"]')
    expect(card.find('img').exists()).toBe(true)

    await card.find('img').trigger('error')

    expect(card.find('img').exists()).toBe(false)
    expect(card.find('span[aria-hidden="true"].bg-white').exists()).toBe(true)
  })

  it('shows the logo marks when a logo picture fails', async () => {
    const rule = normalizeRule({
      id: 'r1',
      type: 'replace_logo',
      before_url: 'https://files.example.test/old.png',
      asset_url: 'https://files.example.test/new.png',
      counts: { occurrences: 4, documents: 4 },
    })
    const wrapper = await mountSuspended(PlanRuleCard, { props: { rule }, global: { stubs } })

    const images = wrapper.findAll('figure img')
    expect(images).toHaveLength(2)

    await images[0].trigger('error')
    await images[1].trigger('error')

    expect(wrapper.findAll('figure img')).toHaveLength(0)
    expect(wrapper.find('figure [data-icon="i-heroicons-photo"]').exists()).toBe(true)
    expect(wrapper.find('figure [data-icon="i-heroicons-sparkles"]').exists()).toBe(true)
  })
})
