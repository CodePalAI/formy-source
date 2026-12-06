import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ownTemplateContentHe } from '../support/template-content.js'
import { getToolFunnelStep } from '../../data/seo/tool-funnel.js'
import { buildAuthIntention, buildAuthSwitchTarget, parseAuthIntention } from '../../lib/auth/template-intent.js'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination.js'

// A returning user with nothing specific to resume lands on the dashboard
// carrying the marker that asks routing to work out where they belong.
const DEFAULT_ENTRY = { name: 'home', query: { entry: 'default' } }

const template = 'price-quote-form-template'
const ref = 'tools_price_quote_generator'
const intention = `/register?template=${template}&ref=${ref}`
// Plain JS reaches tsc untyped: the records as `{}`, and resolvePostAuthDestination's
// parameter as its `= null` defaults, which a parsed intent's strings don't fit.

describe('quote acceptance handoff', () => {
  it('preserves the selected quote through login, registration and post-auth navigation', () => {
    expect(buildAuthIntention(`${intention}&customer=private&amount=123&pdf=private`)).toBe(intention)
    expect(buildAuthSwitchTarget('register', intention)).toEqual({
      name: 'login', query: { template, ref },
    })
    expect(buildAuthSwitchTarget('login', intention.replace('/register', '/login'))).toEqual({
      name: 'register', query: { template, ref },
    })
    expect(resolvePostAuthDestination({ ...parseAuthIntention(intention), isNewUser: true } as any))
      .toEqual({ name: 'forms-create', query: { template, ref } })
    expect(resolvePostAuthDestination(parseAuthIntention(intention) as any))
      .toEqual({ name: 'forms-create', query: { template, ref } })
  })

  it.each([
    'tools_price_quote_generator_private',
    'tools_price_quote_generator&ref=tools_price_quote_generator',
  ])('rejects unrecognized or duplicate quote refs: %s', (reference) => {
    expect(parseAuthIntention(`/register?template=${template}&ref=${reference}`)).toEqual({ template })
  })

  it('does not turn a quote ref into a template selection or override paid and invitation intent', () => {
    const refOnly = parseAuthIntention(`/register?ref=${ref}`)
    expect(resolvePostAuthDestination(refOnly as any)).toEqual(DEFAULT_ENTRY)
    expect(resolvePostAuthDestination({ ...refOnly, isNewUser: true } as any)).toEqual({ name: 'forms-create' })
    expect(resolvePostAuthDestination({ ...parseAuthIntention(intention), isInvited: true } as any))
      .toEqual({ name: 'home' })
    expect(resolvePostAuthDestination({
      ...parseAuthIntention(`${intention}&plan=pro&yearly=true`), isNewUser: true,
    } as any)).toMatchObject({ name: 'redirect-checkout', query: { plan: 'pro', yearly: 'true' } })
  })

  it('ships the quote without a signature or a signing round, with one customer email a round can use', () => {
    const quote = (ownTemplateContentHe as Record<string, any>)[template]
    const fields: any[] = quote.structure.properties
    expect(fields.filter(field => field.type === 'signature')).toEqual([])
    expect(fields).toHaveLength(26)
    expect(fields.filter(field => field.type === 'email')).toEqual([
      expect.objectContaining({ id: 'pq-client-email', name: 'מייל', required: true }),
    ])
    expect(fields.find(field => field.id === 'pq-client-name').type).toBe('text')
    expect(fields.find(field => field.id === 'pq-vat').type).toBe('computed')
    expect(fields.find(field => field.id === 'pq-total').type).toBe('computed')
    expect(quote.structure.signing_flow_enabled).not.toBe(true)
  })

  it('tells the acceptance story truthfully: the business fills the quote, the customer decides in a signing round', () => {
    const hebrew = (ownTemplateContentHe as Record<string, any>)[template]
    expect(hebrew.description).toContain('את הטופס ממלא העסק, לא הלקוח')
    expect(hebrew.description).toContain('אם הוספתם לטופס סבב חתימות, הלקוח מקבל מייל עם קישור אישי')
    expect(hebrew.description).toContain('כשהסבב נגמר, Formy מצרפת את ה-PDF החתום למייל שהלקוח מקבל')
    expect(hebrew.description).toContain('Formy לא מפיקה קבלות. ממסלול בייסיק יש ב-Formy חיבור למורנינג (חשבונית ירוקה)')
    expect(hebrew.description).toContain('חיבור חשבון Morning נעשה באישור מייל מ-Morning')
    expect(hebrew.description).not.toContain('לא מפיקה חשבוניות')
    expect(hebrew.description).toContain('אין בתבנית גביית מקדמה או תשלום')
    expect(hebrew.description).toContain('/tools/price-quote-generator')
    expect(hebrew.structure.properties.find((field: any) => field.id === 'pq-intro').content)
      .toContain('בלי סבב כזה, הורידו את ה-PDF בעמוד הבא ושלחו אותו בעצמכם')
    expect(hebrew.short_description).toContain('הלקוח יכול לאשר אותה או לחתום עליה מקישור במייל')
    expect(hebrew.seo_description).toContain('אם מוסיפים סבב חתימות, הלקוח מאשר או חותם עליה מקישור במייל')
    expect(JSON.stringify(hebrew.structure)).not.toContain('־PDF')
    const questions = JSON.stringify(hebrew.questions)
    expect(questions).toContain('שתיקה אינה אישור')
    expect(questions).toContain('וכשהסבב מסתיים הוא מקבל מייל עם ה-PDF החתום מצורף')
    const copy = JSON.stringify(hebrew)
    expect(copy).not.toContain('חתימת הספק')
    expect(copy).not.toContain('אפשר אפילו לגבות תשלום או מקדמה באותו טופס')
    const generator = readFileSync(new URL('../../pages/tools/price-quote-generator.vue', import.meta.url), 'utf8')
    expect(generator).toContain('שמירת ההצעה בטופס אינה חתימת הלקוח')
    expect(generator).toContain('to="/features/quote-acceptance"')
  })

  it('uses the existing funnel without a second signup or an automatic payment promise', () => {
    const step = getToolFunnelStep('price-quote-generator')
    expect(step.cta.to).toBe('/features/quote-acceptance')
    expect(step.signup).toBeNull()
    expect(step.body).toContain('שמירת ההצעה בטופס אינה אישור הלקוח')
    expect(step.body).toContain('אינם מועברים אוטומטית')
    expect(step.body).toContain('תשלום וחשבוניות מטופלים בנפרד')
  })

  it('keeps the client and server transport on the same existing quote ref', () => {
    const server = readFileSync(new URL('../../../api/app/Service/Forms/TemplateSourceAttribution.php', import.meta.url), 'utf8')
    expect(server.match(/'tools_price_quote_generator'/g)).toHaveLength(1)
    expect(parseAuthIntention(intention)).toEqual({ template, templateRef: ref })
  })
})
