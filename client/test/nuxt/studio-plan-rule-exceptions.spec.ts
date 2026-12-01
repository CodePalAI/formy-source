import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { normalizeRule } from '~/lib/studio/normalize'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import PlanRuleCard from '~/components/studio/plan/PlanRuleCard.vue'

/**
 * "תמחקו את המילים 'בכתב ברור'": the deletion keeps the list's reading out,
 * and a second change rewrites that reading. The card keeps a real exception
 * under "לא ישתנו", with its lock, and says the other is that change's.
 */
const stubs = {
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
  UInput: true,
  USwitch: true,
}

const rule = normalizeRule({
  id: 'r1',
  type: 'delete_text',
  find: 'בכתב ברור',
  exceptions: ['מחיקות, בכתב ברור,', 'חוק הביטוח הלאומי'],
  counts: { occurrences: 12, documents: 9 },
})

describe('PlanRuleCard exceptions', () => {
  it('locks only what stays as it is, and names the change that rewrites the rest', async () => {
    const wrapper = await mountSuspended(PlanRuleCard, {
      props: {
        rule,
        handledExceptions: { 'מחיקות, בכתב ברור,': { ruleId: 'r2', find: 'מחיקות, בכתב ברור,', replace: 'מחיקות,' } },
      },
      global: { stubs },
    })

    const kept = wrapper.findAll('li').filter(item => item.find('[data-icon="i-heroicons-lock-closed"]').exists())
    expect(kept.map(item => item.text())).toEqual(['חוק הביטוח הלאומי'])
    const handled = wrapper.findAll('[data-testid="studio-rule-exception-handled"]')
    expect(handled).toHaveLength(1)
    // Messages are not loaded here: the key says which sentence (a rewrite, not a removal).
    expect(handled[0].text()).toBe('studio.plan.exceptions.handled')
  })

  it('shows no lock and no hint when every exception is another change\'s', async () => {
    const wrapper = await mountSuspended(PlanRuleCard, {
      props: {
        rule: { ...rule, exceptions: ['מחיקות, בכתב ברור,'] },
        handledExceptions: { 'מחיקות, בכתב ברור,': { ruleId: 'r2', find: 'מחיקות, בכתב ברור,', replace: '' } },
      },
      global: { stubs },
    })

    expect(wrapper.find('[data-icon="i-heroicons-lock-closed"]').exists()).toBe(false)
    expect(wrapper.find('h4').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-rule-exception-handled"]').text()).toBe('studio.plan.exceptions.handled_delete')
  })
})
