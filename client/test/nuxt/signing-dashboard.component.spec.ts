// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { mount } from '@vue/test-utils'
import SigningStatusBadge from '../../components/signing/SigningStatusBadge.vue'
import OpenSigningStatus from '../../components/open/tables/components/OpenSigningStatus.vue'
import { submissionFieldComponents } from '../../components/open/tables/submissionFieldComponents'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The dashboard's answer to the question this whole feature exists for:
 * where is each document, and who is holding it up.
 */
function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))

const stubs = {
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
}

const mocks = {
  $t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}

const ROUTING_STATUSES = [
  'in_progress',
  'completed',
  'declined',
  'changes_requested',
  'cancelled',
  'expired',
]

function mountBadge(status: string | null) {
  return mount(SigningStatusBadge, { props: { status }, global: { stubs, mocks } })
}

function mountCell(value: unknown) {
  return mount(OpenSigningStatus, {
    props: { value },
    global: { stubs: { ...stubs, SigningStatusBadge }, mocks },
  })
}

describe('SigningStatusBadge', () => {
  it('renders every routing status the backend can emit', () => {
    for (const status of ROUTING_STATUSES) {
      expect(mountBadge(status).text(), status).toContain(`signing.status.${status}`)
    }
  })

  it('gives each status its own icon rather than only its own colour', () => {
    // Colour alone fails WCAG, and "waiting on someone" versus "declined"
    // demand completely different action from the owner.
    const icons = ROUTING_STATUSES.map(
      (status) => mountBadge(status).find('[data-icon]').attributes('data-icon'),
    )

    expect(new Set(icons).size).toBe(ROUTING_STATUSES.length)
  })

  it('does not blow up on a status it has never seen', () => {
    expect(mountBadge('something_new').text()).toBeTruthy()
    expect(mountBadge(null).text()).toBeTruthy()
  })
})

describe('OpenSigningStatus cell', () => {
  it('names who is holding up a running document', () => {
    const wrapper = mountCell({
      status: 'in_progress',
      current_routing_order: 1,
      participants: [
        { id: 1, routing_order: 1, label: 'Line manager', email: 'm@x.test' },
        { id: 2, routing_order: 2, label: 'Director', email: 'd@x.test' },
      ],
    })

    // "Who is this waiting on" is the question an owner opens the dashboard
    // to ask; a bare status pill does not answer it.
    expect(wrapper.text()).toContain('Line manager')
    expect(wrapper.text()).not.toContain('Director')
  })

  it('summarises rather than listing when a stage has several people', () => {
    const wrapper = mountCell({
      status: 'in_progress',
      current_routing_order: 1,
      participants: [
        { id: 1, routing_order: 1, label: 'A', email: 'a@x.test' },
        { id: 2, routing_order: 1, label: 'B', email: 'b@x.test' },
      ],
    })

    expect(wrapper.text()).toContain('signing.waiting_on_count')
  })

  it('names nobody once the document is finished', () => {
    const wrapper = mountCell({
      status: 'completed',
      current_routing_order: null,
      participants: [{ id: 1, routing_order: 1, label: 'Line manager', email: 'm@x.test' }],
    })

    expect(wrapper.text()).not.toContain('Line manager')
  })

  it('survives a row with no routing at all', () => {
    expect(() => mountCell(null)).not.toThrow()
  })
})

describe('table wiring', () => {
  it('registers a renderer for the signing column type', () => {
    // The column is emitted by useTableState with type `signing_status`; if
    // this map has no entry the table silently falls back to plain text and
    // renders "[object Object]".
    expect(submissionFieldComponents.signing_status).toBe(OpenSigningStatus)
  })
})

describe('signing dashboard translations', () => {
  it('ships every status and timeline string in both languages', () => {
    for (const status of ROUTING_STATUSES) {
      expect(he.signing.status[status], `he.${status}`).toBeTruthy()
      expect(en.signing.status[status], `en.${status}`).toBeTruthy()
    }

    expect(Object.keys(he.signing.timeline).sort()).toEqual(Object.keys(en.signing.timeline).sort())
    expect(Object.keys(he.signing.timeline.detail).sort())
      .toEqual(Object.keys(en.signing.timeline.detail).sort())
  })
})

describe('copy-only recipients in the timeline', () => {
  it('does not describe a copied recipient as having approved anything', async () => {
    const SigningTimeline = (await import('../../components/signing/SigningTimeline.vue')).default

    const wrapper = mount(SigningTimeline, {
      props: {
        signing: {
          status: 'completed',
          current_routing_order: null,
          started_at: '2024-01-01T10:00:00Z',
          participants: [
            {
              id: 1,
              routing_order: 1,
              label: 'Line manager',
              email: 'm@x.test',
              action: 'approve',
              status: 'completed',
              decision: 'approved',
              acted_at: '2024-01-02T10:00:00Z',
            },
            {
              id: 2,
              routing_order: 2,
              label: 'Archive',
              email: 'a@x.test',
              action: 'cc',
              status: 'completed',
              decision: null,
              acted_at: null,
              invited_at: '2024-01-02T10:05:00Z',
            },
          ],
        },
        formId: 1,
        submissionId: 1,
        canManage: false,
      },
      global: {
        stubs: {
          ...stubs,
          SigningStatusBadge: true,
          UButton: true,
          UModal: true,
          UFormField: true,
          UInput: true,
        },
        mocks,
      },
    })

    // A cc recipient is complete the moment the chain reaches them, because it
    // never waits for them. Saying they "completed" the step would state that
    // they agreed to something they were only sent.
    const archiveRow = wrapper.text().slice(wrapper.text().indexOf('Archive'))

    expect(archiveRow).toContain('signing.timeline.detail.copied')
    expect(archiveRow).not.toContain('signing.timeline.detail.completed')
  })
})

describe('integrity warning', () => {
  const mountTimeline = async (signing: Record<string, unknown>) => {
    const SigningTimeline = (await import('../../components/signing/SigningTimeline.vue')).default

    return mount(SigningTimeline, {
      props: { signing, formId: 1, submissionId: 1, canManage: false },
      global: {
        stubs: { ...stubs, SigningStatusBadge: true, UButton: true, UModal: true, UFormField: true, UInput: true },
        mocks,
      },
    })
  }

  const base = {
    status: 'completed',
    current_routing_order: null,
    started_at: '2024-01-01T10:00:00Z',
    participants: [{
      id: 1, routing_order: 1, label: 'Line manager', email: 'm@x.test',
      action: 'approve', status: 'completed', decision: 'approved',
      acted_at: '2024-01-02T10:00:00Z',
    }],
  }

  it('warns the owner when the record cannot be verified', async () => {
    const wrapper = await mountTimeline({ ...base, integrity: { intact: false, checked: 1, broken_at: 1 } })

    // They need to know before they act on the document, not after they have
    // printed it and relied on it.
    expect(wrapper.text()).toContain('signing.timeline.integrity_broken')
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
  })

  it('says nothing at all when the record is intact', async () => {
    const wrapper = await mountTimeline({ ...base, integrity: { intact: true, checked: 1, broken_at: null } })

    expect(wrapper.text()).not.toContain('signing.timeline.integrity_broken')
  })

  it('does not raise an alarm when nothing was checked', async () => {
    // A payload with no integrity block — an older client, or a chain with
    // nothing sealed yet — is not evidence of tampering.
    const wrapper = await mountTimeline(base)

    expect(wrapper.text()).not.toContain('signing.timeline.integrity_broken')
  })
})

describe('integrity reason', () => {
  const mountWith = async (integrity: Record<string, unknown>) => {
    const SigningTimeline = (await import('../../components/signing/SigningTimeline.vue')).default

    return mount(SigningTimeline, {
      props: {
        signing: {
          status: 'completed',
          current_routing_order: null,
          started_at: '2024-01-01T10:00:00Z',
          integrity,
          participants: [{
            id: 1, routing_order: 1, label: 'Line manager', email: 'm@x.test',
            action: 'approve', status: 'completed', decision: 'approved',
            acted_at: '2024-01-02T10:00:00Z',
          }],
        },
        formId: 1,
        submissionId: 1,
        canManage: false,
      },
      global: {
        stubs: { ...stubs, SigningStatusBadge: true, UButton: true, UModal: true, UFormField: true, UInput: true },
        mocks,
      },
    })
  }

  it('says the document changed when that is what happened', async () => {
    const wrapper = await mountWith({ intact: false, checked: 1, reason: 'content_changed' })

    // "The record was rewritten" and "the document has changed since it was
    // signed" are different problems with different remedies.
    expect(wrapper.text()).toContain('signing.timeline.integrity_content_changed')
    expect(wrapper.text()).not.toContain('signing.timeline.integrity_broken')
  })

  it('says the chain is broken when that is what happened', async () => {
    const wrapper = await mountWith({ intact: false, checked: 1, reason: 'chain_broken' })

    expect(wrapper.text()).toContain('signing.timeline.integrity_broken')
  })
})

describe('downloading every version of a routed document', () => {
  const mountTimelineFor = async (canManage: boolean) => {
    const SigningTimeline = (await import('../../components/signing/SigningTimeline.vue')).default

    return mount(SigningTimeline, {
      props: {
        signing: {
          status: 'completed',
          current_routing_order: null,
          started_at: '2024-01-01T10:00:00Z',
          participants: [],
        },
        formId: 7,
        submissionId: 9,
        canManage,
      },
      global: {
        stubs: {
          ...stubs,
          SigningStatusBadge: true,
          UModal: true,
          UFormField: true,
          UInput: true,
          UButton: {
            props: ['loading'],
            template: '<button :data-loading="loading" @click="$emit(\'click\')"><slot /></button>',
          },
        },
        mocks,
      },
    })
  }

  it('offers the owner every version, not only the final one', async () => {
    const wrapper = await mountTimelineFor(true)

    expect(wrapper.text()).toContain('signing.timeline.download_all')
  })

  it('does not offer chain controls to somebody who cannot manage the document', async () => {
    const wrapper = await mountTimelineFor(false)

    expect(wrapper.text()).not.toContain('signing.timeline.download_all')
  })
})
