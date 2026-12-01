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
  it('dates the check against the product and names who approved publication', async () => {
    const wrapper = await mountSuspended(ContentProvenanceNote, { props: { lastVerified: '2026-10-16' } })
    expect(text(wrapper)).toBe('תומר גל, שותף מייסד ו-CTO ב-Formy, כתב את העמוד, וכלי AI עזרו בטיוטה ובמחקר. הוא ערך ואישר אותו. העובדות על Formy נבדקו מול המוצר ב-16 באוקטובר 2026. איך אנחנו כותבים ומאשרים תוכן')
    expect(wrapper.find('time').attributes('datetime')).toBe('2026-10-16')
    expect(wrapper.findAll('a').map(link => link.attributes('href'))).toEqual(['/authors/tomer-gal', '/editorial-policy'])
    expect(wrapper.find('[data-testid="content-provenance-note"]').exists()).toBe(true)
  })

  it('claims no check when none is on record', async () => {
    const wrapper = await mountSuspended(ContentProvenanceNote, { props: { lastVerified: null } })
    expect(text(wrapper)).toBe('תומר גל, שותף מייסד ו-CTO ב-Formy, כתב את העמוד, וכלי AI עזרו בטיוטה ובמחקר. הוא ערך ואישר אותו. איך אנחנו כותבים ומאשרים תוכן')
    expect(wrapper.find('time').exists()).toBe(false)
  })

  it('says a generated cover before the approval', async () => {
    const wrapper = await mountSuspended(ContentProvenanceNote, { props: { extra: COVER_AI_DISCLOSURE } })
    expect(text(wrapper)).toBe('תומר גל, שותף מייסד ו-CTO ב-Formy, כתב את העמוד, וכלי AI עזרו בטיוטה ובמחקר. הוא ערך ואישר אותו. התמונה בראש העמוד נוצרה ב-AI. איך אנחנו כותבים ומאשרים תוכן')
  })

  it('renders nothing for an unknown author', async () => {
    const wrapper = await mountSuspended(ContentProvenanceNote, { props: { author: 'ai' } })
    expect(wrapper.find('[data-testid="content-provenance-note"]').exists()).toBe(false)
  })
})
