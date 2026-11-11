// @vitest-environment nuxt
import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'

enableAutoUnmount(afterEach)

/**
 * The console's chart of a pool through its contract year: the days on the
 * axis are contract days, the limit steps up the day a pack lands, the
 * projection only exists while the year runs, and the same figures are
 * there in words for whoever cannot read the lines.
 */

import EnterpriseUsageChart from '~/components/backoffice/enterprise/EnterpriseUsageChart.vue'

const LineChart = defineComponent({
  name: 'BackofficeLineChart',
  props: ['labels', 'series', 'tooltipTitles', 'ariaLabel', 'locale', 'emptyLabel', 'height'],
  setup: (props) => () => h('div', { 'data-testid': 'line-chart', 'aria-label': props.ariaLabel }),
})

const stubs = {
  ClientOnly: { template: '<div><slot /></div>' },
  USkeleton: true,
  BackofficeLineChart: LineChart,
}

const RUNNING = {
  first_day: '2026-11-01',
  today: 2,
  used: [3, 3, 8, null, null],
  limit: [5000, 5000, 6000, 6000, 6000],
  projected: [null, null, 8, 12, 17],
}

function mountChart(series: Record<string, unknown> | null, metric = 'ai_units') {
  return mount(EnterpriseUsageChart as never, { props: { series, metric }, global: { stubs } })
}

function chartProps(wrapper: ReturnType<typeof mountChart>) {
  return wrapper.getComponent(LineChart).props() as Record<string, any>
}

describe('EnterpriseUsageChart', () => {
  it('plots used, the limit with packs and the projection on contract days', () => {
    const props = chartProps(mountChart(RUNNING))

    expect(props.labels).toHaveLength(5)
    expect(props.tooltipTitles).toHaveLength(5)
    expect(props.series.map((line: { label: string }) => line.label)).toEqual([
      'admin.backoffice.enterprise.chart.used_ai_units',
      'admin.backoffice.enterprise.chart.limit',
      'admin.backoffice.enterprise.chart.projected',
    ])
    expect(props.series[0].values).toEqual([3, 3, 8, null, null])
    expect(props.series[1].values).toEqual([5000, 5000, 6000, 6000, 6000])
    expect(props.series[2]).toMatchObject({ values: [null, null, 8, 12, 17], dashed: true })
    expect(props.ariaLabel).toBe('admin.backoffice.enterprise.chart.aria')
  })

  it('names the messages pool by what it counts', () => {
    expect(chartProps(mountChart(RUNNING, 'messages')).series[0].label).toBe('admin.backoffice.enterprise.chart.used_messages')
  })

  it('drops the projection once the year is over', () => {
    const props = chartProps(mountChart({ ...RUNNING, today: null, used: [3, 3, 8, 8, 9], projected: [null, null, null, null, null] }))

    expect(props.series).toHaveLength(2)
    expect(props.ariaLabel).toBe('admin.backoffice.enterprise.chart.aria_closed')
  })

  it('says when a year that has not started begins', () => {
    const props = chartProps(mountChart({ ...RUNNING, today: null, used: [null, null, null, null, null], projected: [null, null, null, null, null] }))

    expect(props.ariaLabel).toBe('admin.backoffice.enterprise.chart.aria_upcoming')
  })

  it('draws nothing without a series', () => {
    const props = chartProps(mountChart(null))

    expect(props.labels).toEqual([])
    expect(props.series).toEqual([])
    expect(props.ariaLabel).toBe('')
  })
})
