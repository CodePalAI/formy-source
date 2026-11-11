// @vitest-environment nuxt
import { describe, it, expect, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref, nextTick } from 'vue'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'

const translate = (key: string) => key

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }))

// Nuxt auto-imports these into the component; a bare mount has neither.
vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: () => {} }))

/**
 * Option-level conditions narrow what a question offers. The list filtering is
 * covered by `select-option-conditions.test.ts`; what only a mounted renderer
 * can show is *when* a stale answer gets dropped.
 *
 * This renderer is torn down and rebuilt constantly — every page turn, every
 * question in the focused layout, every field that logic hides and shows again
 * — so "mounted holding an answer that has since gone out of scope" is the
 * normal case. A lazy watcher waits for some unrelated field to change before
 * pruning, and a respondent who goes back, changes the region and comes forward
 * submits the withheld town.
 */
const regionCondition = (value: string) => ({
  operatorIdentifier: 'and',
  children: [
    {
      identifier: 'region',
      value: {
        operator: 'equals',
        property_meta: { id: 'region', type: 'select' },
        value,
      },
    },
  ],
})

const townBlock = {
  id: 'town',
  name: 'יישוב',
  type: 'select',
  select: {
    options: [
      { id: '1', name: 'חיפה', conditions: regionCondition('צפון') },
      { id: '2', name: 'אחר' },
    ],
  },
}

function mountRenderer(answers: Record<string, unknown>, block = townBlock) {
  const form = reactive(answers)
  const config = ref({ properties: [{ id: 'region', name: 'אזור', type: 'select' }, block] })

  const formManager = {
    form,
    config,
    displayData: computed(() => form),
    darkMode: ref(false),
    strategy: ref({}),
  }

  return {
    form,
    wrapper: mount(BlockRenderer, {
      props: { block, formManager },
      global: {
        // The real input is resolved through the component registry and never
        // loads here. A stub that simply prints the option names it was handed
        // is enough to see the list a respondent would be shown.
        stubs: {
          SelectInput: {
            props: ['options'],
            template: '<div class="options">{{ (options || []).map(o => o.name).join(",") }}</div>',
          },
        },
      },
    }),
  }
}

describe('BlockRenderer option conditions', () => {
  it('drops an answer that is already out of scope when the field mounts', async () => {
    // The respondent chose חיפה under צפון, went back, changed the region, and
    // came forward. The field remounts with a stale answer.
    const { form } = mountRenderer({ region: 'מרכז', town: 'חיפה' })
    await nextTick()

    expect(form.town).toBeNull()
  })

  it('does not offer an option the earlier answer withholds', async () => {
    const { wrapper } = mountRenderer({ region: 'מרכז', town: null })
    await flushPromises()

    // The list a respondent is shown is the point of the whole feature; pruning
    // the answer while still offering the option would be worse than neither.
    expect(wrapper.find('.options').text()).toBe('אחר')
  })

  it('offers it again once the earlier answer allows it', async () => {
    const { wrapper } = mountRenderer({ region: 'צפון', town: null })
    await flushPromises()

    expect(wrapper.find('.options').text()).toBe('חיפה,אחר')
  })

  it('keeps an answer that is still on offer', async () => {
    const { form } = mountRenderer({ region: 'צפון', town: 'חיפה' })
    await nextTick()

    expect(form.town).toBe('חיפה')
  })

  it('drops it later too, when an earlier answer changes under it', async () => {
    const { form } = mountRenderer({ region: 'צפון', town: 'חיפה' })
    await nextTick()

    form.region = 'מרכז'
    await nextTick()

    expect(form.town).toBeNull()
  })

  it('leaves an answer that was never one of the options', async () => {
    // Typed into an "other" box, or created by the respondent. Dropping it
    // would delete something nobody can get back.
    const { form } = mountRenderer({ region: 'מרכז', town: 'קרית שמונה' })
    await nextTick()

    expect(form.town).toBe('קרית שמונה')
  })

  it('touches nothing on a field whose options carry no conditions', async () => {
    const plain = {
      id: 'town',
      name: 'יישוב',
      type: 'select',
      select: { options: [{ id: '1', name: 'חיפה' }] },
    }

    const { form } = mountRenderer({ region: 'מרכז', town: 'משהו' }, plain)
    await nextTick()

    expect(form.town).toBe('משהו')
  })
})
