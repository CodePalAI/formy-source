// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import DraftFormNotice from '~/components/pages/DraftFormNotice.vue'

// The footer pulls in the auth stack; it is the same footer NotFoundForm has.
// UButton renders its route as a plain link here, so the test reads where it goes.
const UButton = defineComponent({
  props: { to: { type: Object, default: null } },
  setup: (props, { slots, attrs }) => () => h('a', { ...attrs, href: props.to ? useRouter().resolve(props.to).href : undefined }, slots.default?.()),
})
const global = { stubs: { SiteFooter: true, UButton } }

const text = (wrapper: { element: Element }) => (wrapper.element.textContent || '').replace(/\s+/g, ' ').trim()

describe('DraftFormNotice', () => {
  it('tells a respondent the form is not open yet, with nothing to act on', async () => {
    const wrapper = await mountSuspended(DraftFormNotice, { global })
    expect(text(wrapper)).toContain('הטופס הזה עוד לא פתוח למילוי')
    expect(text(wrapper)).toContain('פנו למי ששלח לכם את הקישור')
    expect(text(wrapper)).not.toContain('טיוטה')
    expect(wrapper.find('[data-testid="draft-form-publish"]').exists()).toBe(false)
  })

  it('hands an editor the way to publish', async () => {
    const wrapper = await mountSuspended(DraftFormNotice, { props: { canEdit: true, slug: 'my-form' }, global })
    expect(text(wrapper)).toContain('הטופס עדיין בטיוטה')
    const hrefs = wrapper.findAll('a').map(link => link.attributes('href'))
    expect(hrefs).toContain('/forms/my-form/show/share')
    expect(hrefs).toContain('/forms/my-form/edit')
  })

  it('stays neutral when told it can edit but not which form', async () => {
    const wrapper = await mountSuspended(DraftFormNotice, { props: { canEdit: true }, global })
    expect(text(wrapper)).toContain('הטופס הזה עוד לא פתוח למילוי')
    expect(wrapper.find('[data-testid="draft-form-publish"]').exists()).toBe(false)
  })
})
