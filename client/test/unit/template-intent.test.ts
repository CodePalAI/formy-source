import { describe, expect, it } from 'vitest'
import {
  HOME_TEMPLATE_REF_PATTERN,
  TEMPLATE_DETAIL_REF,
  buildAuthIntention,
  buildAuthSwitchTarget,
  homeTemplateRef,
  normalizeTemplateRef,
  parseAuthIntention,
} from '../../lib/auth/template-intent'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'

// A returning user with nothing specific to resume lands on the dashboard
// carrying the marker that asks routing to work out where they belong.
const DEFAULT_ENTRY = { name: 'home', query: { entry: 'default' } }

describe('bounded OAuth template transport', () => {
  it('retains template, comparison and paid interval across reload', () => {
    const intention = buildAuthIntention('/register?template=price-quote-form-template&ref=compare_jotform&plan=pro&yearly=true&email=private@example.test&redirect=/forms/private/edit&prompt=private')
    expect(intention).toBe('/register?template=price-quote-form-template&ref=compare_jotform&plan=pro&yearly=true')
    expect(parseAuthIntention(intention)).toEqual({
      template: 'price-quote-form-template', templateRef: 'compare_jotform',
      checkoutPlan: 'pro', checkoutYearly: 'true',
    })
  })

  it.each(['/forms/private/edit', '//evil.test/register', 'https://evil.test/register', '/register/../forms/private', '/register?template=a&template=b', '/register?template=../private', '/register?template=public?private', '/register?template=public%0A', '/register\n?template=public'])(
    'does not transport an unsafe path or ambiguous template: %s', (value) => {
      expect(parseAuthIntention(value).template).toBeUndefined()
    },
  )

  it('drops unknown metadata and never reconstructs absent context', () => {
    expect(parseAuthIntention(null)).toEqual({})
    expect(buildAuthIntention('/login?ref=private-person&invite_token=secret&plan=enterprise')).toBe('/login')
  })

  // Only the client's route carries a fragment; the server never sees one.
  it('reads the same intention with or without a URL fragment', () => {
    expect(buildAuthIntention('/register?template=price-quote-form-template#top'))
      .toBe('/register?template=price-quote-form-template')
    expect(parseAuthIntention('/register?plan=basic&yearly=true#pricing'))
      .toEqual({ checkoutPlan: 'basic', checkoutYearly: 'true' })
  })

  it.each(['features_send_for_signature', 'features_send_for_signature_final', 'compare_microsoft-forms', 'tools_signature_maker', TEMPLATE_DETAIL_REF])(
    'keeps the exact %s reference through auth switching and selected-template navigation', (ref) => {
      const template = 'employment-agreement-form-template'
      const intention = `/register?template=${template}&ref=${ref}`
      expect(buildAuthSwitchTarget('register', intention)).toEqual({
        name: 'login', query: { template, ref },
      })
      expect(parseAuthIntention(intention)).toEqual({ template, templateRef: ref })
      expect(resolvePostAuthDestination({ ...parseAuthIntention(intention), isNewUser: true })).toEqual({
        name: 'forms-create', query: { template, ref },
      })
      expect(resolvePostAuthDestination(parseAuthIntention(intention))).toEqual({
        name: 'forms-create', query: { template, ref },
      })
    },
  )

  it.each(['features_send_for_signature', 'features_send_for_signature_final', 'compare_microsoft-forms', 'tools_signature_maker'])(
    'does not retain %s on generic home, welcome or paid destinations', (ref) => {
      const intention = parseAuthIntention(`/register?ref=${ref}`)
      expect(resolvePostAuthDestination(intention)).toEqual(DEFAULT_ENTRY)
      expect(resolvePostAuthDestination({ ...intention, isNewUser: true })).toEqual({ name: 'forms-create' })
      const paid = resolvePostAuthDestination({
        ...parseAuthIntention(`/register?template=employment-agreement-form-template&ref=${ref}&plan=pro&yearly=true`),
        isNewUser: true,
      })
      expect(paid.name).toBe('redirect-checkout')
      expect(paid.query).not.toHaveProperty('ref')
      expect(paid.query).not.toHaveProperty('template')
    },
  )

  it.each([
    'features_send_for_signature_private',
    'features_send_for_signature_final_private',
    'features_send_for_signature&ref=features_send_for_signature_final',
    'compare_microsoft-forms_private',
    'compare_microsoft-forms&ref=compare_microsoft-forms',
    'tools_signature_maker_private',
    'tools_signature_maker&ref=tools_signature_maker',
    'template_detail',
    'templates_detail_private',
  ])('drops an unknown or repeated ref: %s', (ref) => {
    expect(parseAuthIntention(`/register?template=employment-confirmation-letter-template&ref=${ref}`))
      .toEqual({ template: 'employment-confirmation-letter-template' })
  })
})

describe('homepage per-template refs', () => {
  it('derives a stable snake_case ref per surface and slug', () => {
    expect(homeTemplateRef('start', 'health-declaration-form-template')).toBe('home_start_health_declaration_form_template')
    expect(homeTemplateRef('templates', 'form-101')).toBe('home_templates_form_101')
  })

  it.each([
    ['hero', 'work-log-form-template'],
    ['start', 'Work-Log'],
    ['start', '../private'],
    ['start', ''],
    ['templates', null],
  ])('refuses an unknown surface or unsafe slug: %s / %s', (surface, slug) => {
    expect(homeTemplateRef(surface as never, slug as never)).toBeNull()
  })

  it('carries a homepage template ref through auth into the selected template', () => {
    const template = 'work-completion-confirmation-form-template'
    const ref = homeTemplateRef('start', template)
    const intention = `/register?ref=${ref}&template=${template}`
    expect(parseAuthIntention(intention)).toEqual({ template, templateRef: ref })
    expect(resolvePostAuthDestination({ ...parseAuthIntention(intention), isNewUser: true })).toEqual({
      name: 'forms-create', query: { template, ref },
    })
  })

  it.each([
    'home_start_',
    'home_start_Work_log',
    'home_start_work__log',
    'home_start_work-log',
    'home_hero_work_log',
    'home_start_work_log\n',
    // 97 characters: one past what `users.signup_ref` stores.
    `home_start_${'a'.repeat(86)}`,
  ])('drops a ref outside the homepage shape: %s', (ref) => {
    expect(normalizeTemplateRef(ref)).toBeNull()
  })

  it('accepts a ref exactly as long as the server stores', () => {
    expect(normalizeTemplateRef(`home_start_${'a'.repeat(85)}`)).toHaveLength(96)
  })

  it('keeps the shape anchored so suffixes cannot ride along', () => {
    expect(HOME_TEMPLATE_REF_PATTERN.test('home_templates_all')).toBe(true)
    expect(HOME_TEMPLATE_REF_PATTERN.test('home_templates_all&ref=x')).toBe(false)
  })
})
