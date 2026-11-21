export function getFormPasswordCookieOptions(
  maxAge = 60 * 60 * 24 * 30,
  protocol = 'http:',
) {
  const usesHttps = protocol === 'https:'

  return {
    maxAge,
    sameSite: usesHttps ? 'none' : 'lax',
    secure: usesHttps,
  }
}

export function getCurrentFormPasswordCookieOptions(maxAge) {
  const protocol = import.meta.client ? window.location.protocol : 'http:'

  return getFormPasswordCookieOptions(maxAge, protocol)
}