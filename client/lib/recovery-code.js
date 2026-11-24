// Recovery codes are eight uppercase letters and digits. People copy them out
// of a text file or a password manager with stray spaces or dashes, and type
// them in lower case, none of which should make a valid code fail.
export const normalizeRecoveryCode = raw => String(raw ?? '').replace(/[\s-]/g, '').toUpperCase()

export const isCompleteRecoveryCode = raw => /^[A-Z0-9]{8}$/.test(normalizeRecoveryCode(raw))
