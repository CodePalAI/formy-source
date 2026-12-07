// The product captures the pages show as masters (docs/seo/images/README.md,
// "Captures"): which still of a capture run (captures/blog-stills.mjs) makes
// which master under /img/product (or the root an entry names), and the
// record of each one made, kept in data/seo/feature-captures.json by
// captures/feature-masters.mjs. The pages read the masters through
// data/seo/feature-hero-screenshots.js and their own data files, and
// `npm run seo:captures` makes the smaller copies.
//
// seo:images:check holds each master to its record: a file missing, or bytes
// that are not the ones recorded, fail it; a scene changed since the capture
// is a warning, since the master still shows the product as it was taken.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { SCENARIO_DIR, stillScenario } from './captures/scenario.mjs'
import { CLIENT_ROOT, contentHash, publicFile } from './lib.mjs'

export const FEATURE_CAPTURE_RECORD_FILE = join(CLIENT_ROOT, 'data/seo/feature-captures.json')
export const FEATURE_MASTER_ROOT = '/img/product'

// Each master's still, its width in pixels and, for a master outside
// /img/product, its directory. /img/** is cached for a year, so a master's
// bytes never change under its name: a new capture of one of these gets a new
// name here and on the pages that show it.
export const FEATURE_CAPTURES = Object.freeze({
  'feature-embed-forms-code-he': Object.freeze({ still: 'embed-code', width: 1200 }),
  'feature-google-sheets-integration-he': Object.freeze({ still: 'sheets-new', width: 1200 }),
  'feature-morning-integration-he': Object.freeze({ still: 'morning-settings', width: 1200 }),
  'feature-save-and-resume-settings-he': Object.freeze({ still: 'save-resume-settings', width: 1200 }),
  'signature-record-check-pdf-match-he': Object.freeze({ still: 'verify-desktop', width: 880 }),
  'signature-maker-desktop-mouse-he': Object.freeze({ still: 'signature-maker-desktop', width: 1200, root: '/img/tools' }),
  'signature-maker-phone-touch-he': Object.freeze({ still: 'signature-maker-phone', width: 780, root: '/img/tools' }),
  'work-hours-timesheet-pdf-he': Object.freeze({ still: 'work-hours-export', width: 1000, root: '/img/tools' }),
  'price-quote-pdf-discount-he': Object.freeze({ still: 'price-quote-pdf-discount', width: 1000, root: '/img/tools' }),
  'price-quote-pdf-exempt-he': Object.freeze({ still: 'price-quote-pdf-exempt', width: 1000, root: '/img/tools' }),
})

/** The files of a master: the JPEG the pages name and the WebP of the same size beside it. */
export const featureMasterFiles = (name, root = FEATURE_CAPTURES[name]?.root ?? FEATURE_MASTER_ROOT) => ({
  jpg: `${root}/${name}.jpg`,
  webp: `${root}/${name}.webp`,
})

export function readFeatureCaptures(file = FEATURE_CAPTURE_RECORD_FILE) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
}

const makeCommand = still => `capture the still again (\`${SCENARIO_DIR}/run-blog-stills.sh capture --only <its scene>\` through ~/.cache/formy-heavy/heavy-run.sh), `
  + `then make it under a new name with \`node scripts/seo/page-images/captures/feature-masters.mjs --stills latest --only ${still}\``

/**
 * `{ errors, warnings }` for the feature captures: every master of
 * FEATURE_CAPTURES recorded and its files the recorded bytes, and the scene
 * that took it unchanged since. `scene(still)` is the scene as it is now
 * (stillScenario), `read(src)` a public file's bytes or null.
 */
export function checkFeatureCaptures({
  records = readFeatureCaptures(),
  scene = still => stillScenario(still),
  read = src => (existsSync(publicFile(src)) ? readFileSync(publicFile(src)) : null),
} = {}) {
  const errors = []
  const warnings = []
  for (const [name, { still, width }] of Object.entries(FEATURE_CAPTURES)) {
    const record = records[name]
    if (!record) {
      errors.push(`feature capture ${name}: not made; ${makeCommand(still)}`)
      continue
    }
    if (record.still !== still) errors.push(`feature capture ${name}: recorded from the still ${record.still}, not ${still}; ${makeCommand(still)}`)
    if (record.width !== width) errors.push(`feature capture ${name}: recorded ${record.width} pixels wide, not ${width}`)
    for (const [format, src] of Object.entries(featureMasterFiles(name))) {
      const bytes = read(src)
      if (!bytes) errors.push(`feature capture ${name}: ${src} is missing`)
      else if (contentHash(bytes) !== record.files?.[format]?.hash) {
        errors.push(`feature capture ${name}: ${src} is not the file feature-masters.mjs made (its bytes changed); ${makeCommand(still)}`)
      }
    }
    const now = scene(still)
    if (!now) errors.push(`feature capture ${name}: no scene of ${SCENARIO_DIR}/blog-stills.mjs takes the still ${still}`)
    else if (now.hash !== record.scene) {
      warnings.push(`feature capture ${name}: the scene that takes ${still} changed after ${record.capturedAt}, so the page may no longer show the product as it is; ${makeCommand(still)}`)
    }
  }
  for (const name of Object.keys(records)) {
    if (!FEATURE_CAPTURES[name]) warnings.push(`feature capture ${name}: recorded, but FEATURE_CAPTURES no longer names it; delete its record and files once no page shows them`)
  }
  return { errors, warnings }
}
