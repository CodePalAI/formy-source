import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { normalizeDocument } from '~/lib/studio/normalize'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import DocumentProposals from '~/components/studio/DocumentProposals.vue'

/**
 * A run's result nobody approved is a proposal (C's B-P03), not a version: the
 * form's page lists it apart, with its state, to look at and to download as
 * «… (הצעה)», and never offers to make it the form's version.
 */
const stubs = {
  UIcon: true,
  UButton: { props: ['label', 'loading', 'variant'], template: '<button type="button" v-bind="$attrs">{{ label }}</button>' },
  NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
}

const response = {
  document: {
    id: 'doc-1',
    versions: [{ id: 'v1', number: 1 }],
    proposals: [
      { id: 'p-old', state: 'not_approved', label_he: 'הצעה שלא אושרה', run: { id: 'run-1', instruction: 'שנו את המוסד לביטוח לאומי' }, created_at: '2026-10-19T10:00:00Z' },
      { id: 'p-new', state: 'pending', label_he: 'ממתינה לאישור', run: { id: 'run-2', instruction: 'החליפו את הלוגו' }, created_at: '2026-10-22T10:00:00Z' },
    ],
  },
}

describe('a form\'s proposals', () => {
  it('are read apart from its versions, newest first, with no number', () => {
    const doc = normalizeDocument(response) as any
    expect(doc.versions.map((version: any) => version.id)).toEqual(['v1'])
    expect(doc.proposals.map((proposal: any) => proposal.id)).toEqual(['p-new', 'p-old'])
    expect(doc.proposals[0]).toMatchObject({ isProposal: true, state: 'pending', label: 'ממתינה לאישור', run: { id: 'run-2' } })
    expect(normalizeDocument({ document: { id: 'doc-2' } })?.proposals).toEqual([])
  })

  it('say their state and change, and offer to look and download, never to restore', async () => {
    const doc = normalizeDocument(response) as any
    const wrapper = await mountSuspended(DocumentProposals, { props: { proposals: doc.proposals, when: (value: string) => value }, global: { stubs } })
    const item = wrapper.get('[data-testid="studio-doc-proposal-p-new"]')
    expect(item.text()).toContain('ממתינה לאישור')
    expect(item.find('a').attributes('data-to')).toContain('run-2')
    expect(wrapper.findAll('[data-testid^="studio-rollback-"]')).toHaveLength(0)

    await wrapper.get('[data-testid="studio-doc-proposal-download-p-new"]').trigger('click')
    expect((wrapper.emitted('download')?.[0]?.[0] as any).id).toBe('p-new')
    await wrapper.get('[data-testid="studio-doc-proposal-view-p-old"]').trigger('click')
    expect((wrapper.emitted('view')?.[0]?.[0] as any).id).toBe('p-old')
  })
})
