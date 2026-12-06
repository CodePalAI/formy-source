import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import { checkoutTrialRule, pricingTrialPromise } from '../../lib/billing/checkout-trial'
import { buildPlanCards, formatBulletList } from '../../lib/billing/plan-marketing'
import { FALLBACK_PLAN_MATRIX, normalizeMatrix, normalizeTier } from '../../lib/billing/plan-matrix'
import {
  FORMY_FACTS_REVIEWED_AT,
  FORMY_FACTS_REVIEWED_LADDER,
  SIGNING_STEPS_STORAGE_CAP,
  buildFactsPlanTable,
  buildFactsSoftwareApplication,
  entryPaidPrices,
  factsLadder,
} from '../../lib/seo/formy-facts.js'
import { whatsappContactUrl } from '../../lib/support/whatsapp.js'
import { FORMY_DESCRIPTION_HE, FORMY_FOUNDING_DATE, FORMY_OPERATOR_DISCLOSURE_HE, FORMY_OPERATOR_STATEMENT_EN, FORMY_OPERATOR_URL } from '../../data/formy-entity.js'
import { ADVA_BAR, TOMER_GAL } from '../../data/authors.js'
import { SOCIAL_PROFILES } from '../../data/social-profiles.js'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const plansPhp = read('../../../api/config/plans.php')
const llms = read('../../public/llms.txt')
const hebrew = JSON.parse(read('../../i18n/lang/he.json'))
const aboutSource = read('../../pages/about.vue')

const translate = (key: string, params: Record<string, unknown> = {}) => {
  const value = key.split('.').reduce<any>((node, part) => node?.[part], hebrew)
  if (typeof value !== 'string') throw new Error(`missing he.json key: ${key}`)
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}

const formatPrice = (value: number) => `₪${Number(value).toLocaleString('en-US')}`
const formatCount = (value: number) => Number(value).toLocaleString('en-US')
const tierName = (key: string) => translate(`pricing.plans.tiers.${key}.name`)

/** The display prices plans.php declares, read from the PHP source itself. */
function phpPrices() {
  const tiers: Record<string, { monthly: number | null, yearly: number | null }> = {}
  for (const key of FALLBACK_PLAN_MATRIX.tier_order) {
    const block = plansPhp.split(`'${key}' => [`)[1] ?? ''
    const price = block.match(/'price' => \[([\s\S]*?)\]/)?.[1] ?? ''
    const read = (cycle: string) => {
      const match = price.match(new RegExp(`'${cycle}' => (?:\\(float\\) env\\('[A-Z_]+',\\s*)?(\\d+|null)`))
      if (!match) throw new Error(`plans.php: no ${cycle} price for ${key}`)
      return match[1] === 'null' ? null : Number(match[1])
    }
    tiers[key] = { monthly: read('monthly'), yearly: read('yearly') }
  }
  const seat = (cycle: string) => Number(plansPhp.match(new RegExp(`EXTRA_SEAT_${cycle.toUpperCase()}_DISPLAY', (\\d+)`))?.[1])
  return { tiers, extraSeat: { monthly: seat('monthly'), yearly: seat('yearly') } }
}

const tiers = normalizeMatrix()
const table = buildFactsPlanTable({ tiers, tierName, formatPrice, formatCount })
const row = (key: string) => Object.fromEntries(table.columns.map((column, index) => [column.key, table.rows.find((r) => r.key === key)!.cells[index]]))

describe('the facts page and llms.txt cannot drift from plans.php', () => {
  const php = phpPrices()

  it('reads every price straight from plans.php into the offline matrix', () => {
    for (const key of FALLBACK_PLAN_MATRIX.tier_order) {
      expect(FALLBACK_PLAN_MATRIX.tiers[key as keyof typeof FALLBACK_PLAN_MATRIX.tiers].price, key).toEqual(php.tiers[key])
    }
    expect(FALLBACK_PLAN_MATRIX.extra_seat_price).toEqual(php.extraSeat)
  })

  it('keeps the reviewed date honest: the ladder on the page is the ladder that was reviewed', () => {
    // When this fails, pricing changed. Re-read /about and llms.txt against the
    // new ladder, then move FORMY_FACTS_REVIEWED_AT and the reviewed ladder in
    // lib/seo/formy-facts.js together.
    expect(factsLadder(tiers, FALLBACK_PLAN_MATRIX.extra_seat_price)).toEqual(FORMY_FACTS_REVIEWED_LADDER)
    expect(llms).toContain(`Checked on ${FORMY_FACTS_REVIEWED_AT}`)
  })

  it('states the signing-round storage cap the API enforces', () => {
    expect(read('../../../api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php'))
      .toContain(`'steps' => ['present', 'array', 'max:${SIGNING_STEPS_STORAGE_CAP}']`)
  })

  it.each(['lite', 'basic', 'pro'])('llms.txt quotes the %s price and allowance plans.php declares', (key) => {
    const { monthly, yearly } = php.tiers[key]
    const tier = normalizeTier(key)
    expect(llms).toContain(
      `${tier.name} (${tierName(key)}): ${formatPrice(monthly!)} a month billed monthly, or ${formatPrice(yearly!)} a month billed annually (${formatPrice(yearly! * 12)} a year). `
      + `${formatCount(tier.signedLimit!)} signed documents a month (${formatCount(tier.signedLimit! * 12)} a year on annual billing), `
      + `${formatCount(tier.includedSeats!)} member${tier.includedSeats === 1 ? '' : 's'} included.`,
    )
  })

  it('llms.txt quotes Free, Unlimited and the seat price from plans.php', () => {
    const free = normalizeTier('free')
    expect(php.tiers.free).toEqual({ monthly: 0, yearly: 0 })
    expect(llms).toContain(
      `Free (${tierName('free')}): ₪0, with no time limit. ${free.signedLimit} signed documents per calendar month, `
      + `up to ${free.fieldsPerForm} fields per form, up to ${free.maxSigningSteps} signing participants, ${free.aiGenerations} AI requests a month. No file-upload field.`,
    )
    expect(free.features.file_upload).toBe(false)
    expect(php.tiers.enterprise).toEqual({ monthly: null, yearly: null })
    expect(llms).toContain(`Unlimited (${tierName('enterprise')}): priced by quote.`)
    expect(llms).toContain(`${normalizeTier('enterprise').uploadMb}MB file size`)
    expect(llms).toContain(
      `Extra member beyond those included: ${formatPrice(php.extraSeat.monthly)} a month billed monthly, or ${formatPrice(php.extraSeat.yearly)} a month billed annually.`,
    )
  })

  it('llms.txt carries no shekel figure the ladder does not produce', () => {
    const allowed = new Set<string>()
    for (const { monthly, yearly } of Object.values(php.tiers)) {
      for (const value of [monthly, yearly, yearly === null ? null : yearly * 12]) {
        if (value !== null) allowed.add(formatPrice(value))
      }
    }
    allowed.add(formatPrice(php.extraSeat.monthly)).add(formatPrice(php.extraSeat.yearly))
    const quoted = llms.match(/₪\d{1,3}(?:,\d{3})*/g) ?? []
    expect(quoted.length).toBeGreaterThan(8)
    for (const price of quoted) expect(allowed, price).toContain(price)
    expect(llms).not.toMatch(/\$\d|\d+\s*(ILS|USD)\b/)
  })

  it('llms.txt points readers at the facts page and the pricing page', () => {
    expect(llms).toContain('(https://formy.co.il/about)')
    expect(llms).toContain('(https://formy.co.il/pricing)')
    expect(llms).toContain('(https://formy.co.il/features/ai-form-builder)')
  })
})

describe('the facts table', () => {
  it('shows the same prices the pricing page cards show', () => {
    const cards = buildPlanCards({
      tiersByKey: Object.fromEntries(tiers.map((tier) => [tier.key, tier])),
      t: translate,
      formatPrice,
      formatCount,
    })
    const monthly = row('monthly')
    const yearly = row('yearly')
    for (const card of cards) {
      if (card.isContactSales) {
        expect(monthly[card.key]).toBe('בהצעת מחיר')
        continue
      }
      expect(monthly[card.key]).toContain(card.monthlyPrice)
      expect(yearly[card.key]).toContain(card.yearlyPrice)
    }
  })

  it('reads every quota from the matrix, including pooled annual allowances', () => {
    expect(table.columns.map((column) => column.key)).toEqual(FALLBACK_PLAN_MATRIX.tier_order)
    expect(row('monthly')).toEqual({ free: '₪0', lite: '₪35 לחודש', basic: '₪89 לחודש', pro: '₪179 לחודש', enterprise: 'בהצעת מחיר' })
    expect(row('yearly').basic).toBe('₪74 לחודש · ₪888 לשנה')
    expect(row('signed')).toEqual({
      free: '5 בכל חודש קלנדרי',
      lite: '25 בחודש, או 300 לשנה בחיוב שנתי',
      basic: '150 בחודש, או 1,800 לשנה בחיוב שנתי',
      pro: '500 בחודש, או 6,000 לשנה בחיוב שנתי',
      enterprise: 'ללא מכסה',
    })
    expect(row('fields').free).toBe('עד 30')
    expect(row('participants')).toEqual({ free: 'עד 3', lite: 'עד 5', basic: 'עד 10', pro: 'עד 20 בסבב', enterprise: 'עד 20 בסבב' })
    expect(row('upload')).toEqual({ free: 'לא כלול', lite: 'עד 10MB לקובץ', basic: 'עד 25MB לקובץ', pro: 'עד 50MB לקובץ', enterprise: 'עד 100MB לקובץ' })
    expect(row('storage')).toEqual({ free: '50MB', lite: '500MB', basic: '5GB', pro: '20GB', enterprise: 'ללא מכסה' })
    expect(row('ai').pro).toBe('1,500')
  })

  it('follows a live price change instead of the fallback', () => {
    const live = normalizeMatrix({ ...FALLBACK_PLAN_MATRIX, tiers: { ...FALLBACK_PLAN_MATRIX.tiers, lite: { price: { monthly: 39, yearly: 32 } } } } as any)
    const liveTable = buildFactsPlanTable({ tiers: live, tierName, formatPrice, formatCount })
    expect(liveTable.rows[0].cells[1]).toBe('₪39 לחודש')
    expect(entryPaidPrices(live)).toEqual({ monthly: 39, yearly: 32 })
  })
})

describe('the facts structured data', () => {
  const app = buildFactsSoftwareApplication({
    origin: 'https://formy.test',
    pageUrl: 'https://formy.test/about',
    appName: 'Formy',
    description: 'desc',
    tiers,
    tierName,
  })

  it('offers exactly the published prices, with no quote-only tier and no rating', () => {
    const prices = app.offers.map((offer: any) => `${offer.name}=${offer.price}`)
    expect(prices).toEqual([
      'חינם=0',
      'לייט - חיוב חודשי=35', 'לייט - חיוב שנתי=29',
      'בייסיק - חיוב חודשי=89', 'בייסיק - חיוב שנתי=74',
      'פרו - חיוב חודשי=179', 'פרו - חיוב שנתי=149',
    ])
    for (const offer of app.offers) expect(offer.priceCurrency).toBe('ILS')
    expect(app).not.toHaveProperty('aggregateRating')
    expect(app).not.toHaveProperty('review')
    expect(app.provider).toEqual({ '@id': 'https://formy.test/#organization' })
  })
})

describe('/about renders the facts on the server', () => {
  const descriptor = parse(aboutSource).descriptor

  async function render(matrix: any = FALLBACK_PLAN_MATRIX) {
    const head: any[] = []
    let metadata: Record<string, any> = {}
    const normalized = Vue.computed(() => normalizeMatrix(matrix))
    const dependencies = {
      computed: Vue.computed,
      useI18n: () => ({ t: translate }),
      useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
      usePublicAssetUrl: () => (path: string) => path,
      usePlanMatrix: () => ({
        tiers: normalized,
        matrix: Vue.computed(() => matrix),
        extraSeatPrice: Vue.computed(() => matrix.extra_seat_price),
        formatPlanPrice: formatPrice,
      }),
      FORMY_FACTS_REVIEWED_AT,
      FORMY_DESCRIPTION_HE,
      FORMY_FOUNDING_DATE,
      FORMY_OPERATOR_URL,
      FORMY_OPERATOR_DISCLOSURE_HE,
      ADVA_BAR,
      TOMER_GAL,
      SOCIAL_PROFILES,
      checkoutTrialRule,
      pricingTrialPromise,
      formatBulletList,
      buildFactsPlanTable,
      buildFactsSoftwareApplication,
      entryPaidPrices,
      whatsappContactUrl,
      useOpnSeoMeta: (value: Record<string, any>) => { metadata = value },
      useHead: (value: any) => { head.push(value) },
      defineRouteRules: () => {},
    }
    const script = descriptor.scriptSetup!.content
      .replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')
    const names = [...script.matchAll(/^const (\w+)/gm)].map((match) => match[1])
    const page = new Function('dependencies', `
      const { ${Object.keys(dependencies).join(', ')} } = dependencies
      ${script}
      return { ${names.join(', ')} }
    `)(dependencies)
    const renderFn = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
    const app = Vue.createSSRApp({ setup: () => page, render: renderFn })
    const warnings: string[] = []
    app.config.warnHandler = (message) => { warnings.push(message) }
    app.component('NuxtLink', Vue.defineComponent({
      props: ['to'],
      setup: (props, { slots }) => () => Vue.h('a', { href: typeof props.to === 'string' ? props.to : `/${props.to.name}` }, slots.default?.()),
    }))
    // Nuxt Icon's <UIcon> in CSS mode: a span with the icon's class.
    app.component('UIcon', Vue.defineComponent({
      props: ['name'],
      setup: props => () => Vue.h('span', { class: ['iconify', props.name] }),
    }))
    const html = await renderToString(app)
    expect(warnings).toEqual([])
    const jsonLd = JSON.parse(head[0].script[0].innerHTML.value)
    return { html, metadata, jsonLd }
  }

  it('puts every price, the review date and one h1 in the server HTML', async () => {
    const { html } = await render()
    expect(html.match(/<h1/g)).toHaveLength(1)
    for (const price of ['₪35 לחודש', '₪29 לחודש · ₪348 לשנה', '₪179 לחודש', '₪149 לחודש · ₪1,788 לשנה', 'בהצעת מחיר']) {
      expect(html).toContain(price)
    }
    expect(html).toContain(`<time datetime="${FORMY_FACTS_REVIEWED_AT}">17 באוקטובר 2026</time>`)
    expect(html).toContain('<caption id="plans-table-caption"')
    expect(html).toContain('scope="row"')
    expect(html).toContain(translate('pricing.vat_note'))
    expect(html).toContain(translate('pricing.faq.items.trial.none_answer'))
    expect(html).toContain('us-east-1')
    expect(html).toContain('href="/pricing"')
  })

  it('opens with the entity description and lists the official profiles the Organization declares', async () => {
    const { html } = await render()
    expect(html).toContain(FORMY_DESCRIPTION_HE)
    for (const profile of SOCIAL_PROFILES) expect(html).toContain(`href="${profile.url}"`)
  })

  // The company section says it in Hebrew and holds the page's one followed
  // link to codepal.ai, in the same tab. The English sentence Meta checks the
  // WhatsApp display name against is in the site footer, on this page as on
  // every other (components/global/SiteFooter.vue), so the section no longer
  // repeats it in English (the rater's fix of 2026-11-04).
  it('says Formy is a product of CodePal, links codepal.ai, and leaves the English line to the footer', async () => {
    const { html } = await render()
    const company = html.slice(html.indexOf('id="company"'), html.indexOf('</section>', html.indexOf('id="company"')))
    expect(company).toMatch(new RegExp(`Formy היא מוצר של <a href="${FORMY_OPERATOR_URL}" rel="noopener"[^>]*>CodePal</a>, עוסק מורשה בישראל שמפעיל את השירות.`))
    expect(company).not.toContain('lang="en"')
    expect(company).not.toContain(FORMY_OPERATOR_STATEMENT_EN)
    expect(company.match(new RegExp(`href="${FORMY_OPERATOR_URL}"[^>]*>`))![0]).not.toContain('target=')
    expect(company).toContain('שותף מייסד ו-CTO של Formy, אחראי לעמודים שחתומים בשמו, וכלי AI עוזרים לו בטיוטות ובמחקר.')
    expect(company).toContain('עמודי התוכן שלנו שאינם חתומים בשם של אדם נכתבים בסיוע כלי AI, וכשבדקנו אותם מול המוצר, כתוב בהם מתי.')
    expect(company).not.toMatch(/עורך ומאשר|ערך ואישר/)
    expect(company).toContain('href="mailto:tomer@formy.co.il"')
    expect(read('../../components/global/SiteFooter.vue')).toContain('{{ FORMY_BY_OPERATOR_EN }} — {{ FORMY_NAME }} is a product of')
  })

  it('says who runs the service in its title and heading', async () => {
    const { html, metadata } = await render()
    const title = Vue.unref(metadata.title)
    expect(title).toContain('מי עומד מאחורי השירות')
    expect(title.length).toBeLessThanOrEqual(60)
    expect(html).toMatch(/<h1[^>]*>\s*השירות בעובדות: מי עומד מאחוריו, מה הוא עושה וכמה הוא עולה\s*<\/h1>/)
    expect(html).toContain('העמוד עודכן ב-<time datetime="2026-12-02">2 בדצמבר 2026</time>')
  })

  it('introduces the founders from the facts they supplied', async () => {
    const { html } = await render()
    const team = html.slice(html.indexOf('id="team"'), html.indexOf('</section>', html.indexOf('id="team"')))
    expect(team).toContain('את Formy הקימו תומר גל ואדוה בר, והיא נבנית היום בידי צוות קטן.')
    expect(team.match(/data-testid="about-founder"/g)).toHaveLength(2)
    expect(team).toContain(TOMER_GAL.summary)
    expect(team).toContain('href="/authors/tomer-gal"')
    expect(team).toContain(`id="${ADVA_BAR.anchor}"`)
    expect(team).toContain(ADVA_BAR.bio)
    // Her profile is linked as hers, not as the page's: rel="noopener", never "me".
    const linkedin = team.match(new RegExp(`<a href="${ADVA_BAR.linkedin}"([^>]*)>([\\s\\S]*?)</a>`))
    expect(linkedin).not.toBeNull()
    expect(linkedin![1]).toContain('rel="noopener"')
    expect(linkedin![1]).not.toMatch(/\bme\b/)
    expect(linkedin![1]).toContain('target="_blank"')
    expect(linkedin![2]).toContain('(נפתח בחלון חדש)')
    // Tomer Gal's own photo on his card, below the fold; none of Adva Bar until she supplies one.
    expect(team.match(/<img/g)).toHaveLength(1)
    expect(team).toMatch(new RegExp(`<img src="${TOMER_GAL.photo.jpg}" alt="${TOMER_GAL.photo.alt}" width="400" height="400"[^>]*loading="lazy"`))
    expect(team.slice(team.indexOf(`id="${ADVA_BAR.anchor}"`))).not.toContain('<img')
  })

  it('tells how Formy started in Tomer Gal\'s own words, and only what can be shown', async () => {
    const { html } = await render()
    const story = html.slice(html.indexOf('id="story"'), html.indexOf('</section>', html.indexOf('id="story"')))
    expect(story).toContain('התחלתי לבנות את Formy באפריל 2026.')
    expect(story).toContain('המשתמשים האמיתיים הראשונים היו חברות ביטוח, רופאים, עורכי דין ואנשים פרטיים.')
    // A capability the AI form builder proves, not a usage share nobody has measured.
    expect(story).toContain('היום אפשר לבנות טופס עם AI: מעלים טיוטה כתובה, קובץ PDF או קובץ אחר, ו-Formy בונה ממנו את הטופס.')
    expect(story).not.toContain('רוב המשתמשים')
    expect(story).toMatch(/<figcaption[^>]*>\s*תומר גל, שותף מייסד ו-CTO של Formy, בריאיון ב-<time datetime="2026-11-04">4 בנובמבר 2026<\/time>/)
    expect(story).toContain(`<time datetime="${FORMY_FOUNDING_DATE}">אפריל 2026</time>`)
    expect(story).toContain('href="/terms-conditions#ip-license"')
    expect(story).toContain('href="/open-source"')
  })

  it('says the admin interface is Hebrew, and that a form can be Hebrew or English', async () => {
    // There is no locale switch outside public forms and signing pages
    // (nuxt.config.ts, "Hebrew-only product mode").
    const { html } = await render()
    expect(html).toContain('ממשק הניהול של Formy בעברית.')
    expect(html).not.toContain('ממשק הניהול זמין בעברית ובאנגלית')
  })

  it('states the boundaries the claims guide requires, and no promotional slogans', async () => {
    const { html } = await render()
    expect(html).toContain('Formy אינה גורם מאשר')
    expect(html).toContain('לא זהות אזרחית')
    expect(html).toContain('כברירת מחדל בטפסים חדשים')
    expect(html).not.toMatch(/חינם להתחלה|התחילו בחינם|ללא קוד/)
  })

  it('states the trial exactly as the pricing FAQ does, from the live matrix', async () => {
    const checkout = await render({ ...FALLBACK_PLAN_MATRIX, trial: { days: 14, plans: { lite: { monthly: true, yearly: true }, basic: { monthly: true, yearly: false } } } })
    expect(checkout.html).toContain('ימי ניסיון חינם')
    expect(checkout.html).toContain(translate('pricing.faq.items.trial.checkout_answer', {
      days: 14,
      plans: translate('pricing.promise.some_paid_plans', { plans: formatBulletList([tierName('lite'), tierName('basic')]) }),
      cycle: '',
    }))
    const plan = await render({ ...FALLBACK_PLAN_MATRIX, trial: null, plan_trial: { days: 14, tier: 'basic', withheld: [] } })
    expect(plan.html).toContain(translate('pricing.faq.items.trial.plan_answer', { days: 14, plan: tierName('basic'), except: '' }))
  })

  it('describes the same entity and prices in its schema and meta description', async () => {
    const { jsonLd, metadata } = await render()
    const [page, software] = jsonLd['@graph']
    expect(page['@type']).toBe('AboutPage')
    // The page changed on 2026-11-04; its facts sheet was last checked on FORMY_FACTS_REVIEWED_AT.
    expect(page.dateModified).toBe('2026-12-02')
    expect(page.dateModified >= FORMY_FACTS_REVIEWED_AT).toBe(true)
    expect(page.mainEntity).toEqual({ '@id': software['@id'] })
    expect(software['@type']).toBe('SoftwareApplication')
    // The product's one node, shared with the home page (SEO + GEO plan item #41).
    expect(software['@id']).toBe('https://formy.test/#software-application')
    expect(software.description).toBe(FORMY_DESCRIPTION_HE)
    expect(software.alternateName).toBe('פורמי')
    expect(software.offers.map((offer: any) => offer.price)).toContain('29')
    expect(page.description).toBe(Vue.unref(metadata.description))
  })
})
