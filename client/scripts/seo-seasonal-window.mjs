#!/usr/bin/env node
/**
 * Seasonal pre-season window check — turns `docs/seo/seasonal-seo-calendar.md`
 * from a document somebody has to remember to read into something a build, a
 * cron job or an agent can actually act on.
 *
 * Why this exists
 * ---------------
 * The calendar was written in June 2026 and ends with "Next review: July 2026".
 * That review never happened, because nothing surfaces an open window: the
 * schedule lives in prose, so acting on it depends entirely on a human opening
 * the right file in the right month. The quarterly decay audit
 * (`seo-content-freshness.mjs`) says as much in its own header — it describes
 * the seasonal calendar as "the *when*" that the tooling "assume[s] but never
 * had a tool for". This is that tool.
 *
 * The rule the calendar is built on is that a seasonal page has to be shipped
 * *before* the peak, not during it: Google needs time to recrawl and re-rank,
 * so a refresh that lands in-season has already missed the harvest. Each
 * cluster therefore has a pre-season window ~4-8 weeks ahead of its peak, and
 * this script answers three questions for any given date:
 *
 *   1. Which pre-season windows are OPEN right now?
 *   2. For each open window, has the work actually shipped? A commit touching
 *      the cluster's freshness file is the only thing that counts, because
 *      sitemap `lastmod` is derived from git history
 *      (`generate-sitemap-lastmod.mjs` → `lastmod.generated.json` →
 *      `sitemap.js`). A no-op date bump is not a freshness signal.
 *   3. Which windows CLOSED with nothing shipped, so the miss is visible
 *      instead of silently rolling into next year?
 *
 * A caveat that matters more than anything else here
 * --------------------------------------------------
 * **The peak months below are domain knowledge, not measurements.** This
 * property's Search Console history begins 2026-05-13 — 93 days of non-zero
 * data at the time of writing — so not one of these annual peaks has ever been
 * observed on Formy's own estate. Worse, a naive check makes every cluster look
 * like it peaks in the same month, because the site was growing across the whole
 * window; that is a growth curve, not a seasonal one.
 *
 * So: do NOT "validate" this calendar against GSC yet, and do not let a future
 * agent quietly re-derive the peaks from a few months of data. The dates are
 * sound because Israeli payroll, tax, lease and school cycles are real and
 * externally documented — Form 101 has an annual payroll obligation, but
 * December-February demand remains an unmeasured hypothesis. Re-derive peaks only once there
 * are 12+ months of history, i.e. **after May 2027**, and record the comparison
 * in `docs/seo/decision-log/`.
 *
 * Usage
 *   npm run seo:seasonal                      # human-readable window report
 *   npm run seo:seasonal -- --json            # machine-readable, stdout
 *   npm run seo:seasonal -- --date 2026-10-05 # ask about another date
 *   npm run seo:seasonal -- --all             # every cluster, not just active
 *
 * Never fails the build: this is a planning aid, not a gate. Acting on a window
 * is a judgement call recorded in the decision-log, exactly like the weekly
 * opportunity loop and the quarterly decay audit.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The calendar, machine-readable. Mirrors docs/seo/seasonal-seo-calendar.md —
 * if you change one, change the other.
 *
 * months are 1-12. Windows wrap the year end (e.g. Dec-Feb) and are handled by
 * `monthInWindow` below, so a window may legitimately read [11, 12, 1].
 */
export const SEASONAL_CLUSTERS = [
  {
    id: 'form-101',
    label: 'טופס 101 — payroll year start',
    peak: [12, 1, 2],
    preSeason: [10, 11],
    canonical: ['/templates/form-101', '/blog/form-101-explained'],
    freshnessFiles: ['client/data/templates/content/form-101.json', 'client/data/seo/blog-posts.js'],
    action:
      'Review official service/PDF evidence before annual collection: compare bytes/hash, printed revision and blank tax-year field separately from electronic-procedure year. In January, re-read the Tax Authority rules for electronic Form 101 for the new year (approved list, process, defective-form consequence) and update the employer section only for what changed. Correct only substantive findings; keep free official downloads. No automatic year stamp, validity badge or re-index for a no-op review.',
    // Carried from docs/competitive/landscape-gov-institutional.md §0 and, since
    // 2026-10-17, docs/seo/form-101-employer-boundaries.mdx (SEO #30).
    constraint:
      'Formy is not an approved electronic Form 101 system, even without direct transmission: it is not on the Tax Authority list for 2026, and its signature is not the certified one the employer must sign with. Route only separate ordinary intake to /solutions/hr-forms-and-recruitment or the employer section of /templates/form-101; no HRIS/retention bundle, and bulk send only for the other onboarding documents, never Form 101. Unchanged PDF bytes do not justify advancing verifiedOn, revision or editorial dates; record no-op reviews privately.',
  },
  {
    id: 'tax-filing',
    label: 'תיאום מס / דוח שנתי / החזרי מס',
    peak: [1, 4, 5, 6],
    preSeason: [12, 3],
    canonical: ['/templates/form-116', '/blog/form-116-explained', '/blog/form-119-explained', '/templates/israeli-government-forms', '/templates/form-135'],
    freshnessFiles: ['client/data/seo/blog-posts.js', 'client/data/templates/content/form-116.json', 'client/data/templates/content/form-135.json'],
    action:
      'Verify per-year tax constants (brackets, credit-point value, exemption ceilings) against רשות המסים and refresh dates. Formy does not estimate refunds: /templates/form-135 sends "how much will I get" to the Tax Authority\'s own simulator. On 1 January the refund window moves a year (Income Tax Ordinance s.160): update the dated year ranges on /templates/form-135 and /templates/form-119.',
    constraint:
      'Audience gate: someone filing their own return is not a buyer. Write for the accountant or bookkeeper who files on behalf of clients.',
  },
  {
    id: 'rental',
    label: 'הסכמי שכירות — summer lease season',
    peak: [6, 7, 8, 9],
    preSeason: [4, 5],
    canonical: ['/templates/rental-agreement-form-template', '/blog/rental-agreement-guide', '/blog/rental-guarantor-guide'],
    freshnessFiles: ['client/data/templates/content/rental-agreement-form-template.json', 'client/data/seo/blog-posts.js'],
    action: 'Refresh the guide plus the addendum/guarantor sections, confirm the שכירות הוגנת notes are current, look for an official publication of the indexed high-rent exclusion amount (never compute it), recrawl ahead of the June ramp.',
  },
  {
    id: 'events',
    label: 'רישום לאירועים וכנסים',
    // The calendar as written claimed a May-Sep wedding peak plus an Oct-Nov
    // autumn wave, which put August in both the peak and its own pre-season.
    // Measurement settled it: the queries that actually rank are B2B
    // vendor-selection (מערכת/אתרי/פתרונות רישום לכנסים, 258 impressions in the
    // 28d to 2026-08-14), not wedding RSVP. Israeli conference season resumes
    // after the autumn חגים, so the cluster is modelled on that wave only. The
    // summer wedding wave is unmeasured and deliberately not modelled — see
    // docs/seo/seasonal-seo-calendar.md.
    peak: [10, 11],
    preSeason: [8, 9],
    canonical: ['/solutions/event-registration', '/blog/rsvp-form-guide', '/features/qr-code-forms'],
    freshnessFiles: ['client/data/seo/solution-pages.js', 'client/data/seo/blog-posts.js'],
    action:
      'Strengthen the organiser-facing, vendor-selection angle (מערכת/אתרי/פתרונות רישום לכנסים) — that is what actually ranks. Be explicit about what a form does NOT replace.',
    constraint:
      'Demand here is B2B conference, not weddings. Do NOT write "אישור הגעה בוואטסאפ" as a Formy capability — customer WhatsApp is not provisioned (messaging.whatsapp=false) and check-commercial-claims.sh fails the build. The user may share a link over WhatsApp; Formy never sends it.',
  },
  {
    id: 'hr',
    label: 'גיוס וקליטת עובדים',
    peak: [9, 1],
    preSeason: [8, 12],
    canonical: ['/templates/employee-onboarding-form-template', '/templates/employment-agreement-form-template', '/solutions/hr-forms-and-recruitment'],
    freshnessFiles: ['client/data/templates/content/employee-onboarding-form-template.json', 'client/data/seo/solution-pages.js'],
    action: 'Refresh onboarding + contract templates and cross-link onboarding ↔ 101 ↔ contract.',
  },
  {
    id: 'school',
    label: 'חזרה ללימודים — הרשמה ואישורי הורים',
    peak: [8, 9],
    preSeason: [7],
    canonical: ['/solutions/forms-for-schools', '/templates/field-trip-permission-slip-form-template', '/templates/parent-teacher-conference-request-form-template'],
    freshnessFiles: ['client/data/templates/content/field-trip-permission-slip-form-template.json', 'client/data/seo/solution-pages.js'],
    action: 'Refresh registration, camp and field-trip consent templates before the August enrolment push. Parent consents can go to every parent at once by bulk send (fill mode, Lite and up, reminders by hand): describe it with those limits.',
    constraint: 'Audience gate: write for the school office / מזכירות / after-school operator, never for the parent filling one form.',
  },
  {
    // Added 2026-10-17 (SEO #30): spring registration for summer camps, with
    // the health declaration and pickup authorisation beside it. The peak is a
    // hypothesis like every other here; nothing has been measured yet.
    id: 'camps',
    label: 'קייטנות — הרשמה באביב והצהרת בריאות',
    peak: [4, 5, 6],
    preSeason: [3],
    canonical: ['/templates/industries/summer_camps_forms', '/templates/sports-camp-registration-form-template', '/templates/health-declaration-form-template', '/templates/child-pickup-authorization-form-template'],
    freshnessFiles: ['client/data/seo/industry-hubs/summer_camps_forms.js', 'client/data/templates/content/health-declaration-form-template.json'],
    action: 'Re-check the camps hub and its templates against production and their official sources before the spring registration wave: the payments flag, the bulk-send and upload gates, reminder rules. Refresh only what changed; recrawl.',
    constraint: 'payments.enabled=false: never promise payment inside the form; point to the camp\'s own payment page from the thank-you page. No WhatsApp sending. Bulk send to parents is Lite and up, not in the trial.',
  },
  {
    id: 'surveys',
    label: 'סקרי סוף שנה ומשוב',
    peak: [11, 12],
    preSeason: [10],
    canonical: ['/solutions/customer-feedback-survey', '/solutions/online-survey-builder'],
    freshnessFiles: ['client/data/seo/solution-pages.js', 'client/data/seo/blog-posts.js'],
    action: 'Refresh the annual-review / employee-satisfaction angle ahead of the Nov-Dec cycle.',
  },
  {
    id: 'miluim',
    label: 'מילואים — event-driven, always-on',
    peak: [],
    preSeason: [],
    alwaysOn: true,
    canonical: ['/templates/form-501', '/blog/form-501-explained'],
    freshnessFiles: ['client/data/seo/blog-posts.js', 'client/data/templates/content/form-501.json'],
    action: 'Quarterly refresh plus an on-demand refresh within a few days of a major call-up. Verify the current ביטוח לאומי daily-pay caps.',
  },
  {
    id: 'signature',
    label: 'חתימה דיגיטלית — evergreen',
    peak: [],
    preSeason: [],
    alwaysOn: true,
    canonical: ['/features/digital-signature', '/tools/signature-maker'],
    freshnessFiles: ['client/data/seo/blog-posts.js', 'client/pages/features/digital-signature.vue'],
    action: 'Continuous freshness, driven by the weekly opportunity loop rather than the calendar.',
    constraint:
      'CLAIMS GUARD: never חתימה מאושרת / מאובטחת / eIDAS QES — SealProvider defaults to NullSealProvider. The identity OTP is EMAIL, never SMS.',
  },
]

export const monthInWindow = (month, window) => Array.isArray(window) && window.includes(month)

/**
 * Start of the currently-open pre-season window, as a Date.
 * Windows can be non-contiguous (events runs Mar-Apr and again in Aug), so we
 * walk backwards from `now` to find the first month of the *current* run rather
 * than assuming `Math.min(...preSeason)`.
 */
export const windowStart = (now, preSeason) => {
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth() + 1
  if (!monthInWindow(m, preSeason)) return null
  let startMonth = m
  let startYear = y
  for (let i = 0; i < 12; i += 1) {
    const prevMonth = startMonth === 1 ? 12 : startMonth - 1
    const prevYear = startMonth === 1 ? startYear - 1 : startYear
    if (!monthInWindow(prevMonth, preSeason)) break
    startMonth = prevMonth
    startYear = prevYear
  }
  return new Date(Date.UTC(startYear, startMonth - 1, 1))
}

/**
 * Per-URL freshness, read from the same data the sitemap publishes.
 *
 * The obvious implementation — "did any commit touch this cluster's source
 * files inside the window" — is wrong, and measurably so: `blog-posts.js` holds
 * all 60 posts and `solution-pages.js` all 18 solutions, so a single unrelated
 * blog edit marks *every* cluster that shares the file as shipped. The first
 * version of this script reported both open windows green off the back of one
 * commit to a different cluster entirely.
 *
 * `lastmod.generated.json` already solves this: its `entries` layer walks each
 * data file's history and records the commit where that specific URL last
 * changed, precisely so the sitemap can publish honest per-URL lastmod. Reusing
 * it means this report agrees with what Google is actually told.
 */
export const freshnessForUrls = (urls, since, { lastmod } = {}) => {
  const map = lastmod || loadLastmod()
  if (!map) return { shipped: null, fresh: [], stale: [], unknown: urls.slice() }
  const fresh = []
  const stale = []
  const unknown = []
  for (const url of urls) {
    const raw = map.entries?.[url] ?? map.pages?.[url]
    if (!raw) { unknown.push(url); continue }
    const d = new Date(raw)
    if (Number.isNaN(d.getTime())) { unknown.push(url); continue }
    ;(d >= since ? fresh : stale).push({ url, lastmod: raw.slice(0, 10) })
  }
  // Unknown-only means we learned nothing; don't report a miss we can't prove.
  if (!fresh.length && !stale.length) return { shipped: null, fresh, stale, unknown }
  return { shipped: fresh.length > 0, fresh, stale, unknown }
}

let lastmodCache
const loadLastmod = () => {
  if (lastmodCache !== undefined) return lastmodCache
  try {
    lastmodCache = JSON.parse(readFileSync(path.join(clientRoot, 'data/seo/lastmod.generated.json'), 'utf8'))
  } catch {
    lastmodCache = null
  }
  return lastmodCache
}

export const buildReport = (now, { lastmod } = {}) => {
  const month = now.getUTCMonth() + 1
  const open = []
  const inPeak = []
  const alwaysOn = []
  const upcoming = []

  for (const c of SEASONAL_CLUSTERS) {
    if (c.alwaysOn) { alwaysOn.push({ cluster: c }); continue }
    const isPre = monthInWindow(month, c.preSeason)
    const isPeak = monthInWindow(month, c.peak)
    if (isPre) {
      const start = windowStart(now, c.preSeason)
      const f = freshnessForUrls(c.canonical, start, { lastmod })
      open.push({ cluster: c, windowStart: start.toISOString().slice(0, 10), ...f })
    }
    if (isPeak) inPeak.push({ cluster: c })
    // Anything whose pre-season opens within the next two months.
    const next1 = (month % 12) + 1
    const next2 = (next1 % 12) + 1
    if (!isPre && (monthInWindow(next1, c.preSeason) || monthInWindow(next2, c.preSeason))) {
      upcoming.push({ cluster: c, opensMonth: monthInWindow(next1, c.preSeason) ? next1 : next2 })
    }
  }
  return { date: now.toISOString().slice(0, 10), month, open, inPeak, upcoming, alwaysOn }
}

const parseArgs = (argv) => {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const key = a.slice(2)
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) { args[key] = next; i += 1 } else { args[key] = true }
  }
  return args
}

const render = (r, all) => {
  const L = []
  L.push(`# Seasonal window report — ${r.date}\n`)
  L.push('> Peaks are domain knowledge, not measurement: GSC history starts 2026-05-13.')
  L.push('> Do not re-derive these dates from data before May 2027.\n')

  L.push('## Pre-season windows OPEN now\n')
  if (!r.open.length) {
    L.push('_None. Nothing is due to ship this month._\n')
  } else {
    for (const o of r.open) {
      // "Some pages refreshed" is not "the window is done" — a partial refresh
      // is the most likely state mid-window and the one worth surfacing.
      const mark = o.shipped === null
        ? '⚪ unknown'
        : o.stale.length === 0 && o.shipped
          ? '🟢 shipped'
          : o.shipped
            ? `🟡 partial — ${o.stale.length} page(s) still stale`
            : '🔴 NOT shipped'
      L.push(`### ${o.cluster.label}  (\`${o.cluster.id}\`) — ${mark}`)
      L.push(`- Window opened: **${o.windowStart}** · peak: ${o.cluster.peak.join(', ') || 'n/a'}`)
      L.push(`- Canonical: ${o.cluster.canonical.map((p) => `\`${p}\``).join(', ')}`)
      L.push(`- Action: ${o.cluster.action}`)
      if (o.cluster.constraint) L.push(`- ⚠️ ${o.cluster.constraint}`)
      if (o.stale.length) {
        L.push(`- ⏳ Not refreshed this window: ${o.stale.map((s2) => `\`${s2.url}\` (${s2.lastmod})`).join(', ')}`)
      }
      if (o.fresh.length) {
        L.push(`- ✅ Refreshed in window: ${o.fresh.map((s2) => `\`${s2.url}\` (${s2.lastmod})`).join(', ')}`)
      }
      if (o.unknown.length) L.push(`- ❔ No lastmod entry: ${o.unknown.map((u) => `\`${u}\``).join(', ')}`)
      L.push('')
    }
  }

  L.push('## In peak now — too late to start, monitor only\n')
  L.push(r.inPeak.length ? r.inPeak.map((p) => `- ${p.cluster.label} (\`${p.cluster.id}\`)`).join('\n') + '\n' : '_None._\n')

  L.push('## Opening within two months\n')
  L.push(r.upcoming.length ? r.upcoming.map((u) => `- ${u.cluster.label} (\`${u.cluster.id}\`) — opens month ${u.opensMonth}`).join('\n') + '\n' : '_None._\n')

  if (all) {
    L.push('## Always-on clusters\n')
    L.push(r.alwaysOn.map((a) => `- ${a.cluster.label} (\`${a.cluster.id}\`) — ${a.cluster.action}`).join('\n') + '\n')
  }
  return L.join('\n')
}

const main = () => {
  const args = parseArgs(process.argv.slice(2))
  const now = args.date && args.date !== true ? new Date(`${args.date}T00:00:00Z`) : new Date()
  if (Number.isNaN(now.getTime())) {
    console.error(`Invalid --date: ${args.date}`)
    process.exit(0)
  }
  const report = buildReport(now)
  if (args.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } else {
    process.stdout.write(`${render(report, Boolean(args.all))}\n`)
  }
  const missed = report.open.filter((o) => o.shipped === false).length
  const partial = report.open.filter((o) => o.shipped && o.stale.length).length
  console.error(
    `\nSeasonal: ${report.open.length} window(s) open · ${missed} not started · ${partial} partial · ` +
    `${report.inPeak.length} cluster(s) in peak · ${report.upcoming.length} opening soon`,
  )
}

// process.argv[1] is undefined under `node --input-type=module -e` and some test
// runners, and pathToFileURL throws on undefined — so guard before comparing.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
