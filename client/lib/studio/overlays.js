/**
 * What counts as something open over the studio's page, so Esc is left to it:
 * a dialog, an alert, a menu or a list of options. Not the map's own keyboard
 * grid (a listbox that is the page itself), and not the cookie banner (a
 * dialog at the page's foot, not over it, that never takes Esc).
 */
export const PAGE_OVERLAYS = [
  '[role="dialog"]:not([aria-labelledby="cookie-consent-title"])',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]:not(.library-map)',
].join(', ')
