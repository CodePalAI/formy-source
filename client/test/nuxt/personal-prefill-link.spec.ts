import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import FormUrlPrefill from '../../components/open/forms/components/FormUrlPrefill.vue'
import he from '../../i18n/lang/he.json'

describe('personal prefill bookmarks', () => {
  it('includes the chosen name but not an unfilled required field', () => {
    const form = {
      id: 1, slug: 'report', share_url: 'https://example.test/forms/report',
      properties: [
        { id: 'reporter', name: 'דווח על ידי', type: 'text' },
        { id: 'amount', name: 'סכום', type: 'number', required: true },
      ],
    }
    const formData = { reporter: 'דנה לוי', amount: null }
    const wrapper = mount(FormUrlPrefill, {
      props: { form, formData },
      global: { stubs: {
        CopyContent: { props: ['content'], template: '<output>{{ content }}</output>' },
      } },
    })
    const url = new URL(wrapper.get('output').text())
    expect(url.origin + url.pathname).toBe(form.share_url)
    expect([...url.searchParams.entries()]).toEqual([['reporter', 'דנה לוי']])
    expect(formData).toEqual({ reporter: 'דנה לוי', amount: null })
    expect(he.forms.share.url_prefill.how_body).toContain('מלאו רק את השדות שתרצו שיופיעו מראש בקישור')
    expect(he.forms.share.url_prefill.how_body).toContain('השאירו את שאר השדות ריקים')
    wrapper.unmount()
  })
})
