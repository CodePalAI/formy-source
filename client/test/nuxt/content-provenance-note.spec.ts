// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { COVER_AI_DISCLOSURE } from '~/lib/seo/ai-media.js'

// The "how this page was made" note (SEO + GEO plan item #6), as a reader
// and a crawler get it: one paragraph, the check date in a <time>, the
// approval as its own sentence, and links to the author and the policy.

// The DOM's own text: html() pretty-prints, which adds spaces around comments.
const text = (wrapper: { element: Element }) => (wrapper.element.textContent || '').replace(/\s+/g, ' ').trim()

describe('ContentProvenanceNote', () => {
  it('says on a byline page that he is responsible, dates the check, and links him and the policy', async () => {
    const wrapper = await mountSuspended(ContentProvenanceNote, { props: { lastVerified: '2026-10-16', byline: true } })
    expect(text(wrapper)).toBe('תומר גל, שותף מייסד ו-CTO ב-Formy, אחראי לעמוד הזה, וכלי AI עזרו בטיוטה ובמחקר. העובדות על Formy נבדקו מול המוצר ב-16 באוקטובר 2026. איך אנחנו כותבים תוכן')
    expect(wrapper.find('time').attributes('datetime')).toBe('2026-10-16')
    expect(wrapper.findAll('a').map(link => link.attributes('href'))).toEqual(['/authors/tomer-gal', '/editorial-policy'])
    expect(wrapper.find('[data-testid="content-provenance-note"]').attributes('data-note-kind')).toBe('responsible')
  })

  it('says on any other page only that it was written with AI assistance, with no name and no link to him', async () => {
    const wrapper = await mountSuspended(ContentProvenanceNote, { props: { lastVerified: null } })
    expect(text(wrapper)).toBe('העמוד נכתב בסיוע כלי AI. איך אנחנו כותבים תוכן')
    expect(wrapper.find('time').exists()).toBe(false)
    expect(wrapper.findAll('a').map(link => link.attributes('href'))).toEqual(['/editorial-policy'])
    expect(wrapper.find('[data-testid="content-provenance-note"]').attributes('data-note-kind')).toBe('impersonal')
  })

  it('says a generated cover after the AI line', async () => {
    const wrapper = await mountSuspended(ContentProvenanceNote, { props: { extra: COVER_AI_DISCLOSURE } })
    expect(text(wrapper)).toBe('העמוד נכתב בסיוע כלי AI. התמונה בראש העמוד נוצרה ב-AI. איך אנחנו כותבים תוכן')
  })

  it('adds his approval only on a page in data/seo/tomer-approvals.js', async () => {
    const approved = await mountSuspended(ContentProvenanceNote, { props: { path: '/templates/contract-addendum-form-template' } })
    expect(text(approved)).toBe('העמוד נכתב בסיוע כלי AI. תומר גל, שותף מייסד ו-CTO ב-Formy, אישר את פרסום העמוד ב-27 בנובמבר 2026. איך אנחנו כותבים תוכן')
    expect(approved.find('[data-testid="tomer-approval-line"] time').attributes('datetime')).toBe('2026-11-27')
    const reapproved = await mountSuspended(ContentProvenanceNote, { props: { path: '/templates/event-rsvp-form-template' } })
    expect(text(reapproved)).toBe('העמוד נכתב בסיוע כלי AI. תומר גל, שותף מייסד ו-CTO ב-Formy, אישר את פרסום העמוד ב-1 בדצמבר 2026. איך אנחנו כותבים תוכן')
    expect(reapproved.find('[data-testid="tomer-approval-line"] time').attributes('datetime')).toBe('2026-12-01')
    const other = await mountSuspended(ContentProvenanceNote, { props: { path: '/templates/job-application-form-template' } })
    expect(other.find('[data-testid="tomer-approval-line"]').exists()).toBe(false)
  })
})
