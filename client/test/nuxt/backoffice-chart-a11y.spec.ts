// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'

/**
 * A console chart is one picture with one name. vue-chartjs always draws a
 * `<canvas role="img">` with no name of its own, which axe reports as an
 * image without a text alternative; the wrappers hide that canvas and let
 * their frame carry the chart's description instead.
 */

vi.mock('vue-chartjs', async () => {
  const { defineComponent, h: render } = await import('vue')
  // Same shape as vue-chartjs 5: the canvas is the root, so attributes fall through to it.
  const chart = (name: string) => defineComponent({
    name,
    props: ['data', 'options'],
    setup: () => () => render('canvas', { role: 'img', 'data-chart': name }),
  })

  return { Line: chart('Line'), Bar: chart('Bar'), Doughnut: chart('Doughnut') }
})

// `useChartTheme` is auto-imported, so the real composable runs; it only needs
// a colour mode to resolve its palette.
vi.stubGlobal('useColorMode', () => ref('light'))

import BackofficeLineChart from '~/components/backoffice/charts/BackofficeLineChart.vue'
import BackofficeBarChart from '~/components/backoffice/charts/BackofficeBarChart.vue'
import BackofficeDonutChart from '~/components/backoffice/charts/BackofficeDonutChart.vue'

const NAME = 'בקשות AI לפי יום בשנת ההסכם'

const CHARTS = [
  { title: 'BackofficeLineChart', component: BackofficeLineChart, props: { labels: ['1.11', '2.11'], values: [3, 8], seriesLabel: 'בקשות' } },
  { title: 'BackofficeBarChart', component: BackofficeBarChart, props: { items: [{ key: 'pro', count: 3 }, { key: 'free', count: 1 }] } },
  { title: 'BackofficeDonutChart', component: BackofficeDonutChart, props: { items: [{ label: 'SMS', value: 4 }, { label: 'WhatsApp', value: 2 }] } },
]

// What a screen reader is offered: images outside any aria-hidden subtree.
function exposedImages(root: Element) {
  return Array.from(root.querySelectorAll('[role="img"]')).filter((el) => !el.closest('[aria-hidden="true"]'))
}

describe.each(CHARTS)('$title', ({ component, props }) => {
  it('names the chart once, on its frame, and hides the unnamed canvas', () => {
    const wrapper = mount(component as never, { props: { ...props, ariaLabel: NAME } })
    const canvas = wrapper.find('canvas')

    expect(canvas.attributes('aria-hidden')).toBe('true')
    const frame = canvas.element.parentElement!
    expect(frame.getAttribute('role')).toBe('img')
    expect(frame.getAttribute('aria-label')).toBe(NAME)
    expect(exposedImages(wrapper.element.parentElement ?? wrapper.element)).toEqual([frame])
  })

  it('offers no unnamed image when the caller gives the chart no name', () => {
    const wrapper = mount(component as never, { props })
    const canvas = wrapper.find('canvas')

    expect(canvas.attributes('aria-hidden')).toBe('true')
    const frame = canvas.element.parentElement!
    expect(frame.hasAttribute('role')).toBe(false)
    expect(frame.hasAttribute('aria-label')).toBe(false)
    expect(exposedImages(wrapper.element.parentElement ?? wrapper.element)).toEqual([])
  })
})

describe('vue-chartjs', () => {
  // The wrappers rely on vue-chartjs passing attributes through to its canvas;
  // an upgrade that stopped doing so would quietly bring the unnamed image back.
  it.each(['Line', 'Bar', 'Doughnut'] as const)('puts a fallthrough aria-hidden on the canvas it draws (%s)', async (type) => {
    const actual = await vi.importActual<typeof import('vue-chartjs')>('vue-chartjs')
    const html = await renderToString(h(actual[type] as never, { data: { labels: [], datasets: [] }, 'aria-hidden': 'true' }))

    expect(html).toMatch(/^<canvas\b[^>]*\brole="img"/)
    expect(html).toMatch(/^<canvas\b[^>]*\baria-hidden="true"/)
  })
})
