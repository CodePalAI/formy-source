import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  DEFERRED_PRODUCTS,
  MENTION_KINDS,
  VERDICT_ONE_PRODUCTS,
  clausesOf,
  compareWithAllowlist,
  isPublicI18nKey,
  publicTextOf,
  rulingFieldsMissing,
  scanVerdictOneMentions,
  withoutComments,
} from '../../lib/seo/verdict-one-mentions.mjs'

// Lane H, batch H1c (the coordinator's ruling of 18 Nov 2026, 21:08): a verdict-1 product's terms bar the use
// itself (docs/competitive/hosts.md), so no page states a figure or a product fact of it. Every clause of the public
// content that names one is listed, with its kind and reason, in test/support/verdict-one-mentions.json; a clause that
// is not listed fails here and in the guardrails step (scripts/check-verdict-one-mentions.mjs).

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
const allowlist = JSON.parse(readFileSync(new URL('../support/verdict-one-mentions.json', import.meta.url), 'utf8'))
const found = scanVerdictOneMentions(repoRoot)

describe('verdict-1 products are named, never described', () => {
  it('lists every clause that names one, with a kind and a reason', () => {
    const { unlisted, stale, invalid } = compareWithAllowlist(found, allowlist)
    expect(unlisted.map(entry => `${entry.file}: ${entry.clause}`), 'not listed: remove the fact, or list a nominative or not-covered mention with `node scripts/check-verdict-one-mentions.mjs --write`').toEqual([])
    expect(stale.map(entry => `${entry.file}: ${entry.clause}`), 'listed but gone: rebuild the list with --write').toEqual([])
    expect(invalid.map(entry => `${entry.file}: ${entry.clause}`), `each entry needs a kind (${Object.keys(MENTION_KINDS).join(', ')}) and a reason`).toEqual([])
  })

  it('finds the products wherever a clause names them', () => {
    expect(found.length).toBeGreaterThan(100)
    expect(clausesOf('<p>מחברים ל-Catch Hook של Webhooks by Zapier.</p> טקסט אחר.')).toEqual(['מחברים ל-Catch Hook של Webhooks by Zapier'])
    expect(clausesOf('שורה\n  אחת על n8n')).toEqual(['שורה אחת על n8n'])
    // Hebrew spellings, with a prefix letter, but never inside a longer word.
    expect(clausesOf('מחברים את זאפייר לטופס. ראו בוויקס. עבד במיקרוסופט. ויקסלר הוא שם')).toEqual(['מחברים את זאפייר לטופס', 'ראו בוויקס', 'עבד במיקרוסופט'])
    // Up to three prefix letters, as Hebrew stacks them (the technical review of 20 Nov 2026).
    expect(clausesOf('כהמרה ב-Google Ads ובמטא. ומשתפים ובפייסבוק')).toEqual(['כהמרה ב-Google Ads ובמטא', 'ומשתפים ובפייסבוק'])
    // A comparison sign in code is not a tag: the text after it still counts.
    expect(clausesOf(withoutComments("const a = rows.length < 3 ? 'Zapier is free' : rows.map(row => row.id)", '.js'))).toContain('Zapier is free')
    // A quote mark inside a word (an apostrophe, a geresh or gershayim) does not end a clause; a block element does.
    expect(clausesOf("Formy's n8n node, ב\"תצוגה\" ב-Wix")).toEqual(["Formy's n8n node, ב\"תצוגה", 'ב-Wix'])
    expect(clausesOf('<td>Zapier</td><td>מע"מ ב-Wix</td>')).toEqual(['Zapier', 'מע"מ ב-Wix'])
    expect(clausesOf("waits for n8n\\'s verification")).toEqual(["waits for n8n's verification"])
    // The twelve of 18 Nov 2026, then those of 20 Nov 2026 (docs/competitive/hosts-h1c-2026-11-20.md).
    expect(VERDICT_ONE_PRODUCTS.map(([name]) => name)).toEqual([
      'Typeform', 'Microsoft', 'SurveyMonkey', 'Wix', 'Fillout', 'DocuSign', 'EasyDo', 'iForms', 'iSign', '2SIGN', 'Zapier', 'n8n',
      'Fulcrum', 'GoCanvas', 'Formalingo', 'WPForms', 'WS Form', 'Infix', 'Apryse', 'ClickSend', 'Apple', 'OpenAI', 'Meta',
    ])
    // Apple's company name, Safari and iOS count; a device name, a crawler or the Hebrew prefix meta- does not.
    expect(clausesOf('נפתח ב-Safari ב-iOS 27. עובד ב-iPhone. Applebot סורק. המטא-דאטה של הקובץ. פיקסל של מטא')).toEqual(['נפתח ב-Safari ב-iOS 27', 'פיקסל של מטא'])
  })

  it('names every product it does not scan yet, with its reason and the event that brings it in', () => {
    const scanned = new Set(VERDICT_ONE_PRODUCTS.map(([name]) => name))
    expect(DEFERRED_PRODUCTS.map(entry => entry.name)).toEqual([
      'ChatGPT', 'WhatsApp', 'Messenger', 'iPhone', 'iPad', 'Mac',
      'Edge', 'Word', 'Excel', 'PowerPoint', 'Office', 'Outlook', 'Teams', 'Windows', 'Power BI', 'VS Code', 'monday.com', 'Slack', 'Notion',
    ])
    for (const entry of DEFERRED_PRODUCTS) {
      // A deferred name belongs to a scanned verdict-1 product, or is a whole verdict-1 product deferred by itself.
      expect(scanned.has(entry.of) || entry.of === entry.name, entry.name).toBe(true)
      expect(entry.reason.trim(), entry.name).not.toBe('')
      expect(entry.trigger.trim(), entry.name).not.toBe('')
    }
  })

  // The coordinator's ruling of 20 Nov 2026, 08:39, item 4: a ruling entry names the ruling (who, when, file:line), what
  // is checked and by whom, and a review-by date. A passed review-by date never fails the build.
  it('keeps a fact only by a named, dated ruling, with its check and review-by date', () => {
    const ruled = allowlist.mentions.filter((entry: { kind: string }) => entry.kind === 'ruling')
    expect(ruled.length).toBeGreaterThan(0)
    for (const entry of ruled) {
      expect(entry.why, entry.clause).toMatch(/ruling of \d{1,2} \w+ 2026/)
      expect(rulingFieldsMissing(entry), entry.clause).toEqual([])
    }
    expect(rulingFieldsMissing({ kind: 'ruling', ruling: { by: 'x', at: 'y', cites: ['a.txt:1'] }, check: 'z', reviewBy: '2000-01-01' })).toEqual([])
    expect(rulingFieldsMissing({ kind: 'ruling', ruling: { by: 'x', at: 'y', cites: [] }, check: '', reviewBy: '' })).toEqual(['ruling.cites', 'check', 'reviewBy'])
  })

  it('leaves code comments out, but never a string that looks like one', () => {
    expect(withoutComments("// Zapier\nconst a = 'https://x.co' // n8n\nconst b = `${'}'} Wix`", '.js'))
      .toBe("\nconst a = 'https://x.co' \nconst b = `${'}'} Wix`")
    expect(withoutComments('<template><!-- Wix --><p>Wix</p></template><script>\n// Typeform\nconst x = "a // b"\n</script>', '.vue'))
      .toBe('<template> <p>Wix</p></template><script>\n\nconst x = "a // b"\n</script>')
    expect(withoutComments('# Zapier\npaths: {}', '.yaml')).toBe('\npaths: {}')
    // A template literal inside braces gives the braces back their depth when it closes.
    expect(withoutComments('function f() { return `${a}` } // Zapier\nconst s = `x ${ { k: 1 }.k } y` // n8n\nconst t = 1', '.js'))
      .toBe('function f() { return `${a}` } \nconst s = `x ${ { k: 1 }.k } y` \nconst t = 1')
    // A template literal nested in an object inside a placeholder: the comment after it is still code (the technical
    // review of 20 Nov 2026, round 2).
    expect(withoutComments('const s = `${ f({ a: `${b}` }) /* Zapier */ }`', '.js')).toBe('const s = `${ f({ a: `${b}` })   }`')
    expect(withoutComments('<template><p>Wix</p></template><style scoped>/* Safari 17+ */ .a { color: red }</style>', '.vue'))
      .toBe('<template><p>Wix</p></template> ')
  })

  // The coordinator's ruling of 20 Nov 2026, 09:40, item 2: an image's alt text, caption and link label are public text,
  // and so are the interface strings of signed-out pages; the rest of an image record and of client/i18n is not.
  it('reads an image record\'s words and the interface strings of signed-out pages, and nothing else of either', () => {
    const record = JSON.stringify({
      card: { src: '/img/og/x.jpg', alt: 'כרטיס על Zapier' },
      figures: [{ id: 'a', source: 'Fillout', alt: 'תרשים עם n8n', caption: 'כיתוב על Wix', link: { to: '/x', label: 'קישור ל-Typeform' } }],
    })
    expect(clausesOf(publicTextOf('client/data/seo/page-images/x/record.json', record)))
      .toEqual(['כרטיס על Zapier', 'תרשים עם n8n', 'כיתוב על Wix', 'קישור ל-Typeform'])
    const strings = JSON.stringify({
      auth: { login: 'התחברות באמצעות Facebook' },
      editor: { tip: 'סגנון כמו Typeform' },
      forms: { share: { message: 'פותחים ב-Safari' }, captcha: 'אימות של Apple' },
    })
    expect(clausesOf(publicTextOf('client/i18n/lang/he.json', strings))).toEqual(['התחברות באמצעות Facebook', 'אימות של Apple'])
    expect(found.some(entry => entry.file.startsWith('client/data/seo/page-images/'))).toBe(true)
    expect(found.some(entry => entry.file === 'client/i18n/lang/he.json')).toBe(true)
  })

  // The coordinator's ruling of 20 Nov 2026, 09:48, item 2: the guard reads the interface strings of signed-out pages by
  // PUBLIC_I18N_KEYS, a list kept by hand, so every static key those pages use has to be in it. The pages and components
  // below render signed out; dynamic keys (a template literal or a variable) are not read.
  it('reads every interface string the signed-out pages use', () => {
    const PUBLIC_VUE = [
      'client/pages/index.vue', 'client/pages/about.vue', 'client/pages/pricing.vue', 'client/pages/login.vue',
      'client/pages/register.vue', 'client/pages/password', 'client/pages/verify.vue', 'client/pages/signing',
      'client/pages/evidence', 'client/pages/k', 'client/pages/pro-offer', 'client/pages/forms/[slug]/index.vue',
      'client/pages/features', 'client/pages/blog', 'client/pages/compare', 'client/pages/solutions',
      'client/pages/templates/index.vue', 'client/pages/templates/[slug].vue', 'client/pages/integrations',
      'client/pages/help', 'client/pages/guides', 'client/pages/developers', 'client/pages/tools', 'client/pages/videos',
      'client/components/landing', 'client/components/pricing', 'client/components/pages/pricing',
      'client/components/pages/auth', 'client/components/pages/compare', 'client/components/pages/integrations',
      'client/components/pages/templates', 'client/components/pages/help', 'client/components/pages/guides',
      'client/components/pages/developers', 'client/components/pages/videos', 'client/components/pages/legal',
      'client/components/pages/changelog', 'client/components/tools',
      // Nuxt registers every component here globally, so any of them can render on a signed-out page (the two-factor
      // sign-in's code field, OtpCodeInput.vue, is one). The app-only ones are listed in APP_ONLY.
      'client/components/global',
    ]
    // App-only files inside the scanned directories: the form logic editor and the back office's impersonation bar sit
    // with the free tools; the editor's panel resize handle and the signed-in yearly-upgrade offer sit with the global
    // components.
    const APP_ONLY = /^client\/components\/(?:tools\/(?:query-builder\/|StopImpersonation\.vue$)|global\/(?:ResizeHandle|YearlyUpgradeModal)\.vue$)/
    const vueFiles = (path: string): string[] => {
      const absolute = join(repoRoot, path)
      if (statSync(absolute).isFile()) return [path]
      return readdirSync(absolute, { withFileTypes: true })
        .flatMap(entry => entry.isDirectory() ? vueFiles(`${path}/${entry.name}`) : entry.name.endsWith('.vue') ? [`${path}/${entry.name}`] : [])
    }
    const KEY = /(?:\$t|\bt)\(\s*['"]([a-z][\w-]*(?:\.[\w-]+)+)['"]|keypath=["']([a-z][\w-]*(?:\.[\w-]+)+)["']/g
    const outside: string[] = []
    let keys = 0
    for (const file of PUBLIC_VUE.flatMap(vueFiles).filter(file => !APP_ONLY.test(file))) {
      for (const match of readFileSync(join(repoRoot, file), 'utf8').matchAll(KEY)) {
        keys++
        if (!isPublicI18nKey(match[1] ?? match[2])) outside.push(`${file}: ${match[1] ?? match[2]}`)
      }
    }
    expect(keys).toBeGreaterThan(300)
    expect(outside, 'a signed-out page uses these keys: add their namespace or prefix to PUBLIC_I18N_KEYS').toEqual([])
    expect(isPublicI18nKey('forms.share.home_screen.whatsapp_message')).toBe(false)
    expect(isPublicI18nKey('auth.login_oauth.apple')).toBe(true)
    expect(isPublicI18nKey('dashboard.plan_trial.title')).toBe(true)
    expect(isPublicI18nKey('dashboard.forms')).toBe(false)
  })

  it('keeps none of the facts H1b and H1c took out', () => {
    const text = found.map(entry => entry.clause).join('\n')
    expect(text).not.toMatch(/Catch Hook לא כלול|אינו כלול במסלול Free של Zapier|דורש מסלול Zapier בתשלום|מסלולי Zapier בתשלום/)
    expect(text).not.toMatch(/n8n מציעה ענן מנוהל/)
  })
})
