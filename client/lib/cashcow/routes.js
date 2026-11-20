/*
 * The CashCow pages: `/cashcow/app` (framed by CashCow's store admin) and
 * `/cashcow/connect` (the popup that links a store to a workspace). Both opt
 * out of the app shell's global behaviour — analytics, chat, consent prompts,
 * account modals and the signed-in bootstrap — because the first runs inside
 * another product and the second carries a link credential.
 */
export function isCashCowPage(path) {
  return /^\/cashcow(?:\/|$)/i.test(String(path || ''))
}

export function isCashCowEmbeddedPage(path) {
  return /^\/cashcow\/app\/?$/i.test(String(path || '').split(/[?#]/, 1)[0])
}
