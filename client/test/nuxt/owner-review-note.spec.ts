// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import OwnerReviewNote from '~/components/global/OwnerReviewNote.vue'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'

// The dated line of a page Tomer Gal read and checked himself
// (data/seo/owner-reviews.js). The real registry is empty: no page has been
// reviewed yet, so these tests use one fixture review.
vi.mock('~/data/seo/owner-reviews.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/data/seo/owner-reviews.js')>()
  return {
    ...actual,
    OWNER_REVIEWS: Object.freeze({
      '/blog/reviewed': Object.freeze({ reviewedOn: '2026-11-12', reviewer: 'tomer-gal', note: 'בדקתי את הסכומים מול האתר של רשות המסים.' }),
    }),
  }
})

const { routeState } = vi.hoisted(() => ({ routeState: { value: { path: '/' } } }))
mockNuxtImport('useRoute', () => () => routeState.value)

beforeEach(() => {
  routeState.value = { path: '/' }
})

// The DOM's own text: html() pretty-prints, which adds spaces around comments.
const text = (wrapper: { element: Element }) => (wrapper.element.textContent || '').replace(/\s+/g, ' ').trim()

const LINE = 'תומר גל קרא ובדק את העמוד הזה ב-12 בנובמבר 2026. הערה: בדקתי את הסכומים מול האתר של רשות המסים.'

describe('OwnerReviewNote', () => {
  it('says who read and checked the page, and when', async () => {
    const wrapper = await mountSuspended(OwnerReviewNote, { props: { path: '/blog/reviewed' } })
    const note = wrapper.find('[data-testid="owner-review-note"]')
    expect(note.element.tagName).toBe('P')
    expect(text(wrapper)).toBe(LINE)
    expect(wrapper.find('time').attributes('datetime')).toBe('2026-11-12')
    expect(wrapper.find('a').attributes('href')).toBe('/authors/tomer-gal')
  })

  it('reads the current page when no path is given', async () => {
    routeState.value = { path: '/blog/reviewed/' }
    const wrapper = await mountSuspended(OwnerReviewNote)
    expect(text(wrapper)).toBe(LINE)
  })

  it('renders nothing on a page nobody reviewed', async () => {
    const wrapper = await mountSuspended(OwnerReviewNote, { props: { path: '/blog/not-reviewed' } })
    expect(wrapper.find('[data-testid="owner-review-note"]').exists()).toBe(false)
    expect(wrapper.element.nodeType).toBe(Node.COMMENT_NODE)
  })

  it('has an English wording for the developer docs', async () => {
    const wrapper = await mountSuspended(OwnerReviewNote, { props: { path: '/blog/reviewed', locale: 'en' } })
    const note = wrapper.find('[data-testid="owner-review-note"]')
    expect(note.attributes('lang')).toBe('en')
    expect(note.attributes('dir')).toBe('ltr')
    expect(text(wrapper)).toBe('Tomer Gal read and checked this page on 12 November 2026. Note: בדקתי את הסכומים מול האתר של רשות המסים.')
  })
})

describe('ContentProvenanceNote with a review on record', () => {
  it('adds the dated line after the approval', async () => {
    routeState.value = { path: '/blog/reviewed' }
    const wrapper = await mountSuspended(ContentProvenanceNote, { props: { lastVerified: '2026-11-10' } })
    expect(text(wrapper)).toBe(`תומר גל, שותף מייסד ו-CTO ב-Formy, כתב את העמוד, וכלי AI עזרו בטיוטה ובמחקר. הוא ערך ואישר אותו. העובדות על Formy נבדקו מול המוצר ב-10 בנובמבר 2026. ${LINE} איך אנחנו כותבים ומאשרים תוכן`)
    expect(wrapper.findAll('time').map(time => time.attributes('datetime'))).toEqual(['2026-11-10', '2026-11-12'])
  })

  it('leaves it out on other pages, and where the page shows it by its byline', async () => {
    routeState.value = { path: '/blog/not-reviewed' }
    const other = await mountSuspended(ContentProvenanceNote, { props: { lastVerified: '2026-11-10' } })
    expect(other.find('[data-testid="owner-review-note"]').exists()).toBe(false)
    expect(text(other)).toBe('תומר גל, שותף מייסד ו-CTO ב-Formy, כתב את העמוד, וכלי AI עזרו בטיוטה ובמחקר. הוא ערך ואישר אותו. העובדות על Formy נבדקו מול המוצר ב-10 בנובמבר 2026. איך אנחנו כותבים ומאשרים תוכן')

    routeState.value = { path: '/blog/reviewed' }
    const byline = await mountSuspended(ContentProvenanceNote, { props: { lastVerified: '2026-11-10', review: false } })
    expect(byline.find('[data-testid="owner-review-note"]').exists()).toBe(false)
  })
})
