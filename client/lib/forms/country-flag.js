// One PNG per flag under public/, rather than vue-country-flag-next's sprite.
// The package inlined its whole 52x10660 sprite into its JavaScript as a data
// URI: 217 KB brotli in the chunk of every form with a phone field, and on a
// template page that chunk is a modulepreload the page must fetch before it
// hydrates. The selected country needs one flag (il.png is 897 bytes), and the
// virtualized country list only renders the rows in view.
//
// Each file is the exact 52x39 box the package showed for that country,
// cropped from its sprite (LICENSE.txt beside them). /img is cached as
// immutable, so a changed image needs a new directory, not a new file.
export const COUNTRY_FLAG_DIR = '/img/flags/v1'

export function countryFlagFile(country) {
  const code = String(country || '').trim().toLowerCase()
  // The package's own rename (ubaldop/vue-country-flag#34: ad blockers hid
  // `.f-ad`). The file keeps it, so no flag URL ends in /ad.png.
  return code === 'ad' ? 'andorra' : code
}

export function countryFlagPath(country) {
  const file = countryFlagFile(country)
  return file ? `${COUNTRY_FLAG_DIR}/${file}.png` : ''
}
