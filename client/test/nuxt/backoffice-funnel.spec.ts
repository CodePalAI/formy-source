import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'

// `useChartTheme` is auto-imported, so the real composable runs; it only needs
// a colour mode to resolve its palette.
vi.stubGlobal('useColorMode', () => ref('light'))

const BackofficeFunnel = (await import('../../components/backoffice/charts/BackofficeFunnel.vue')).default

const steps = [
  { label: 'Signed up', value: 100 },
  { label: 'Verified', value: 60 },
  { label: 'Built a form', value: 9 },
]

const mountFunnel = (props = {}) => mount(BackofficeFunnel, {
  props: { steps, emptyLabel: 'No data', ...props },
})

describe('BackofficeFunnel', () => {
  it('keeps the percentage inside a translated stage label', () => {
    // A translated template loses `{percent}` to vue-i18n before it ever reaches
    // the component, which used to render a bare "% of previous stage".
    const wrapper = mountFunnel({
      stageLabel: (percent: number) => `${percent}% of the previous stage`,
    })
    const text = wrapper.text()

    expect(text).toContain('60% of the previous stage')
    expect(text).toContain('15% of the previous stage')
    expect(text).not.toContain(' % of the previous stage')
  })

  it('still supports a plain {percent} template', () => {
    const wrapper = mountFunnel({ stageLabel: '{percent}% of previous' })

    expect(wrapper.text()).toContain('60% of previous')
  })

  it('never labels the first stage relative to a predecessor', () => {
    const wrapper = mountFunnel({ stageLabel: (percent: number) => `${percent}% of previous` })
    const first = wrapper.findAll('li')[0]

    expect(first.text()).not.toContain('of previous')
    expect(first.text()).toContain('(100%)')
  })

  it('clamps stages that are not strict subsets of the stage above', () => {
    const wrapper = mountFunnel({
      steps: [
        { label: 'Signed up', value: 10 },
        { label: 'Verified', value: 25 },
      ],
      stageLabel: (percent: number) => `${percent}% of previous`,
    })

    expect(wrapper.text()).toContain('100% of previous')
    expect(wrapper.text()).toContain('(100%)')
    const bars = wrapper.findAll('li > div[aria-hidden="true"] > div')
    bars.forEach((bar) => {
      const width = Number((bar.attributes('style') || '').match(/width:\s*([\d.]+)%/)?.[1] ?? 0)
      expect(width).toBeLessThanOrEqual(100)
    })
  })

  it('renders the empty label when every stage is zero', () => {
    const wrapper = mountFunnel({ steps: [{ label: 'Signed up', value: 0 }] })

    expect(wrapper.text()).toContain('No data')
    expect(wrapper.find('ol').exists()).toBe(false)
  })
})
