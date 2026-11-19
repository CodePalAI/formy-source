// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'
import { mount } from '@vue/test-utils'
import SelectInput from '~/components/forms/core/SelectInput.vue'
import countryCodes from '~/data/country_codes.json'
import { localizeCountryOptions } from '~/lib/i18n/display-names.js'

const translate = (key: string) => key
vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: ref('he') }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))

// The editor's "unavailable countries" picker shows Hebrew names, and lets an
// owner find a country by its English name, code or dial code.
const COUNTRY_SEARCH_KEYS = ['name', 'search_name', 'code', 'dial_code']
const countries = localizeCountryOptions(countryCodes)
const mounted: (() => void)[] = []

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
})

afterEach(() => {
  mounted.splice(0).forEach(dispose => dispose())
  vi.restoreAllMocks()
})

function mountPicker(props: Record<string, unknown> = {}) {
  const form = reactive<{ unavailable_countries: string[] }>({ unavailable_countries: [] })
  const host = document.createElement('div')
  document.body.append(host)
  const wrapper = mount(SelectInput, {
    attachTo: host,
    props: {
      form, name: 'unavailable_countries', label: 'Countries',
      options: countries, multiple: true, searchable: true,
      optionKey: 'code', emitKey: 'code', ...props,
    },
    global: {
      mocks: { $t: translate },
      stubs: {
        UPopover: {
          props: ['open'],
          template: '<div><slot name="anchor" /><slot v-if="open" name="content" /></div>',
        },
        Icon: { template: '<span aria-hidden="true" />' },
      },
    },
  })
  mounted.push(() => {
    wrapper.unmount()
    host.remove()
  })
  return { form, wrapper }
}

async function search(wrapper: ReturnType<typeof mountPicker>['wrapper'], text: string) {
  if (!wrapper.find('input[type="text"]').exists()) await wrapper.get('button[aria-haspopup]').trigger('click')
  const input = wrapper.get('input[type="text"]')
  await input.setValue(text)
  await input.trigger('keydown', { key: 'Enter' })
}

describe('SelectInput search keys', () => {
  it('finds a Hebrew-named country by its English name, code or dial code', async () => {
    const israel = countries.find(country => country.code === 'IL')!
    expect(israel.name).toBe('ישראל')

    for (const [typed, code] of [['isr', 'IL'], ['israel', 'IL'], ['us', 'US'], ['+33', 'FR']]) {
      const { form, wrapper } = mountPicker({ searchKeys: COUNTRY_SEARCH_KEYS })
      await search(wrapper, typed)
      expect(form.unavailable_countries, typed).toEqual([code])
    }
  })

  it('still finds countries by the Hebrew name it shows', async () => {
    const { form, wrapper } = mountPicker({ searchKeys: COUNTRY_SEARCH_KEYS })
    await search(wrapper, 'ישר')
    expect(form.unavailable_countries).toEqual(['IL'])
  })

  it('searches only the shown name when a caller passes no keys', async () => {
    const { form, wrapper } = mountPicker()
    await search(wrapper, 'israel')
    expect(form.unavailable_countries).toEqual([])
    await search(wrapper, 'ישראל')
    expect(form.unavailable_countries).toEqual(['IL'])
  })
})
