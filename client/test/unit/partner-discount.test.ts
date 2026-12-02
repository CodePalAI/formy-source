import { describe, expect, it } from 'vitest'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import {
  checkoutDiscountFromBootstrap,
  partnerDiscountLine,
  partnerDisplayName,
  partnerOfferSide,
  readPartnerOffer,
} from '../../lib/billing/partner-discount'

const forumName = { he: 'פורום רואי חשבון', en: 'Forum CPA' }
const forumOffer = {
  partner_code: 'partner_forum_cpa',
  name: forumName,
  monthly: { percent: 30, payments: 4 },
  yearly: { percent: 10, payments: 1 },
}

function translate(messages: Record<string, unknown>, key: string, params: Record<string, unknown>) {
  const template = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], messages)
  expect(typeof template, key).toBe('string')
  return (template as string).replace(/\{(\w+)\}/g, (_, name) => String(params[name]))
}

describe('readPartnerOffer', () => {
  it('reads the offer the API returns', () => {
    expect(readPartnerOffer({ offer: forumOffer })).toEqual({
      partnerCode: 'partner_forum_cpa',
      name: forumName,
      monthly: { percent: 30, payments: 4 },
      yearly: { percent: 10, payments: 1 },
    })
  })

  it('keeps one side when the partner has a discount for one interval only', () => {
    expect(readPartnerOffer({ offer: { ...forumOffer, yearly: null } })).toMatchObject({
      monthly: { percent: 30, payments: 4 },
      yearly: null,
    })
  })

  it('reads no offer from nothing or from something malformed', () => {
    for (const response of [
      null,
      {},
      { offer: null },
      { offer: { ...forumOffer, partner_code: 'home_hero' } },
      { offer: { ...forumOffer, monthly: { percent: 100, payments: 4 }, yearly: { percent: 10, payments: 0 } } },
      { offer: { ...forumOffer, monthly: null, yearly: null } },
    ]) {
      expect(readPartnerOffer(response)).toBeNull()
    }
  })

  it('names the partner by its code when the API sends no name', () => {
    expect(readPartnerOffer({ offer: { ...forumOffer, name: null } })?.name).toEqual({
      he: 'partner_forum_cpa',
      en: 'partner_forum_cpa',
    })
    expect(readPartnerOffer({ offer: { ...forumOffer, name: { he: 'פורום' } } })?.name).toEqual({ he: 'פורום', en: 'פורום' })
  })
})

describe('partnerOfferSide and partnerDisplayName', () => {
  it('picks the cycle on screen and the page language', () => {
    const offer = readPartnerOffer({ offer: forumOffer })
    expect(partnerOfferSide(offer, false)).toEqual({ percent: 30, payments: 4 })
    expect(partnerOfferSide(offer, true)).toEqual({ percent: 10, payments: 1 })
    expect(partnerOfferSide(null, true)).toBeNull()
    expect(partnerDisplayName(forumName, 'he')).toBe('פורום רואי חשבון')
    expect(partnerDisplayName(forumName, 'en')).toBe('Forum CPA')
    expect(partnerDisplayName(forumName, 'fr')).toBe('פורום רואי חשבון')
  })
})

describe('checkoutDiscountFromBootstrap', () => {
  const partnerBootstrap = {
    transaction_id: 'txn_01',
    discount: { percent: 30, kind: 'partner', payments: 4, interval: 'monthly', partner: { code: 'partner_forum_cpa', name: forumName } },
  }

  it('reads a partner discount with the payments it covers', () => {
    expect(checkoutDiscountFromBootstrap(partnerBootstrap)).toEqual({
      percent: 30,
      kind: 'partner',
      payments: 4,
      yearly: false,
      partnerCode: 'partner_forum_cpa',
      name: forumName,
    })
  })

  it('reads the nonprofit / student discount as before', () => {
    expect(checkoutDiscountFromBootstrap({ transaction_id: 'txn_01', discount: { percent: 50, kind: 'student' } }))
      .toEqual({ percent: 50, kind: 'student' })
  })

  it('reads no discount without a transaction or with a malformed one', () => {
    expect(checkoutDiscountFromBootstrap({ ...partnerBootstrap, transaction_id: null })).toBeNull()
    expect(checkoutDiscountFromBootstrap({ transaction_id: 'txn_01', discount: null })).toBeNull()
    expect(checkoutDiscountFromBootstrap({ ...partnerBootstrap, discount: { ...partnerBootstrap.discount, payments: 0 } })).toBeNull()
    expect(checkoutDiscountFromBootstrap({ ...partnerBootstrap, discount: { ...partnerBootstrap.discount, partner: null } })).toBeNull()
  })
})

describe('partnerDiscountLine', () => {
  it('says the forum member benefit in Hebrew and English', () => {
    const monthly = partnerDiscountLine({ percent: 30, payments: 4, yearly: false, partner: 'פורום רואי חשבון' })
    expect(translate(he, monthly.key, monthly.params)).toBe('הטבה לחברי פורום רואי חשבון: 30% הנחה על 4 התשלומים החודשיים הראשונים')
    const yearly = partnerDiscountLine({ percent: 10, payments: 1, yearly: true, partner: 'Forum CPA' })
    expect(translate(en, yearly.key, yearly.params)).toBe('Forum CPA member benefit: 10% off the first year')
  })

  it('has every line in both languages, without guillemets', () => {
    for (const yearly of [false, true]) {
      for (const payments of [1, 3]) {
        const line = partnerDiscountLine({ percent: 20, payments, yearly, partner: 'X' })
        for (const messages of [he, en]) {
          expect(translate(messages, line.key, line.params)).not.toMatch(/[\u00AB\u00BB]/)
        }
      }
    }
    for (const key of ['partner_discount.checkout.after', 'partner_discount.checkout.after_trial']) {
      for (const messages of [he, en]) {
        expect(translate(messages, key, { line: 'L' })).toMatch(/^L\. /)
      }
    }
  })
})
