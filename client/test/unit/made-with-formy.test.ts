import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BADGE_LANDING_REF,
  BADGE_PLACEMENTS,
  MADE_WITH_FORMY_PATH,
  badgeSignupRef,
  formBadgeCampaign,
  madeWithFormyUrl,
  showsFormyBadge,
} from '../../lib/forms/made-with-formy.js'
import { normalizeSignupRef } from '../../lib/auth/signup-ref'
import { FormMode, createFormModeStrategy } from '../../lib/forms/FormModeStrategy.js'
import { canonicalMarketingLocation } from '../../lib/seo/internal-ref.js'

/**
 * The "נוצר עם Formy" credit is the one place a respondent meets Formy as a
 * product. Before this loop existed it linked to the homepage with nothing
 * but `utm_source=form`: the homepage's own CTAs then replaced the visit with
 * `home_*` refs, so no signup ever named the badge, and nothing said which
 * form had sent the visitor.
 */
describe('the badge link', () => {
  const form = { id: 4821, slug: 'dr-cohen-clinic-intake-x1y2' }

  it.each(Object.entries(BADGE_PLACEMENTS))('tags the %s placement for both reports', (placement, target) => {
    const url = new URL(madeWithFormyUrl('https://formy.co.il/', placement, form))

    expect(url.origin + url.pathname).toBe(`https://formy.co.il${MADE_WITH_FORMY_PATH}`)
    expect(url.searchParams.get('ref')).toBe(target.ref)
    expect(url.searchParams.get('utm_source')).toBe('form')
    expect(url.searchParams.get('utm_medium')).toBe('badge')
    expect(url.searchParams.get('utm_content')).toBe(target.content)
    expect(url.searchParams.get('utm_campaign')).toBe('form_4821')
  })

  it('keeps the utm_content values the footer and focused button already sent', () => {
    expect(BADGE_PLACEMENTS.footer.content).toBe('powered_by_footer')
    expect(BADGE_PLACEMENTS.focused.content).toBe('powered_by_btn')
  })

  it('names the form by its numeric id, never by its title-derived slug', () => {
    const href = madeWithFormyUrl('https://formy.co.il', 'thank_you', form)

    expect(href).not.toContain('clinic')
    expect(formBadgeCampaign({ id: '17' })).toBe('form_17')
    for (const id of [undefined, null, 0, -3, 1.5, 'abc', Number.MAX_SAFE_INTEGER + 2]) {
      expect(formBadgeCampaign({ id }), String(id)).toBeNull()
    }
    expect(new URL(madeWithFormyUrl('https://formy.co.il', 'footer', null)).searchParams.has('utm_campaign')).toBe(false)
  })

  it('stays absolute, so it works inside embeds and on custom domains', () => {
    expect(madeWithFormyUrl('', 'footer')).toMatch(/^https:\/\/formy\.co\.il\/made-with-formy\?/)
    expect(madeWithFormyUrl('https://staging.formy.test///', 'focused')).toMatch(/^https:\/\/staging\.formy\.test\/made-with-formy\?/)
  })

  it('falls back to the footer placement for an unknown one', () => {
    expect(new URL(madeWithFormyUrl('https://formy.co.il', 'sidebar')).searchParams.get('ref')).toBe('badge_footer')
  })
})

describe('the ref the landing page forwards to signup', () => {
  it('is a ref the server records rather than withholding', () => {
    // SignupRefAttribution::FAMILIES and lib/auth/signup-ref.js both carry
    // `badge`; without it every badge signup would be `other_recorded`.
    for (const ref of [...Object.values(BADGE_PLACEMENTS).map((p) => p.ref), BADGE_LANDING_REF]) {
      expect(normalizeSignupRef(ref), ref).toBe(ref)
    }
  })

  it('survives the server: the landing is not a marketing page whose ?ref= is 301ed away', () => {
    expect(canonicalMarketingLocation(madeWithFormyUrl('https://formy.co.il', 'thank_you', { id: 9 }))).toBeNull()
  })

  it('passes a known placement through and nothing else', () => {
    expect(badgeSignupRef('badge_thank_you')).toBe('badge_thank_you')
    expect(badgeSignupRef(['badge_footer', 'home_hero'])).toBe('badge_footer')
    for (const value of [undefined, null, '', 'home_hero', 'badge_anything', 'BADGE_FOOTER', ['x'], 42]) {
      expect(badgeSignupRef(value), String(value)).toBe(BADGE_LANDING_REF)
    }
  })
})

/**
 * Plan gating. White-label is a paid feature (`remove_branding` sets the
 * form's `no_branding`); a form that paid to remove Formy must never show it,
 * and no preview inside the product shows it either.
 */
describe('where the credit appears', () => {
  const branded = { id: 1, no_branding: false }
  const whiteLabel = { id: 2, no_branding: true }

  it.each([
    [FormMode.LIVE, true],
    [FormMode.TEST, true],
    [FormMode.PREVIEW, false],
    [FormMode.PREFILL, false],
    [FormMode.EDIT, false],
    [FormMode.DEMO, false],
    [FormMode.TEMPLATE, false],
    [FormMode.READ_ONLY, false],
  ])('in %s mode a free-plan form shows it: %s', (mode, expected) => {
    const { showBranding } = createFormModeStrategy(mode).display

    expect(showsFormyBadge(branded, { showBranding })).toBe(expected)
  })

  it.each(Object.values(FormMode))('never on a white-label form (%s mode)', (mode) => {
    const { showBranding } = createFormModeStrategy(mode).display

    expect(showsFormyBadge(whiteLabel, { showBranding })).toBe(false)
  })

  it('needs a form', () => {
    expect(showsFormyBadge(null)).toBe(false)
  })
})

describe('the respondent renderers', () => {
  const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

  it('puts the invitation under the thank-you screen behind the shared gate', () => {
    const source = read('components/open/forms/OpenCompleteForm.vue')

    expect(source).toMatch(/<FormMadeWithInvite\s+v-if="showsMadeWithInvite"/)
    expect(source).toMatch(/showsFormyBadge\(props\.form,\s*\{\s*showBranding:\s*formManager\?\.strategy\?\.value\?\.display\?\.showBranding/)
  })

  it('asks once after sending: the footer credit and the focused button step aside', () => {
    expect(read('components/open/forms/OpenForm.vue')).toContain(':show-marketing="!form.no_branding && !isSubmitted"')
    expect(read('components/open/forms/OpenFormFocused.vue'))
      .toMatch(/<PoweredBy\s+v-if="!form\.no_branding && showBranding && !props\.formManager\?\.state\.isSubmitted"/)
  })
})
