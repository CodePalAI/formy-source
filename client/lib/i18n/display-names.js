const HEBREW_LOCALE = 'he-IL'

const DEVICE_DISPLAY_NAMES = Object.freeze({
  desktop: 'מחשב',
  mobile: 'טלפון נייד',
  tablet: 'טאבלט',
  tv: 'טלוויזיה',
  console: 'קונסולת משחקים',
  mediaplayer: 'נגן מדיה',
  car: 'מערכת רכב',
  watch: 'שעון חכם',
  bot: 'בוט',
})

export function formatCurrencyDisplayName(code) {
  const normalizedCode = String(code || '').trim().toUpperCase()
  if (!normalizedCode) return ''

  try {
    const displayName = new Intl.DisplayNames(HEBREW_LOCALE, { type: 'currency' }).of(normalizedCode)
    return displayName && displayName !== normalizedCode
      ? `${normalizedCode} - ${displayName}`
      : normalizedCode
  }
  catch {
    return normalizedCode
  }
}

export function formatTimeZoneDisplayName(timeZone) {
  const normalizedTimeZone = String(timeZone || '').trim()
  if (!normalizedTimeZone) return ''

  try {
    const parts = new Intl.DateTimeFormat(HEBREW_LOCALE, {
      timeZone: normalizedTimeZone,
      timeZoneName: 'long',
    }).formatToParts(new Date(Date.UTC(2026, 0, 15, 12)))
    const displayName = parts.find(part => part.type === 'timeZoneName')?.value
    return displayName ? `${displayName} (${normalizedTimeZone})` : normalizedTimeZone
  }
  catch {
    return normalizedTimeZone
  }
}

export function formatDeviceDisplayName(device) {
  const normalizedDevice = String(device || '').trim()
  if (!normalizedDevice) return ''

  return DEVICE_DISPLAY_NAMES[normalizedDevice.toLowerCase()] || normalizedDevice
}

export function formatCountryDisplayName(country, countryCodes = []) {
  const normalizedCountry = String(country || '').trim()
  if (!normalizedCountry) return ''

  const directCode = /^[A-Za-z]{2}$/.test(normalizedCountry)
    ? normalizedCountry.toUpperCase()
    : null
  const legacyCode = directCode || countryCodes.find(
    item => item?.name?.toLowerCase() === normalizedCountry.toLowerCase(),
  )?.code

  if (!legacyCode) return normalizedCountry

  try {
    return new Intl.DisplayNames(HEBREW_LOCALE, { type: 'region' }).of(legacyCode) || normalizedCountry
  }
  catch {
    return legacyCode
  }
}

export function localizeCountryOptions(countryCodes = []) {
  return countryCodes.map((country) => ({
    ...country,
    name: formatCountryDisplayName(country.code, countryCodes),
    search_name: `${country.name || ''} ${country.code || ''}`.trim(),
  }))
}