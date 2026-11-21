import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LegalUpdateSummary from '~/components/pages/legal/LegalUpdateSummary.vue'
import {
  LEGAL_UPDATE_2026_10,
  PRIVACY_UPDATE_LATER,
  PRIVACY_UPDATE_NOW,
  TERMS_UPDATE_LATER,
  TERMS_UPDATE_NOW,
} from '~/data/legal/legal-update-2026-10.js'

describe('legal update summary box', () => {
  it('is a labelled region with the update anchor the notice email links to', () => {
    const wrapper = mount(LegalUpdateSummary, {
      props: { now: PRIVACY_UPDATE_NOW, later: PRIVACY_UPDATE_LATER },
    })
    const region = wrapper.get('section#update-summary')
    expect(region.attributes('aria-labelledby')).toBe('update-summary-title')
    expect(wrapper.get('#update-summary-title').element.tagName).toBe('H2')
    expect(wrapper.get('#update-summary-title').text()).toBe('מה השתנה במסמך')
  })

  it('separates what is in force now from what takes effect later, with both dates', () => {
    const wrapper = mount(LegalUpdateSummary, {
      props: { now: PRIVACY_UPDATE_NOW, later: PRIVACY_UPDATE_LATER },
    })
    const headings = wrapper.findAll('h3').map(heading => heading.text())
    expect(headings).toEqual([
      `בתוקף מ-${LEGAL_UPDATE_2026_10.publishedHe}`,
      `ייכנס לתוקף ב-${LEGAL_UPDATE_2026_10.effectiveHe}`,
    ])
    const lists = wrapper.findAll('ul')
    expect(lists).toHaveLength(2)
    expect(lists[0].findAll('li')).toHaveLength(PRIVACY_UPDATE_NOW.length)
    expect(lists[1].findAll('li')).toHaveLength(PRIVACY_UPDATE_LATER.length)
    expect(wrapper.text()).toContain(`עד ${LEGAL_UPDATE_2026_10.effectiveHe} השינויים האלה עדיין לא חלים`)
  })

  it('links each item to its section by the item text, so every link names its target', () => {
    const wrapper = mount(LegalUpdateSummary, {
      props: { now: TERMS_UPDATE_NOW, later: TERMS_UPDATE_LATER },
    })
    const links = wrapper.findAll('a')
    expect(links.map(link => link.attributes('href'))).toEqual(
      [...TERMS_UPDATE_NOW, ...TERMS_UPDATE_LATER].map(item => item.to),
    )
    expect(links.map(link => link.text())).toEqual(
      [...TERMS_UPDATE_NOW, ...TERMS_UPDATE_LATER].map(item => item.text),
    )
  })
})
