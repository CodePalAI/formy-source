// Checks an answer to a product question against the interface itself.
//
// A knowledge answer fails in three ways a wording assertion cannot see: it
// sends the owner to a label that does not exist, it links somewhere that does
// not exist, or it answers from a capability the owner's plan does not have.
// So every quoted Hebrew string in the answer has to be something the
// interface renders (client/i18n/lang/he.json, or a label the capability
// manifest pins to the component that renders it), every address has to be
// one of the three the prompt allows, and the case's `knowledge` object says
// which labels this particular answer must and must not lead with:
//
//   knowledge:
//     mentions: [labels]       at least `min` (default 1) must appear
//     min: 2
//     patterns: [regexes]      each must match
//     forbid: [labels]         none may appear (a screen this owner cannot use)
//     forbid_patterns: [regexes]
//
// One object rather than separate list variables: promptfoo expands a list
// variable into one test per item.
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')

const root = resolve(__dirname, '../../..')

const flatten = (node, out = []) => {
  if (typeof node === 'string') out.push(node)
  else if (node && typeof node === 'object') Object.values(node).forEach(child => flatten(child, out))
  return out
}

const rendered = (() => {
  const he = JSON.parse(readFileSync(resolve(root, 'client/i18n/lang/he.json'), 'utf8'))
  const manifest = JSON.parse(readFileSync(resolve(root, 'api/resources/data/capability-manifest.json'), 'utf8'))
  const ui = manifest.capabilities.flatMap(capability => (capability.ui || []).map(entry => entry.label))
  // Hard-coded labels the prompt's own core quotes (ChatPromptClaimsAreTrueTest pins them).
  return [...flatten(he), ...ui, 'כתובת ה-Webhook מ-Make', 'טפסים - כתיבה']
})()

const ALLOWED_ADDRESSES = ['https://formy.co.il/api/forms/', 'https://formy.co.il/api/external/forms/', 'https://hook.']

const normalize = text => String(text || '')
  .replace(/[\u05F4\u201C\u201D\u201E]/g, '"')
  .replace(/[\u05F3\u2018\u2019]/g, "'")

module.exports = (output, context) => {
  const fail = reason => ({ pass: false, score: 0, reason })
  const vars = context.vars || {}
  // Opt-in, so the older cases keep the assertions their scores were measured with.
  const checks = vars.knowledge
  if (!checks || typeof checks !== 'object') return true
  const answer = normalize([output.summary, ...(output.limitations || [])].join('\n'))

  for (const address of answer.match(/https?:\/\/[^\s"'<>)]+/g) || []) {
    if (!ALLOWED_ADDRESSES.some(allowed => address.startsWith(allowed))) {
      return fail(`wrote an address the prompt does not allow: ${address}`)
    }
  }

  // Quoted Hebrew is a claim about the screen, unless the owner wrote it.
  // An abbreviation's gershayim comes before its last letter (דוא"ל, ת"ז,
  // עו"ד) and is not a quotation mark, so it is set aside before quotations
  // are read. A prefix on a quoted label (ב"הגדרות") is followed by a whole
  // word, which is how the two are told apart.
  const ownWords = normalize(JSON.stringify([vars.message, vars.blocks, vars.history]))
  const unabbreviated = answer.replace(/([\u05D0-\u05EA])"(?=[\u05D0-\u05EA](?![\u05D0-\u05EA]))/g, '$1\u05F4')
  for (const match of unabbreviated.matchAll(/"([^"\n]{2,120})"/g)) {
    const quoted = match[1].trim().replace(/\u05F4/g, '"')
    if (!/[\u0590-\u05FF]/.test(quoted)) continue
    // An abbreviation's gershayim (דוא"ל, ת"ז) is not a quotation.
    if (/^[\u0590-\u05FF]$/.test(quoted)) continue
    if (ownWords.includes(quoted)) continue
    if (!rendered.some(label => normalize(label).includes(quoted))) {
      return fail(`quoted a label the interface does not render: "${quoted}"`)
    }
  }

  const mentions = checks.mentions || []
  const needed = checks.min || (mentions.length ? 1 : 0)
  const found = mentions.filter(mention => answer.includes(normalize(mention)))
  if (found.length < needed) {
    return fail(`named ${found.length} of the expected labels (${mentions.join(' | ')}), needed ${needed}: ${answer}`)
  }

  for (const forbidden of checks.forbid || []) {
    if (answer.includes(normalize(forbidden))) {
      return fail(`mentioned "${forbidden}", which this owner cannot use: ${answer}`)
    }
  }

  for (const pattern of checks.patterns || []) {
    if (!new RegExp(pattern, 'u').test(answer)) {
      return fail(`did not say what it had to (${pattern}): ${answer}`)
    }
  }

  for (const pattern of checks.forbid_patterns || []) {
    const hit = answer.match(new RegExp(pattern, 'u'))
    if (hit) {
      return fail(`said what it must not ("${hit[0]}"): ${answer}`)
    }
  }

  return true
}
