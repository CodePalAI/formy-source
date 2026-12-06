/**
 * Israeli ID number (מספר זהות): digits only, left-padded to nine, and the
 * check digit. Mirrors `App\Service\Employees\IsraeliId` on the server.
 */
export function normalizeIsraeliId(value) {
  const digits = String(value ?? '').replace(/\D+/g, '')
  if (!digits || digits.length > 9) return null
  return digits.padStart(9, '0')
}

export function isValidIsraeliId(value) {
  const id = normalizeIsraeliId(value)
  if (!id || id === '000000000') return false
  let sum = 0
  for (let i = 0; i < 9; i++) {
    let digit = Number(id[i]) * ((i % 2) + 1)
    if (digit > 9) digit -= 9
    sum += digit
  }
  return sum % 10 === 0
}
