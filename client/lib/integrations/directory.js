/**
 * @fileoverview Pure resolvers behind the /integrations directory.
 *
 * The cards live in `data/integrations/directory.js`. This module turns them
 * into what the page shows: each card's plan, read from its /features
 * capability-directory row against the live plan matrix and deployment
 * switches (through the same resolvers /features uses), the pages it links,
 * the per-plan table, the "what do you want to happen" table, the list of
 * what isn't available, the FAQ and the ItemList structured data. No Vue and
 * no network, so the unit tests and `scripts/seo/internal-link-audit.mjs`
 * resolve exactly what the page renders.
 */

import { FALLBACK_PLAN_MATRIX } from '../billing/plan-matrix.js'
import { PLAN_TIER_LABELS } from '../billing/plan-presentation.js'
import {
  AVAILABILITY_LABELS,
  deploymentEnabled,
  isLiveOwnerPath,
  readFlag,
  minimumTierForGate,
  resolveAvailability,
  resolveDetails,
  resolveLimits,
  tierAvailabilityLabel,
} from '../seo/capability-directory.js'
import { PUBLISHED_INTEGRATION_SLUGS } from '../seo/indexability-contract.js'
import { CAPABILITY_ROWS, OWNER_LABELS } from '../../data/seo/capability-directory.js'
import integrationMetaHe from '../../data/integrations/meta.he.js'
import {
  CONNECTION_KINDS,
  INTEGRATION_ENTRIES,
  INTEGRATION_GROUPS,
  INTEGRATION_LIMIT_IDS,
  INTEGRATION_TASKS,
  INTEGRATIONS_DIRECTORY_VERIFIED_AT,
  MCP_SERVER_URL,
} from '../../data/integrations/directory.js'

const ROWS_BY_ID = new Map(CAPABILITY_ROWS.map((row) => [row.id, row]))

/** Anchor text for pages the /features directory has no label for yet. */
const EXTRA_OWNER_LABELS = Object.freeze({
  '/features/morning-integration': 'חיבור למורנינג',
})

const HEBREW_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']

/** '2026-10-16' → '16 באוקטובר 2026', the way /features prints its check date. */
export function hebrewDateLabel(iso) {
  const [year, month, day] = String(iso).split('-').map(Number)
  if (!year || !month || !day) return ''
  return `${day} ב${HEBREW_MONTHS[month - 1]} ${year}`
}

export const INTEGRATIONS_VERIFIED_LABEL = hebrewDateLabel(INTEGRATIONS_DIRECTORY_VERIFIED_AT)

const LATIN_START = /^[A-Za-z0-9]/

/**
 * A Hebrew list: "א, ב ו-C". The last item takes "ו" glued to a Hebrew word
 * and "ו-" before a Latin one ("Webhook ו-Make", "SMS ומייל").
 */
export function joinHebrew(items) {
  const list = items.filter(Boolean)
  if (list.length <= 1) return list.join('')
  const last = list[list.length - 1]
  const and = LATIN_START.test(last) ? 'ו-' : 'ו'
  return `${list.slice(0, -1).join(', ')} ${and}${last}`
}

/** The capability-directory row a card reads its plan from. */
export function rowOf(entry) {
  return ROWS_BY_ID.get(entry.capability) || null
}

/** The setup guide behind a slug, while it is published and listed; else null. */
export function publishedGuide(slug, { metaBySlug = integrationMetaHe, published = PUBLISHED_INTEGRATION_SLUGS } = {}) {
  if (!slug || !published.includes(slug)) return null
  const meta = metaBySlug?.[slug]
  if (!meta || meta.unlisted) return null
  return { slug, path: `/integrations/${slug}`, title: meta.card_title || meta.h1 || slug }
}

const ownerLabel = (path) => OWNER_LABELS[path] || EXTRA_OWNER_LABELS[path] || path

/** The first live page among a card's buyer pages, with its anchor text. */
export function resolveBuyerPage(paths = [], options = {}) {
  const path = paths.find((candidate) => isLiveOwnerPath(candidate, options))
  return path ? { path, label: ownerLabel(path) } : null
}

const UNAVAILABLE = Object.freeze({ status: 'unavailable', tier: null, label: AVAILABILITY_LABELS.unavailable, trialWithheld: false })

/**
 * Whether the product offers the editor cards a card goes through. The editor
 * hides a card whose `integrations.<id>` flag is false, and shows one whose
 * `integrations_configured.<id>` is false as not set up
 * (components/open/integrations/components/useIntegrationCatalog.js). A flag
 * the endpoint doesn't publish (Make has none) leaves the card to its row.
 */
export function productCardsOffered(entry, flags = {}) {
  return (entry.products || []).every((id) => (
    readFlag(flags, `integrations.${id}`) !== false
    && readFlag(flags, `integrations_configured.${id}`) !== false
  ))
}

/** One card as the page shows it. */
export function resolveEntry(entry, options = {}) {
  const row = rowOf(entry) || { gates: [] }
  const gated = { ...row, gates: [...(row.gates || []), ...(entry.extraGates || [])] }
  const availability = productCardsOffered(entry, options.flags)
    ? resolveAvailability(gated, options)
    : UNAVAILABLE
  // A "what it doesn't do" that production can make untrue (no Formy app on
  // Zapier) is dropped the day the switch turns on, like the limits list.
  const limit = entry.limitUnlessDeployment && deploymentEnabled(entry.limitUnlessDeployment, options.flags)
    ? ''
    : entry.limit || ''
  const details = resolveDetails({ details: [...(row.details || []), ...(entry.details || [])] }, availability, options)
  const guideMeta = publishedGuide(entry.guide, options)
  const guide = guideMeta
    ? { ...guideMeta, label: entry.guideLabel || `מדריך הגדרה: ${guideMeta.title}` }
    : null
  const buyer = resolveBuyerPage(entry.buyer, options)
  return {
    id: entry.id,
    group: entry.group,
    name: entry.name,
    short: entry.short || entry.name,
    icon: entry.icon,
    via: entry.via,
    viaLabel: CONNECTION_KINDS[entry.via] || '',
    does: entry.does,
    connect: entry.connect,
    limit,
    availability,
    details,
    buyer,
    guide,
    // The page a list of integrations points at for this card: the buyer
    // page when there is one, otherwise its setup guide.
    url: buyer?.path || guide?.path || null,
  }
}

/** Every group with its resolved cards, in page order. */
export function resolveIntegrationsDirectory(options = {}) {
  const entries = INTEGRATION_ENTRIES.map((entry) => resolveEntry(entry, options))
  const groups = INTEGRATION_GROUPS.map((group) => {
    const groupEntries = entries.filter((entry) => entry.group === group.id)
    // The built-in group's summary names its cards, so a card production
    // switches off drops out of it rather than being listed as built in.
    const summary = group.summaryFromEntries
      ? `${joinHebrew(groupEntries.filter(isOffered).map((entry) => entry.short))}.`
      : group.summary
    return {
      ...group,
      summary,
      explainer: group.explainer && isLiveOwnerPath(group.explainer.path, options) ? group.explainer : null,
      entries: groupEntries,
    }
  }).filter((group) => group.entries.length)
  return { groups, entries }
}

const isOffered = (entry) => ['available', 'on-request'].includes(entry.availability.status)

/**
 * What each plan adds, from the cards and their plan details: the lowest tier
 * of every card, and of every sub-feature with a tier of its own ("שורה נפרדת
 * לכל פריט: בייסיק ומעלה"). The first row is everything on the free plan.
 */
export function integrationsByPlan(entries, { matrix = FALLBACK_PLAN_MATRIX } = {}) {
  const order = matrix?.tier_order || FALLBACK_PLAN_MATRIX.tier_order
  return order.map((tier) => {
    const items = []
    for (const entry of entries) {
      if (!isOffered(entry)) continue
      if (entry.availability.tier === tier) {
        const notes = [
          entry.availability.status === 'on-request' ? AVAILABILITY_LABELS.onRequest : '',
          entry.availability.trialWithheld ? AVAILABILITY_LABELS.trial : '',
        ].filter(Boolean)
        items.push(notes.length ? `${entry.short} (${notes.join(', ')})` : entry.short)
      }
      for (const detail of entry.details) {
        if (detail.kind === 'feature' && detail.tier === tier) items.push(`${entry.short}: ${detail.label}`)
      }
    }
    return { tier, label: PLAN_TIER_LABELS[tier] || tier, items: [...new Set(items)] }
  }).filter((row) => row.items.length)
}

/** The "what do you want to happen with each response?" table. */
export function resolveTasks(entries, { matrix = FALLBACK_PLAN_MATRIX, tasks = INTEGRATION_TASKS } = {}) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const order = matrix?.tier_order || FALLBACK_PLAN_MATRIX.tier_order
  return tasks.map((task) => ({
    id: task.id,
    job: task.job,
    options: task.entries.flatMap(({ id, gate }) => {
      const entry = byId.get(id)
      if (!entry) return []
      let label = entry.availability.label
      if (gate && isOffered(entry)) {
        const gateTier = minimumTierForGate(gate, matrix)
        if (!gateTier) {
          label = AVAILABILITY_LABELS.unavailable
        } else {
          const tier = order.indexOf(gateTier) > order.indexOf(entry.availability.tier) ? gateTier : entry.availability.tier
          label = entry.availability.status === 'on-request'
            ? `${tierAvailabilityLabel(tier)} · ${AVAILABILITY_LABELS.onRequest}`
            : tierAvailabilityLabel(tier)
        }
      }
      return [{ id: entry.id, name: entry.short, label, anchor: `int-${entry.id}` }]
    }),
  }))
}

/** What doesn't connect yet, from the /features "does not do" list. */
export function resolveIntegrationLimits(options = {}) {
  const limits = new Map(resolveLimits(options).map((limit) => [limit.id, limit]))
  return INTEGRATION_LIMIT_IDS.flatMap(({ id, guide, guideLabel }) => {
    const limit = limits.get(id)
    if (!limit) return []
    const guideMeta = publishedGuide(guide, options)
    return [{
      ...limit,
      guide: guideMeta ? { ...guideMeta, label: guideLabel || `מדריך הגדרה: ${guideMeta.title}` } : null,
    }]
  })
}

const offeredShortNames = (entries, group, tier = null) => entries
  .filter((entry) => entry.group === group && isOffered(entry))
  .filter((entry) => !tier || entry.availability.tier === tier)
  .map((entry) => entry.short)

/**
 * The answer-first opening: what connects, and how, from the resolved cards.
 * It mentions the "not available" list only while that list has something in
 * it (`limits`, from resolveIntegrationLimits).
 */
export function integrationsHeroAnswer(directory, { limits = [] } = {}) {
  const native = offeredShortNames(directory.entries, 'native')
  const assistants = directory.entries.find((entry) => entry.id === 'ai-assistants')
  const mcp = assistants && isOffered(assistants) ? ', ו-Claude ו-ChatGPT קוראים את הטפסים והתגובות דרך MCP' : ''
  const closing = limits.length
    ? 'ליד כל חיבור כתוב מה הוא עושה, איך מחברים אותו ובאיזה מסלול הוא זמין, ובסוף העמוד מה עוד לא מתחבר.'
    : 'ליד כל חיבור כתוב מה הוא עושה, איך מחברים אותו ובאיזה מסלול הוא זמין.'
  return `Formy יכולה להעביר כל תגובה לטופס למקום שבו אתם עובדים. ${native.length} חיבורים מובנים בטופס עצמו: ${joinHebrew(native)}. מערכות בלי כרטיס משלהן, כמו monday.com, ‏Notion ו-CRM, מתחברות דרך Make, ‏Zapier או Webhook${mcp}. ${closing}`
}

/** The text of the closing call to action: the native cards on the free plan. */
export function integrationsFinalCtaText(directory) {
  const free = offeredShortNames(directory.entries, 'native', 'free')
  return `בונים טופס, ובלשונית "אינטגרציות" מחברים אותו ל-${joinHebrew(free)}. כל אלה זמינים גם במסלול החינמי.`
}

/**
 * The meta description: the deciding fact for the integrations people ask
 * about first (which plan), grouped by the tier that opens them.
 */
// The meta description puts "ו" before every name after the first: a bare comma between two Latin names swaps them
// when a search result is read right to left (lib/seo/joined-latin-runs.js). The hero and the FAQ keep joinHebrew.
const joinEachWithVav = (names) => names
  .map((name, index) => (index === 0 ? name : /^[A-Za-z0-9]/.test(name) ? `ו-${name}` : `ו${name}`))
  .join(' ')

export function integrationsMetaDescription(directory, { matrix = FALLBACK_PLAN_MATRIX, limits = [] } = {}) {
  const order = matrix?.tier_order || FALLBACK_PLAN_MATRIX.tier_order
  const byTier = new Map()
  for (const id of ['google-sheets', 'webhook', 'make', 'sms', 'google-drive', 'slack']) {
    const entry = directory.entries.find((candidate) => candidate.id === id)
    if (!entry || !isOffered(entry)) continue
    const names = byTier.get(entry.availability.tier) || []
    names.push(entry.id === 'google-drive' ? 'Drive' : entry.short)
    byTier.set(entry.availability.tier, names)
  }
  const parts = order
    .filter((tier) => byTier.has(tier))
    .map((tier) => `${joinEachWithVav(byTier.get(tier))} ${tier === order[0] ? 'בכל המסלולים' : `ממסלול ${PLAN_TIER_LABELS[tier] || tier}`}`)
  return `חיבורי Formy לפי מסלול: ${[...parts, 'monday.com ו-CRM דרך Make'].join('; ')}.${limits.length ? ' ומה עדיין לא זמין.' : ''}`
}

/** Every internal page the directory links, for the internal-link audit. */
export function integrationsDirectoryLinks(options = {}) {
  const { groups, entries } = resolveIntegrationsDirectory(options)
  return [...new Set([
    ...entries.flatMap((entry) => [entry.buyer?.path, entry.guide?.path]),
    ...groups.map((group) => group.explainer?.path),
    ...resolveIntegrationLimits(options).flatMap((limit) => [limit.owner?.path, limit.guide?.path]),
  ].filter(Boolean))]
}

/** "בכל המסלולים, כולל החינמי" or "במסלולי בייסיק ומעלה", for a sentence. */
function inPlans(entry) {
  if (!entry || !isOffered(entry)) return ''
  return entry.availability.tier === 'free' ? 'בכל המסלולים, כולל החינמי' : `במסלולי ${tierAvailabilityLabel(entry.availability.tier)}`
}

/**
 * The separator between the names in one plan's list, in the FAQ answer and the plans table. An RLM after each "·"
 * keeps a run of Latin names ("Google Sheets · Webhook · Make") in reading order on screen; the head strip
 * (plugins/seo-head-bidi-strip.js) takes it out of the FAQPage.
 */
export const PLAN_ITEM_SEPARATOR = ' ·\u200F '

/**
 * The FAQ, built from the same resolved cards the page shows, so an answer
 * can't name a plan or an integration the cards don't. A question whose
 * answer depends on a switch is left out when the switch makes it moot.
 */
export function buildIntegrationsFaq(directory, { matrix = FALLBACK_PLAN_MATRIX, flags = {}, limits = resolveIntegrationLimits({ matrix, flags }) } = {}) {
  const byId = new Map(directory.entries.map((entry) => [entry.id, entry]))
  const offered = (id) => byId.get(id) && isOffered(byId.get(id))
  const date = INTEGRATIONS_VERIFIED_LABEL
  const items = []

  const nativeNames = directory.entries.filter((entry) => entry.group === 'native' && offered(entry.id)).map((entry) => entry.short)
  const extras = [
    offered('ai-assistants') ? 'עוזרי AI כמו Claude ו-ChatGPT מתחברים דרך MCP לקריאת טפסים ותגובות' : '',
    offered('tracking') ? `Google Analytics ו-Meta Pixel, ${inPlans(byId.get('tracking'))}, נטענים בטופס אחרי שמי שממלא הסכים. Google Tag Manager נטען רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות` : '',
    offered('morning') ? `חיבור להפקת מסמכים ב-Morning (חשבונית ירוקה), ${inPlans(byId.get('morning'))}, מתחבר באישור מייל מ-Morning` : '',
  ].filter(Boolean)
  items.push({
    question: 'לאילו מערכות אפשר לחבר טופס של Formy?',
    answer: `בלשונית "אינטגרציות" של כל טופס יש חיבורים מובנים: ${joinHebrew(nativeNames)}. מערכות בלי כרטיס משלהן, כמו monday.com, ‏Notion ומערכות CRM, מקבלות את התגובות דרך Make, ‏Zapier, ‏n8n או Webhook.${extras.length ? ` ${extras.join('. ')}.` : ''}`,
  })

  if (!deploymentEnabled('zapier', flags) && offered('webhook') && offered('make')) {
    items.push({
      question: 'יש ל-Formy אפליקציה ב-Zapier או ב-Make?',
      answer: `לא בספריות האפליקציות של Zapier ושל Make, נכון ל-${date}. ב-Zapier בודקים קודם שהטריגר Catch Hook של Webhooks by Zapier זמין במסלול שלכם, בוחרים בו ומדביקים את הכתובת שלו בכרטיס "התראת Webhook" בטופס. ב-Make מדביקים בכרטיס Make שבטופס את הכתובת של המודול Custom webhook. בצד של Formy שני החיבורים זמינים ${inPlans(byId.get('webhook'))}.`,
    })
  }

  if (offered('make')) items.push({
    question: 'איך מחברים טופס ל-monday.com, ל-Notion או ל-CRM?',
    answer: `דרך Make, ואין צורך באפליקציה של Formy במערכת היעד. ל-monday.com יש מדריך עם תרחיש Make מוכן לייבוא, שיוצר פריט בלוח על כל תגובה. ל-Notion משתמשים ב-Make במודול Create a Data Source Item, ולמערכת CRM במודול שלה ב-Make או ב-Zapier, אם יש כזה, או ב-Webhook ישירות ל-API שלה. ב-Formy זה זמין ${inPlans(byId.get('make'))}; מה זה יעלה בצד של כלי האוטומציה, בודקים אצלו.`,
  })

  const plans = integrationsByPlan(directory.entries, { matrix })
  if (plans.length) {
    items.push({
      question: 'איזה מסלול צריך לכל חיבור?',
      answer: `${plans.map((plan, index) => `${index === 0 && plan.tier === 'free' ? 'בכל המסלולים, כולל החינמי' : tierAvailabilityLabel(plan.tier)}: ${plan.items.join(PLAN_ITEM_SEPARATOR)}`).join('. ')}. נכון ל-${date}, לפי טבלת המסלולים שעמוד המחירים מציג.`,
    })
  }

  if (offered('ai-assistants')) {
    items.push({
      question: 'אפשר לחבר את Claude או ChatGPT לטפסים שלי?',
      answer: `כן. Formy מפעילה שרת MCP בכתובת ${MCP_SERVER_URL}. ב-Claude, ב-ChatGPT, ב-Cursor או ב-VS Code מוסיפים את הכתובת, נכנסים לחשבון Formy ובוחרים למה העוזר ייגש. החיבור זמין ${inPlans(byId.get('ai-assistants'))}, ואינו דורש מפתח API. העוזר קורא טפסים, שדות ותגובות, ואם נתתם לו הרשאה, הוא גם יוצר טיוטות של טפסים ועורך אותן. טופס שכבר פורסם הוא לא עורך. פרסום של טופס או בקשת ייצוא שלו מחכים לאישור שלכם ב-Formy, וקובץ הייצוא לא נמסר בצ׳אט. באיזה מסלול של ChatGPT אפשר להוסיף מחבר מותאם, בודקים ב-ChatGPT.`,
    })
  }

  if (offered('morning')) {
    items.push({
      question: 'יש חיבור לחשבונית ירוקה (מורנינג)?',
      answer: `כן. החיבור זמין ${inPlans(byId.get('morning'))}: מנהל סביבת עבודה מחבר חשבון Morning קיים באישור מייל מ-Morning, ואז מכל תגובה שהושלמה ועומדת בתנאים שהגדרתם יופק ב-Morning מסמך: הצעת מחיר, חשבון עסקה או חשבונית מס. Formy לא עורכת ולא מוחקת מסמך אחרי שהופק.`,
    })
  }

  const notYet = limits.filter((limit) => ['no-payments', 'no-whatsapp-sending'].includes(limit.id))
  if (notYet.length) {
    items.push({
      question: notYet.length === 2 ? 'אפשר לגבות תשלום בטופס או לשלוח הודעות וואטסאפ?' : `${notYet[0].title}: זה אפשרי?`,
      answer: `לא, נכון ל-${date}. ${notYet.map((limit) => limit.text).join(' ')}`,
    })
  }

  items.push({
    question: 'מה קורה לתגובות שהגיעו לפני שהפעלתי חיבור?',
    answer: 'הן לא נשלחות אליו. חיבור שמעביר תגובות, כמו מייל, Google Sheets, Webhook או Make, שולח רק תגובות שמגיעות אחרי שהפעלתם אותו, ורק כשהן עומדות בתנאים שהגדרתם ב"מתי האינטגרציה תרוץ?". את התגובות הקודמות אפשר לייצא מטבלת התגובות.',
  })

  items.push({
    question: 'איך יודעים אם חיבור עבד, ולמה הוא נכשל?',
    answer: 'בכל כרטיס בלשונית "אינטגרציות" יש "אירועים קודמים": כל הרצה מסומנת "הצליח", "לא נשלח" או "נכשל", וליד כל אחת מה קרה. Webhook שהיעד שלו לא ענה נשלח שוב, לאורך 24 שעות. שליחה מוצלחת מצד Formy לא מוכיחה שהפעולה הושלמה ביעד, ולכן שולחים תגובת בדיקה ובודקים את התוצאה שם.',
  })

  const emailTier = minimumTierForGate({ feature: 'email_advanced_recipients' }, matrix)
  items.push({
    question: 'אפשר להפעיל כמה חיבורים על אותו טופס?',
    answer: `כן. כל חיבור הוא כרטיס נפרד בלשונית "אינטגרציות", עם מתג "מופעל" ותנאים משלו, כך שאותה תגובה יכולה להגיע לגיליון, לערוץ Slack${offered('slack') ? ` (${inPlans(byId.get('slack'))})` : ''} ולמערכת CRM יחד.${emailTier ? ` כרטיס מייל שני באותו טופס דורש מסלול ${tierAvailabilityLabel(emailTier)}.` : ''}`,
  })

  items.push({
    question: 'החיבור שאני צריך לא ברשימה. מה עושים?',
    answer: 'בודקים אם למערכת יש מודול ב-Make או ב-Zapier, או API שמקבל Webhook: כך מתחברות ל-Formy מערכות שאין להן כרטיס משלהן. אפשר גם לבקש חיבור מתוך Formy: בחלון הוספת האינטגרציה לוחצים "בקשת אינטגרציה" וכותבים לאיזה כלי.',
  })

  return items
}

/**
 * schema.org ItemList for the visible cards: one ListItem per card, in page
 * order, with the plan the reader sees and the page the card points to.
 */
export function buildIntegrationsItemList(entries, { origin = '', id, name } = {}) {
  const base = String(origin || '').replace(/\/$/, '')
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    ...(id ? { '@id': id } : {}),
    name,
    itemListOrder: 'https://schema.org/ItemListUnordered',
    numberOfItems: entries.length,
    itemListElement: entries.map((entry, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: entry.name,
      // The plan of a part that opens later than the card ("תת-תיקיות לפי
      // תשובות: בייסיק ומעלה") travels with it, as on the visible card.
      description: [
        entry.does,
        entry.viaLabel ? `חיבור: ${entry.viaLabel}.` : '',
        `זמינות: ${entry.availability.label}.`,
        ...entry.details.map((detail) => `${detail.text}.`),
      ].filter(Boolean).join(' '),
      ...(entry.url && base ? { url: `${base}${entry.url}` } : {}),
    })),
  }
}
