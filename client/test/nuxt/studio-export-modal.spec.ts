import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'

/**
 * The whole library can always be downloaded: more forms than one ZIP holds
 * come as numbered ZIPs, each listed with its own download as soon as it is
 * ready. A single ZIP looks as it always did.
 */
const api = vi.hoisted(() => ({
  create: vi.fn(),
  get: vi.fn(),
}))
vi.mock('~/api/studio', () => ({
  studioApi: { exports: { create: api.create, get: api.get } },
}))

// @ts-expect-error SFC import transformed by Nuxt Vitest
import ExportModal from '~/components/studio/ExportModal.vue'

const stubs = {
  UModal: { props: ['open', 'title', 'description'], template: '<div v-if="open"><slot name="body" /><slot name="footer" /></div>' },
  UButton: { props: ['label', 'loading', 'disabled'], emits: ['click'], template: '<button type="button" @click="$emit(\'click\')">{{ label }}</button>' },
  UProgress: true,
  UIcon: true,
}

const part = (number: number, status: string, extra: Record<string, unknown> = {}) => ({
  id: `export-${number}`,
  status,
  part: number,
  parts: 3,
  batch_id: 'batch-1',
  document_count: number === 3 ? 120 : 2000,
  url: status === 'ready' ? `https://files.test/part-${number}.zip` : null,
  file_name: `studio-2026-05-01-part-${number}-of-3.zip`,
  ...extra,
})

const opened: string[] = []

function mountModal(scope = { kind: 'all', count: 4120 }) {
  return mountSuspended(ExportModal, {
    props: { open: true, workspaceId: 7, scope },
    global: { stubs },
  })
}

beforeEach(() => {
  api.create.mockReset()
  api.get.mockReset()
  opened.length = 0
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    opened.push(this.href)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ExportModal', () => {
  it('asks for parts and keeps a single ZIP as it was', async () => {
    api.create.mockResolvedValue({ export: { id: 'export-1', status: 'ready', url: 'https://files.test/one.zip', file_name: 'studio.zip', document_count: 40 } })
    const wrapper = await mountModal({ kind: 'all', count: 40 })

    await wrapper.find('[data-testid="studio-export-start"]').trigger('click')
    await flushPromises()

    expect(api.create).toHaveBeenCalledWith(7, { include: 'current', split: true })
    expect(wrapper.find('[data-testid="studio-export-parts"]').exists()).toBe(false)

    await wrapper.find('[data-testid="studio-export-download"]').trigger('click')
    expect(opened).toEqual(['https://files.test/one.zip'])
  })

  it('lists every part of a large library and offers each as soon as it is ready', async () => {
    api.create.mockResolvedValue({
      export: part(1, 'queued'),
      exports: [part(1, 'queued'), part(2, 'queued'), part(3, 'queued')],
      batch_id: 'batch-1',
    })
    api.get.mockImplementation((_workspace: number, id: string) => Promise.resolve({
      export: id === 'export-3' ? part(3, 'running') : part(Number(id.slice(-1)), 'ready'),
    }))
    const wrapper = await mountModal()

    await wrapper.find('[data-testid="studio-export-start"]').trigger('click')
    await flushPromises()

    const list = wrapper.find('[data-testid="studio-export-parts"]')
    expect(list.exists()).toBe(true)
    expect(list.text()).toContain('studio.export.parts_note')
    expect(list.text()).toContain('studio.export.parts_progress')
    expect(wrapper.findAll('[data-testid^="studio-export-part-"]')).toHaveLength(3)
    expect(wrapper.find('[data-testid="studio-export-download-1"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-export-download-2"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-export-download-3"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-export-part-3"]').text()).toContain('studio.export.part_preparing')

    await wrapper.find('[data-testid="studio-export-download-2"]').trigger('click')
    expect(opened).toEqual(['https://files.test/part-2.zip'])
    wrapper.unmount()
  })

  it('says which parts failed and keeps the ready ones downloadable', async () => {
    api.create.mockResolvedValue({
      export: part(1, 'ready'),
      exports: [part(1, 'ready'), part(2, 'failed'), part(3, 'ready', { kept_docx: 2 })],
      batch_id: 'batch-1',
    })
    const wrapper = await mountModal()

    await wrapper.find('[data-testid="studio-export-start"]').trigger('click')
    await flushPromises()

    expect(api.get).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="studio-export-part-2"]').text()).toContain('studio.export.part_failed')
    expect(wrapper.find('[data-testid="studio-export-download-1"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-export-download-3"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-export-kept_docx"]').exists()).toBe(true)
    expect(wrapper.find('[role="alert"]').text()).toContain('studio.export.parts_failed')
  })
})
