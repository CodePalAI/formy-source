/**
 * The currencies Morning will accept on a document.
 *
 * This is the exact set published by Morning's own exchange-rate feed
 * (`cache.greeninvoice.co.il/currency-exchange/v1/latest`), which is also what
 * the server validates against before it will issue anything. Keeping the two
 * in step matters more than it looks: a code the feed does not list is rejected
 * at issuance, and by then the submission has already been accepted, so the
 * customer is left with a recorded sale and no invoice.
 *
 * They are named in Hebrew because the person choosing one is a business owner
 * picking the currency they invoice in, not a developer who knows ISO 4217.
 * The four Israeli businesses actually use come first; the rest follow by code.
 */
export const MORNING_CURRENCIES = [
  { code: 'ILS', name: 'שקל חדש' },
  { code: 'USD', name: 'דולר אמריקאי' },
  { code: 'EUR', name: 'אירו' },
  { code: 'GBP', name: 'ליש״ט' },
  { code: 'AED', name: 'דירהם (איחוד האמירויות)' },
  { code: 'AUD', name: 'דולר אוסטרלי' },
  { code: 'BRL', name: 'ריאל ברזילאי' },
  { code: 'CAD', name: 'דולר קנדי' },
  { code: 'CHF', name: 'פרנק שוויצרי' },
  { code: 'CNY', name: 'יואן סיני' },
  { code: 'CZK', name: 'קורונה צ׳כית' },
  { code: 'DKK', name: 'כתר דני' },
  { code: 'HKD', name: 'דולר הונג קונגי' },
  { code: 'HUF', name: 'פורינט הונגרי' },
  { code: 'IDR', name: 'רופיה אינדונזית' },
  { code: 'INR', name: 'רופי הודי' },
  { code: 'JPY', name: 'ין יפני' },
  { code: 'KRW', name: 'וון דרום קוריאני' },
  { code: 'MXN', name: 'פסו מקסיקני' },
  { code: 'NOK', name: 'כתר נורווגי' },
  { code: 'NZD', name: 'דולר ניו זילנדי' },
  { code: 'PHP', name: 'פסו פיליפיני' },
  { code: 'PLN', name: 'זלוטי פולני' },
  { code: 'RON', name: 'לאו רומני' },
  { code: 'RUB', name: 'רובל רוסי' },
  { code: 'SEK', name: 'כתר שוודי' },
  { code: 'SGD', name: 'דולר סינגפורי' },
  { code: 'THB', name: 'באט תאילנדי' },
  { code: 'TRY', name: 'לירה טורקית' },
  { code: 'ZAR', name: 'ראנד דרום אפריקאי' },
]

export const MORNING_CURRENCY_OPTIONS = MORNING_CURRENCIES.map(currency => ({
  value: currency.code,
  label: `${currency.name} (${currency.code})`,
}))

/**
 * How a currency reads back once chosen — "שקל חדש (ILS)" rather than "ILS".
 * Falls back to the raw code so a currency Morning adds after this list was
 * written still renders as itself instead of disappearing.
 */
export function morningCurrencyLabel (code) {
  if (!code) return null
  const normalised = String(code).toUpperCase()

  return MORNING_CURRENCY_OPTIONS.find(option => option.value === normalised)?.label || code
}
