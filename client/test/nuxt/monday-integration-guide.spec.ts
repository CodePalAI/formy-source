import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type Component, type PropType } from 'vue'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import MondayIntegrationBody from '../../components/pages/integrations/MondayIntegrationBody.vue'
import MakeIntegrationBody from '../../components/pages/integrations/MakeIntegrationBody.vue'
import WebhookIntegrationBody from '../../components/pages/integrations/WebhookIntegrationBody.vue'
import { getIntegrationFaqs } from '../../data/seo/integration-faqs.js'
import {
  MONDAY_BLUEPRINT_FILE_NAME,
  MONDAY_BLUEPRINT_PATH,
  MONDAY_BLUEPRINT_SIZE_LABEL,
  MONDAY_GUIDE_SLUG,
  MONDAY_REFERRAL_DISCLOSURE,
  MONDAY_REFERRAL_URL,
} from '../../lib/integrations/monday.js'

/**
 * The monday.com guide, mounted. These are the promises a monday user acts
 * on: where the scenario file is, what Formy sends and when, how long the PDF
 * link lives, which labels to look for in Make, and that the partner link is
 * disclosed where it is offered.
 */

const actor = vi.hoisted(() => ({
  authenticated: false,
  local: false,
  selfHosted: false,
  registration: false,
}))

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
mockNuxtImport('useFeatureFlag', () => (name: string) =>
  name === 'self_hosted' ? actor.selfHosted : actor.registration)

type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string> }
const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots, attrs }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
    return h('a', { ...attrs, href: path + query }, slots.default?.())
  },
})
const IconStub = defineComponent({
  name: 'UIcon',
  props: { name: { type: String, default: '' } },
  setup: (props, { attrs }) => () => h('span', { ...attrs, 'data-icon': props.name }),
})

const wrappers: ReturnType<typeof mount>[] = []
function mountGuide() {
  const wrapper = mount(MondayIntegrationBody, {
    global: { stubs: { NuxtLink: LinkStub, UIcon: IconStub } },
  })
  wrappers.push(wrapper)
  return wrapper
}

const text = (value: string) => value.replace(/\s+/g, ' ').trim()

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false, selfHosted: false, registration: false })
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('monday.com guide body', () => {
  it('answers first, shows the route, and offers the scenario and a start in Formy', () => {
    const wrapper = mountGuide()
    const article = wrapper.get('article')

    expect(article.attributes('dir')).toBe('rtl')
    expect(text(article.find('p').text())).toMatch(/^כן, אפשר לחבר טופס Formy ל-monday\.com\. החיבור עובר דרך Make/)

    const route = wrapper.get('ol[aria-label="הדרך של כל תגובה"]')
    expect(route.findAll('li').map(node => node.find('[dir="ltr"]').text())).toEqual(['Formy', 'Make', 'monday.com'])
    expect(route.findAll('[data-icon]').every(icon => icon.attributes('aria-hidden') === 'true')).toBe(true)

    const register = wrapper.findAll('a').filter(link => link.attributes('href')?.startsWith('/register'))
    expect(register.map(link => link.attributes('href'))).toEqual([
      '/register?ref=guide_monday_integration',
      '/register?ref=guide_monday_integration_final',
    ])
    expect(register.every(link => text(link.text()) === 'יצירת טופס ב-Formy')).toBe(true)
  })

  it('serves the blueprint as a plain download everywhere it is offered', () => {
    const downloads = mountGuide().findAll('a[download]')

    expect(downloads.length).toBeGreaterThanOrEqual(3)
    for (const link of downloads) {
      expect(link.attributes('href')).toBe(MONDAY_BLUEPRINT_PATH)
      expect(link.attributes('download')).toBe(MONDAY_BLUEPRINT_FILE_NAME)
      expect(link.attributes('type')).toBe('application/json')
    }
  })

  it('makes the blueprint a tile that names the file, its size and its two modules', () => {
    const tile = mountGuide().get('a.monday-file')

    expect(tile.attributes('href')).toBe(MONDAY_BLUEPRINT_PATH)
    expect(tile.attributes('download')).toBe(MONDAY_BLUEPRINT_FILE_NAME)
    expect(tile.get('.monday-file-name').attributes('dir')).toBe('ltr')
    expect(text(tile.text())).toContain(MONDAY_BLUEPRINT_FILE_NAME)
    expect(text(tile.text())).toContain(`JSON · ${MONDAY_BLUEPRINT_SIZE_LABEL}`)
    expect(text(tile.text())).toContain('Custom webhook › Create an Item')
  })

  it('shows one response becoming one board row, each column naming its source key', () => {
    const wrapper = mountGuide()
    const board = wrapper.get('.monday-board table')
    const headers = board.findAll('th').map(th => th.text().replace(/\s+/g, ' ').trim())

    expect(headers).toEqual(['שם הפריט value', 'סטטוס ערך קבוע', 'אימייל value', 'טלפון value', 'PDF pdf_url'])
    expect(board.findAll('th').every(th => th.attributes('scope') === 'col')).toBe(true)
    expect(board.findAll('tbody td').map(td => text(td.text()))).toEqual(['נועה לוי', 'חדש', 'noa@example.com', '050-0000000', 'מסמך חתום'])
    // The phone list carries the same item as label/value pairs.
    expect(wrapper.findAll('.monday-sheet-item dt').map(dt => dt.text())).toEqual(['שם הפריט', 'סטטוס', 'אימייל', 'טלפון', 'PDF'])
    expect(text(wrapper.get('.monday-badge').text())).toBe('נחתם')
  })

  it('keeps every Hebrew prefix on the line of the Latin word it belongs to', () => {
    const wrapper = mountGuide()
    const stranded: string[] = []
    const walker = document.createTreeWalker(wrapper.element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest('.monday-keep, code, .monday-ui, script, style')) continue
      const match = node.textContent?.match(/(?<![\u05D0-\u05EA])[\u05D0-\u05EA]{1,3}-[A-Za-z0-9]/)
      if (match) stranded.push(text(node.textContent || ''))
    }
    expect(stranded).toEqual([])
  })

  it('keeps word spaces around kept runs and each action label as one flex item', () => {
    const wrapper = mountGuide()

    expect(text(wrapper.text())).toContain('מ-Formy, ו-monday.com › Create an Item')
    for (const action of wrapper.findAll('.monday-action')) {
      const looseText = [...action.element.childNodes].filter(node => node.nodeType === 3 && node.textContent?.trim())
      expect(looseText, action.text()).toHaveLength(0)
    }
  })

  it('discloses the partner link right where it is offered', () => {
    const wrapper = mountGuide()
    const referrals = wrapper.findAll(`a[href="${MONDAY_REFERRAL_URL}"]`)

    expect(referrals).toHaveLength(1)
    const [link] = referrals
    expect(link.attributes('rel')).toBe('sponsored noopener')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.text()).toContain('(נפתח בלשונית חדשה)')

    const disclosure = wrapper.get('[data-testid="monday-referral-disclosure"]')
    expect(text(disclosure.text())).toBe(MONDAY_REFERRAL_DISCLOSURE)
    // Same block as the link, immediately after the sentence that carries it.
    expect(disclosure.element.previousElementSibling?.contains(link.element)).toBe(true)
  })

  it('promises the PDF only when the form opts in, and says how long the link lives', () => {
    const body = text(mountGuide().text())

    for (const phrase of [
      'צירוף לאוטומציות',
      'להוסיף קישור הורדה בלבד',
      'בלי ההגדרה הזו Formy לא שולחת קישור ל-PDF',
      'הקישור תקף 7 ימים מרגע השליחה',
      'HTTP › Download a file',
      'מודול monday.com בשם Add a File to a File Column Value',
      'הוא לא מצורף לשליחה של Formy ל-Make',
      'קובץ שהועתק ל-monday.com הוא הגרסה מרגע השליחה',
    ]) expect(body, phrase).toContain(phrase)
  })

  // 2026-11-20 (lane H, H1c; the coordinator's ruling of 08:46): monday.com is verdict 1 on the stricter reading, and
  // its API facts rested on one record read on 5 September (docs/integrations/monday-intake-readiness.mdx). The guide
  // states none of them: the reader checks the token's reach, and what a Files column does with a file, in
  // monday.com itself.
  it('states no monday.com API rule, and has the reader check them in monday.com instead', () => {
    const body = text(mountGuide().text())

    for (const phrase of [
      'לפני שמשתמשים בו, בדקו למה הוא נותן גישה',
      'כמה זמן הקובץ נשמר בעמודת Files, בודקים ב-monday.com',
      'בדקו שלמשתמש שהטוקן שלו מחובר ב-Make יש גישה ללוח',
      'מי שרוצה את המסמך עצמו בפריט מעתיק אותו לעמודת Files',
    ]) expect(body, phrase).toContain(phrase)
    expect(body).not.toMatch(/לתמיד|נותן גישה לכל מה שהמשתמש|הטוקן שייך למשתמש|ערכי הסטטוס שאתם שולחים|Make מקבלת עד 5MB/)
  })

  it('names the Make and monday.com controls the reader will see, isolated left-to-right', () => {
    const wrapper = mountGuide()
    const body = text(wrapper.text())

    for (const label of [
      'Import blueprint', 'Choose File', 'Webhooks › Custom webhook', 'Add', 'Detect new values',
      'Create an Item', 'Create a connection', 'Connection type', 'API key', 'Item Name', 'Run once',
      'Immediately as data arrives', 'Developers', 'API token',
    ]) expect(body, label).toContain(label)
    expect(body).not.toContain('Redetermine data structure')

    const latinChips = wrapper.findAll('.monday-ui').filter(chip => !/[\u0590-\u05FF]/.test(chip.text()))
    expect(latinChips.length).toBeGreaterThan(10)
    for (const chip of latinChips) {
      if (chip.text() === 'Make') continue
      expect(chip.attributes('dir'), chip.text()).toBe('ltr')
    }
  })

  it('renders exactly the FAQ the structured data describes', () => {
    const wrapper = mountGuide()
    const faq = wrapper.get('section[aria-labelledby="monday-faq-heading"]')
    const questions = faq.findAll('dt').map(node => text(node.text()))
    const answers = faq.findAll('dd').map(node => text(node.text()))
    const expected = getIntegrationFaqs(MONDAY_GUIDE_SLUG)

    expect(questions).toEqual(expected.map(item => item.question))
    expect(answers).toEqual(expected.map(item => item.answer))
  })

  it('never claims a native app, a directory listing, Formy-sent messages, payments or a certified signature', () => {
    const body = text(mountGuide().text())

    expect(body).toContain('אין ל-Formy אפליקציה בחנות האפליקציות של monday.com')
    expect(body).not.toMatch(/מחבר מובנה|אפליקציית Formy ב-monday|Formy שולחת (?:ב|ל)וואטסאפ|Formy שולחת ב-SMS|תשלום בטופס|סליקה|חתימה מאובטחת|Formy מספקת חתימה אלקטרונית מאושרת/)
    expect(body).toContain('Formy מספקת חתימה אלקטרונית עם תיעוד של תהליך החתימה, ואינה גורם מאשר')
  })

  it('draws no monday.com logo and labels its illustration as synthetic', () => {
    const wrapper = mountGuide()

    expect(wrapper.findAll('img')).toHaveLength(0)
    for (const svg of wrapper.findAll('svg')) expect(svg.attributes('aria-hidden')).toBe('true')

    const figcaption = text(wrapper.get('figcaption').text())
    expect(figcaption).toContain('המחשה עם נתונים לדוגמה')
    expect(wrapper.text()).toContain('noa@example.com')
  })

  it('sends a signed-in owner to the editor and a closed self-hosted visitor to log in', async () => {
    actor.local = true
    let wrapper = mountGuide()
    await nextTick()
    expect(wrapper.findAll('a').map(link => link.attributes('href'))).toContain('/forms-create?ref=guide_monday_integration')

    actor.local = false
    actor.selfHosted = true
    wrapper = mountGuide()
    await nextTick()
    const login = wrapper.findAll('a').filter(link => link.attributes('href')?.startsWith('/login'))
    expect(login.map(link => text(link.text()))).toEqual(['כניסה ליצירת טופס', 'כניסה ליצירת טופס'])
  })
})

/**
 * The guide is listed, so the two guides a monday.com user is most likely to
 * read first lead to it. Both name Make as the way there, never a Formy app.
 */
describe('the guides that lead to the monday.com guide', () => {
  const ButtonStub = defineComponent({
    name: 'UButton',
    setup: (_, { slots }) => () => h('a', slots.default?.()),
  })
  const mountBody = (component: Component) => {
    const wrapper = mount(component, {
      global: { stubs: { NuxtLink: LinkStub, UIcon: IconStub, UButton: ButtonStub } },
    })
    wrappers.push(wrapper)
    return wrapper
  }

  it.each([
    ['Make', MakeIntegrationBody, 'make-related-heading'],
    ['Webhook', WebhookIntegrationBody, 'webhook-related-heading'],
  ] as const)('the %s guide links to it once, from its related section, through Make', (_, component, heading) => {
    const wrapper = mountBody(component)
    const href = `/integrations/${MONDAY_GUIDE_SLUG}`

    expect(wrapper.findAll(`a[href="${href}"]`)).toHaveLength(1)
    const related = wrapper.get(`section[aria-labelledby="${heading}"]`)
    const link = related.get(`a[href="${href}"]`)
    const card = text(link.element.closest('p')?.parentElement?.textContent ?? '')

    expect(card).toContain('monday.com')
    expect(card).toContain('Make')
    expect(card).toContain('PDF החתום כשהטופס מגדיר זאת')
    expect(card).not.toMatch(/אפליקציה|מחבר מובנה|native/i)
  })

  it('has the Make guide name the same Make control the monday.com guide does', () => {
    const body = text(mountBody(MakeIntegrationBody).text())

    expect(body).toContain('Detect new values')
    expect(body).not.toContain('Redetermine data structure')
  })
})
