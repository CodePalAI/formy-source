import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { normalizeRule } from '~/lib/studio/normalize'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import PlanRuleCard from '~/components/studio/plan/PlanRuleCard.vue'

/**
 * An Arabic row on the request's page: counted in the library but with no
 * new wording yet, or with its spellings not listed, it never says the text
 * was not found.
 */
const stubs = {
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
  UInput: true,
  USwitch: true,
}

const arabic = {
  id: 'r1-ar',
  type: 'rename_entity',
  language: 'ar',
  of_rule: 'r1',
  find: 'مؤسسة التأمين الوطني',
  counts: { occurrences: 95, documents: 38 },
}

describe('PlanRuleCard, an Arabic row', () => {
  it('waiting for its wording: no spellings table, and never "not found"', async () => {
    const rule = normalizeRule({ ...arabic, replace: '', locked: true, enabled: false, note_he: 'בערבית נמצאו 95 מופעים ב-38 טפסים. כדי לשנות גם אותם, כתבו כאן את הנוסח החדש בערבית.' })
    const wrapper = await mountSuspended(PlanRuleCard, { props: { rule, editableWhileOff: true, toggleLocked: true }, global: { stubs } })
    expect(wrapper.text()).not.toContain('studio.plan.variants.empty')
    expect(wrapper.text()).not.toContain('studio.plan.variants.title')
    expect(wrapper.text()).toContain('כתבו כאן את הנוסח החדש בערבית')
    // No empty pill where the wording will be
    expect(wrapper.find('.bg-brand-50.ring-brand-100').exists()).toBe(false)
  })

  it('counted but its spellings not listed: no table, and never "not found"', async () => {
    const rule = normalizeRule({ ...arabic, replace: 'التأمين الوطني', enabled: true })
    const wrapper = await mountSuspended(PlanRuleCard, { props: { rule }, global: { stubs } })
    expect(wrapper.text()).not.toContain('studio.plan.variants.empty')
  })

  it('found nowhere: says so', async () => {
    const rule = normalizeRule({ ...arabic, replace: 'التأمين الوطني', enabled: true, counts: { occurrences: 0, documents: 0 } })
    const wrapper = await mountSuspended(PlanRuleCard, { props: { rule }, global: { stubs } })
    expect(wrapper.text()).toContain('studio.plan.variants.empty')
    // A one-form request says it of the form itself
    const one = await mountSuspended(PlanRuleCard, { props: { rule, documentCount: 1 }, global: { stubs } })
    expect(one.text()).toContain('studio.plan.variants.empty_one')
  })

  it('on one form: the spellings are "found in the form", without a forms column of 1s', async () => {
    const rule = normalizeRule({
      ...arabic,
      replace: 'التأمين الوطني',
      enabled: true,
      counts: { occurrences: 2, documents: 1 },
      variants: [{ text: 'مؤسسة التأمين الوطني', count: 1, documents: 1, replace: 'التأمين الوطني' }, { text: 'لمؤسسة التأمين الوطني', count: 1, documents: 1, replace: 'للتأمين الوطني' }],
    })
    const one = await mountSuspended(PlanRuleCard, { props: { rule, documentCount: 1 }, global: { stubs } })
    expect(one.text()).toContain('studio.plan.variants.title_one')
    expect(one.find('table').text()).not.toContain('studio.plan.variants.documents')
    expect(one.findAll('tbody tr')[0].findAll('td')).toHaveLength(4)

    const many = await mountSuspended(PlanRuleCard, { props: { rule, documentCount: 38 }, global: { stubs } })
    expect(many.text()).toContain('studio.plan.variants.title')
    expect(many.text()).not.toContain('title_one')
    expect(many.findAll('tbody tr')[0].findAll('td')).toHaveLength(5)
  })
})
