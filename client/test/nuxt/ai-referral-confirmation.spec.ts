import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import AiReferralConfirmation from '~/components/global/AiReferralConfirmation.vue'

const isAuthenticated = ref(false)
mockNuxtImport('useCurrentActor', () => () => ({ isAuthenticated }))

function setEntry(search: string) {
  window.history.replaceState({}, '', `/${search}`)
}

describe('AiReferralConfirmation', () => {
  beforeEach(() => {
    isAuthenticated.value = false
    sessionStorage.clear()
    localStorage.clear()
  })
  afterEach(() => setEntry(''))

  it('renders nothing for a normal visit', async () => {
    setEntry('')
    const wrapper = await mountSuspended(AiReferralConfirmation, { route: '/' })
    expect(wrapper.find('#ai-referral-title').exists()).toBe(false)
  })

  it('confirms the claims with live plan numbers for a ChatGPT visit', async () => {
    setEntry('?utm_source=chatgpt.com')
    const wrapper = await mountSuspended(AiReferralConfirmation, { route: '/' })
    expect(wrapper.find('#ai-referral-title').text()).toBe('הגעתם דרך ChatGPT? הנה העיקר בקצרה')
    const text = wrapper.text()
    expect(text).toContain('בעברית, מימין לשמאל')
    expect(text).toContain('בלי כרטיס אשראי')
    expect(text).toMatch(/מסלול בתשלום מ־₪\d+ לחודש/)
    expect(wrapper.find('a[href="/register?ref=ai_confirmation"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/features/digital-signature#legal"]').exists()).toBe(true)
    expect(sessionStorage.getItem('formy_ai_referral')).toBe('chatgpt')
  })

  it('stays dismissed once closed', async () => {
    setEntry('?utm_source=chatgpt.com')
    const wrapper = await mountSuspended(AiReferralConfirmation, { route: '/' })
    await wrapper.find('button[aria-label="סגירת ההודעה"]').trigger('click')
    expect(wrapper.find('#ai-referral-title').exists()).toBe(false)
    expect(localStorage.getItem('formy_ai_referral_dismissed')).toBe('1')
  })

  it('stays hidden for a signed-in visitor', async () => {
    isAuthenticated.value = true
    setEntry('?utm_source=chatgpt.com')
    const wrapper = await mountSuspended(AiReferralConfirmation, { route: '/' })
    expect(wrapper.find('#ai-referral-title').exists()).toBe(false)
  })
})
