// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, reactive, ref } from 'vue'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'
import EvidenceAdmissionBlock from '~/components/evidence/EvidenceAdmissionBlock.vue'

vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: () => {} }))

// Whether the page itself is served where the owner's scripts may run (the
// form's custom domain, or self-hosted with custom code on).
const ownerScripts = vi.hoisted(() => ({ allowed: false }))
vi.mock('~/lib/utils.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ownerScriptsAllowed: () => ownerScripts.allowed,
}))

const codeBlock = { id: 'owner-code', type: 'nf-code', content: '<b data-testid="owner-injected">owner markup</b>' }

function mountCodeBlock(config: Record<string, unknown>, strategy: Record<string, unknown> = {}) {
  const form = reactive({})
  const formManager = {
    form,
    config: ref({ properties: [codeBlock], ...config }),
    displayData: computed(() => ({ ...form })),
    darkMode: ref(false),
    strategy: ref(strategy),
  }
  return mount(BlockRenderer, {
    props: { block: codeBlock, formManager },
    global: { stubs: { UIcon: true, USkeleton: true } },
  })
}

describe('owner code blocks', () => {
  beforeEach(() => {
    ownerScripts.allowed = false
  })

  it('renders a code block on a page served on the custom domain', async () => {
    ownerScripts.allowed = true
    const wrapper = mountCodeBlock({ custom_domain: 'forms.example.test' })
    await flushPromises()
    expect(wrapper.find('[data-testid="owner-injected"]').exists()).toBe(true)
  })

  it('never renders it on Formy\'s own address, even for a form that has a custom domain', async () => {
    const wrapper = mountCodeBlock({ custom_domain: 'forms.example.test' })
    await flushPromises()
    expect(wrapper.find('.nf-code').exists()).toBe(false)
    expect(wrapper.html()).not.toContain('owner markup')
  })

  it('never renders a code block when the page collects protected evidence', async () => {
    ownerScripts.allowed = true
    const wrapper = mountCodeBlock({ custom_domain: 'forms.example.test', evidence: { profile: 'protected', availability: 'available' } })
    await flushPromises()
    expect(wrapper.find('.nf-code').exists()).toBe(false)
    expect(wrapper.html()).not.toContain('owner markup')
  })

  it('shows authors the block as text in the editor preview, without running it', async () => {
    const wrapper = mountCodeBlock({ custom_domain: 'forms.example.test' }, { admin: { showAdminControls: true } })
    await flushPromises()
    expect(wrapper.find('[data-testid="owner-injected"]').exists()).toBe(false)
    const preview = wrapper.get('[data-testid="nf-code-inert-preview"]')
    expect(preview.find('pre').text()).toBe(codeBlock.content)
    expect(preview.find('b').exists()).toBe(false)
  })

  it('keeps the protected guard in the editor preview', async () => {
    const wrapper = mountCodeBlock({ evidence: { profile: 'protected' } }, { admin: { showAdminControls: true } })
    await flushPromises()
    expect(wrapper.find('.nf-code').exists()).toBe(false)
    expect(wrapper.find('[data-testid="nf-code-inert-preview"]').exists()).toBe(false)
  })
})

describe('EvidenceAdmissionBlock customer code state', () => {
  const labels = async (customCode: Record<string, boolean>) => {
    const wrapper = await mountSuspended(EvidenceAdmissionBlock, {
      props: { admission: { profile: 'standard', purpose: 'agreements', custom_code: customCode, reasons: [] } },
      global: { stubs: { UBadge: true, UAlert: true, USkeleton: true } },
    })
    return wrapper.findAll('[data-testid="evidence-admission-custom-code"] span').map(node => node.text())
  }

  it('reports a code block even when no page CSS or script is configured', async () => {
    expect(await labels({ css: false, js: false, blocks: true })).toEqual(['evidence.admission.custom_code_blocks'])
  })

  it('lists page code and code blocks together', async () => {
    expect(await labels({ css: true, js: true, blocks: true })).toEqual(['evidence.admission.custom_code_css_js', 'evidence.admission.custom_code_blocks'])
    expect(await labels({ css: false, js: true, blocks: true })).toEqual(['evidence.admission.custom_code_js', 'evidence.admission.custom_code_blocks'])
  })

  it('says no customer code only when nothing is present', async () => {
    expect(await labels({ css: false, js: false, blocks: false })).toEqual(['evidence.admission.custom_code_none'])
    expect(await labels({ css: true, js: false })).toEqual(['evidence.admission.custom_code_css'])
  })
})
