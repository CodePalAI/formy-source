import { describe, expect, it } from 'vitest'
import {
  CREDITED_REF_STORAGE_KEY,
  carriedCreditedRef,
  creditedRefFromHash,
  creditedRefFromQuery,
  rememberCreditedRef,
  rememberCreditedRefFromLocation,
  signupRefForRequest,
  signupRefForSearch,
} from '../../lib/auth/credited-ref'

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, String(value)) },
    items,
  }
}

const throwingStorage = {
  getItem: () => { throw new Error('blocked') },
  setItem: () => { throw new Error('blocked') },
}

describe('credited ref carry', () => {
  it('reads one credited ref from the query and nothing else', () => {
    expect(creditedRefFromQuery('Partner_Example')).toBe('partner_example')
    expect(creditedRefFromQuery(['referral_k7m2q9'])).toBe('referral_k7m2q9')
    expect(creditedRefFromQuery(['partner_a', 'partner_b'])).toBeNull()
    expect(creditedRefFromQuery('home_hero')).toBeNull()
    expect(creditedRefFromQuery('partner')).toBeNull()
    expect(creditedRefFromQuery('partner_a@example.test')).toBeNull()
    expect(creditedRefFromQuery(undefined)).toBeNull()
  })

  it('keeps the newest partner or referral ref for the tab and ignores CTA refs', () => {
    const storage = memoryStorage()
    expect(rememberCreditedRef('home_hero', storage)).toBeNull()
    expect(storage.items.size).toBe(0)
    expect(rememberCreditedRef('partner_example', storage)).toBe('partner_example')
    expect(rememberCreditedRef('home_hero', storage)).toBeNull()
    expect(carriedCreditedRef(storage)).toBe('partner_example')
    rememberCreditedRef('referral_k7m2q9', storage)
    expect(storage.items.get(CREDITED_REF_STORAGE_KEY)).toBe('referral_k7m2q9')
  })

  it('never returns a tampered stored value', () => {
    const storage = memoryStorage()
    storage.setItem(CREDITED_REF_STORAGE_KEY, 'home_hero')
    expect(carriedCreditedRef(storage)).toBeNull()
    storage.setItem(CREDITED_REF_STORAGE_KEY, 'partner_<script>')
    expect(carriedCreditedRef(storage)).toBeNull()
  })

  it('sends the credited ref in place of the CTA ref the visitor pressed last', () => {
    const storage = memoryStorage()
    expect(signupRefForRequest('home_hero', storage)).toBe('home_hero')
    rememberCreditedRef('partner_example', storage)
    expect(signupRefForRequest('home_hero', storage)).toBe('partner_example')
    expect(signupRefForRequest(undefined, storage)).toBe('partner_example')
    expect(signupRefForRequest('referral_k7m2q9', storage)).toBe('referral_k7m2q9')
    expect(signupRefForSearch('?template=x&ref=pricing_hero', storage)).toBe('partner_example')
  })

  it('reads the credit the server hands over in a #ref= fragment', () => {
    expect(creditedRefFromHash('#ref=partner_example')).toBe('partner_example')
    expect(creditedRefFromHash('#ref=Referral_K7M2Q9')).toBe('referral_k7m2q9')
    expect(creditedRefFromHash('#ref=home_hero')).toBeNull()
    expect(creditedRefFromHash('#ref=%E0%A4%A')).toBeNull()
    expect(creditedRefFromHash('#org-quote')).toBeNull()
    expect(creditedRefFromHash('')).toBeNull()

    const storage = memoryStorage()
    expect(rememberCreditedRefFromLocation({ hash: '#ref=partner_example', search: '' }, storage)).toBe('partner_example')
    expect(rememberCreditedRefFromLocation({ hash: '', search: '?ref=referral_k7m2q9&x=1' }, storage)).toBe('referral_k7m2q9')
    expect(rememberCreditedRefFromLocation({ hash: '#org-quote', search: '?ref=home_hero' }, storage)).toBeNull()
    expect(carriedCreditedRef(storage)).toBe('referral_k7m2q9')
  })

  it('keeps the URL-only behaviour when storage is missing or blocked', () => {
    for (const storage of [null, throwingStorage]) {
      expect(rememberCreditedRef('partner_example', storage)).toBeNull()
      expect(carriedCreditedRef(storage)).toBeNull()
      expect(signupRefForRequest('home_hero', storage)).toBe('home_hero')
      expect(signupRefForRequest('Private-Person', storage)).toBe('Private-Person')
      expect(signupRefForRequest(undefined, storage)).toBeNull()
      expect(signupRefForSearch('?ref=partner_example', storage)).toBe('partner_example')
      expect(signupRefForSearch('', storage)).toBeNull()
    }
  })
})
