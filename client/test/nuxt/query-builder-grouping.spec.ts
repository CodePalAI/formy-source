import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import QueryBuilderGroup from '../../components/tools/query-builder/QueryBuilderGroup.vue'

const config = {
  operators: [
    { name: 'and', identifier: 'and' },
    { name: 'or', identifier: 'or' },
  ],
  rules: [{ id: 'budget', identifier: 'budget', name: 'Budget', initialValue: null }],
}

function group(children: any[]) {
  return { operatorIdentifier: 'and', children }
}

const rule = () => ({ identifier: 'budget', value: null })

function mountGroup(query: any) {
  return mount(QueryBuilderGroup, {
    props: { config, query, depth: 0 },
    global: {
      stubs: {
        QueryBuilderRule: { template: '<div />' },
        UDropdownMenu: { template: '<div><slot /></div>' },
        USelectMenu: { template: '<div />' },
        UIcon: { template: '<i />' },
        UButton: {
          props: ['label'],
          template: '<button data-test="action">{{ label }}</button>',
        },
      },
      mocks: { $t: (key: string) => key },
    },
  })
}

function actionLabels(wrapper: ReturnType<typeof mountGroup>) {
  return wrapper.findAll('[data-test="action"]').map(button => button.text()).filter(Boolean)
}

describe('QueryBuilderGroup grouping affordance', () => {
  it('does not offer grouping from the empty state', () => {
    const labels = actionLabels(mountGroup(group([])))

    expect(labels).toContain('form_logic.add_condition')
    expect(labels).not.toContain('form_logic.add_group')
  })

  it('still does not offer grouping for a single condition, which has nothing to bracket', () => {
    expect(actionLabels(mountGroup(group([rule()])))).not.toContain('form_logic.add_group')
  })

  it('offers grouping once two conditions exist', () => {
    expect(actionLabels(mountGroup(group([rule(), rule()])))).toContain('form_logic.add_group')
  })
})
