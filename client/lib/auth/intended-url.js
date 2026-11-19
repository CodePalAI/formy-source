export function normalizeIntendedUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
    return null
  }

  try {
    const parsed = new URL(value, 'https://formy.local')
    if (parsed.origin !== 'https://formy.local') {
      return null
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return null
  }
}