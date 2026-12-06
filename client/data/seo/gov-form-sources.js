// Single source of truth for the Israeli government-form cluster's OFFICIAL sources.
//
// Each entry records, for one /templates/form-XXX gov-form page:
//   - authority   : the issuing body (רשות המסים / הביטוח הלאומי) — an entity
//                   signal for E-E-A-T + AI answer engines (GEO/AEO).
//   - taxYearForm : whether annual tax-year review is relevant. It does not
//                   establish an edition's tax year or make a validity claim.
//   - officialUrl : the canonical gov.il/btl.gov.il service page that always points
//                   at the latest official edition.
//   - pdfUrl      : the official downloadable file, when a verified direct link is
//                   used (null when no direct file is verified or offered here).
//   - pdfEdition  : optional, only where the file itself was opened and read. Records
//                   what the searcher actually receives, so the page can describe the
//                   artefact instead of promising something it has not checked.
//
// Consumed by pages/templates/[slug].vue for official-source attribution.
// Registry tests check URL shape, coverage and stored dates, not live link
// availability, human review or the factual accuracy of an entire page.
//
// REDISTRIBUTION — why every URL below is off-site, and must stay off-site:
//   These files are NOT public domain and Formy must not mirror, proxy or re-host them.
//   חוק זכות יוצרים, התשס"ח-2007 s.6 ("פרסומים רשמיים") withdraws copyright from laws,
//   regulations, Knesset proceedings and judicial decisions ONLY — an administrative
//   form published by רשות המסים is none of those. s.36 makes the State the first owner
//   of copyright in a work it created or commissioned, and s.42 runs that for 50 years
//   from creation (the current Form 101 edition was created 2025-11-27). gov.il's own
//   terms of use, the one place a reuse licence could be granted, are unreadable to
//   automation (HTTP 403; the Wayback copy is a JS shell with no text), so no permission
//   can be established. Absent a clear licence, we link the authority's copy — which is
//   also the only way to guarantee the visitor gets the edition that is current TODAY.
//   Guarded by test/unit/seo-gov-form-sources.test.ts ("never self-hosts").
//
// FRESHNESS INTEGRITY — read before changing GOV_FORM_SOURCES_VERIFIED_ON:
// This historical date records the link checks described below, NOT a content
// `lastmod` / `dateModified` or an attestation by an identified human reviewer.
// HTTP status and CMS records do not establish that a page's factual claims,
// metadata, legal guidance or eligibility rules were manually factchecked.
// Do not advance the date without new source evidence or present it as completed
// review of the current page. It does not drive sitemap <lastmod> or dateModified.
//
// Recorded verification (2026-09-07) of the pre-existing cluster, excluding form-135
// added later with a service-only check documented in its entry. In that prior check,
// every BlobFolder PDF returned HTTP 200. Every /he/service/* and /he/pages/* page was confirmed live via
// the gov.il CMS API (see ORACLE below) rather than raw curl. One rotted link was found
// and repaired: the firearms department moved from /he/departments/firearms_licensing_department
// to /he/departments/ministry-of-public-security-firearms. The "2024" inside the
// itc101/itc119 PDF filenames is gov.il's permanent naming convention: the official
// service pages link those exact URLs for the current tax year, so they must NOT be
// rewritten to an invented "2026" filename.
//
// ORACLE — how to re-verify without being fooled by Akamai:
//   www.gov.il HTML returns 403 to plain curl even for live pages, so a 403 means
//   "unknown", never "dead". /he/departments/* and /he/pages/* are Angular shells that
//   return HTTP 200 even for bogus slugs, so fetching HTML cannot prove liveness either.
//   The reliable check is the public CMS API (Origin header and the /api/ path segment
//   are both mandatory; culture must be exactly "he"):
//
//     CID=9KFgciHHGDyNiqz5MdQS0eK2ApeJYMc6YnElUICpN1atirZc
//     B=https://openapi-gc.digital.gov.il/pub/cio/govil/rest
//     H=(-H "x-client-id: $CID" -H "Origin: https://www.gov.il")
//     # /he/service/<s> AND /he/pages/<s>  -> 200 = live, 404 = dead
//     curl -s "${H[@]}" "$B/contentpage/v1/api/content-pages/<s>?culture=he"
//     # /he/departments/<s>                -> body contains "AlertCode":404 when dead
//     curl -s "${H[@]}" "$B/landingpage/v1/he/api/offices/get/<s>"
//     # /he/departments/topics/<s>
//     curl -s "${H[@]}" "$B/landingpage/v1/he/api/topics/get/<s>"
//
//   Always assert a known-live control (e.g. itc101) in the same run before trusting any
//   404, and note that /he/departments/{subArea}/{name} sub-pages resolve as CONTENT
//   pages under {name}, not as offices.

export const GOV_FORM_SOURCES_VERIFIED_ON = '2026-09-07'

export const GOV_FORM_SOURCES = {
  'form-101': {
    authority: 'רשות המסים',
    taxYearForm: true,
    officialUrl: 'https://www.gov.il/he/service/itc101',
    pdfUrl: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf',
    // Read out of the file itself on 2026-07-30 (HTTP 200, application/pdf, 556,558 B,
    // sha256 a5bfa867340f6569fb4e7d98e83a421e362f5c4b5ecf32037d6b51869913f8ad).
    // `revision` is the Tax Authority's own print stamp — it is NOT a tax year and
    // must stay verbatim rather than advancing automatically with the calendar.
    // `printedTaxYear: null` is the finding that drives the page copy: the form's
    // "שנת המס" box is blank, so one edition serves every tax year and there is no
    // separate "2026 file" to hunt for. `fillable: false` = no /AcroForm and no /Widget
    // annotations, i.e. it cannot be typed into — print-and-handwrite only.
    pdfEdition: {
      catalogueNumber: '0101/130',
      revision: '11.2025',
      pages: 2,
      fillable: false,
      printedTaxYear: null,
      verifiedOn: '2026-07-30',
    },
  },
  'form-116': {
    authority: 'רשות המסים',
    taxYearForm: true,
    // Not itc116: on 2026-10-13 gov.il titled that page "זיכוי במס הכנסה עבור החזקת קרוב
    // משפחה עם מוגבלות במוסד (טופס 116)" (the section 44 institutional-care credit; form
    // 116א has its own service page, itc-request-for-tax-credits-disabled-relative), even
    // though it attaches the 116 PDF. The coordination service page below attaches the
    // same "טופס 116 - בקשה להקלה ולתיאום בחישוב ניכויי המס" PDF and matches this page's intent.
    officialUrl: 'https://www.gov.il/he/service/tax-coordination-online',
    // The file that service page attaches, read out of the file itself on 2026-10-13
    // (HTTP 200, application/pdf, 521,271 B, Last-Modified 09 Aug 2026, sha256
    // e35afb20fa7bded3647c5794a6d910f886f0f2fea3bb1e36acca5c8cb2418544). The "2024" in the
    // filename is gov.il's permanent naming, as for itc101/itc119; the service page links
    // this exact URL in 2026. A direct BlobFolder link can rot when gov.il swaps the
    // attachment, so re-verify it against the service page's attachment list.
    // `revision` is the print stamp "מעודכן ל-12.2024", not a tax year. The header also
    // prints "116/117", whose meaning is unverified, so no `catalogueNumber` is recorded.
    // `printedTaxYear: null`: the "שנת המס" box is blank. `fillable: false`: no /AcroForm
    // and no /Widget annotations, so it is print-and-handwrite only.
    pdfUrl: 'https://www.gov.il/BlobFolder/service/tax-coordination-online/he/Service_Pages_Income_tax_annual-report-2024_itc116-2024.pdf',
    pdfEdition: {
      revision: '12.2024',
      pages: 2,
      fillable: false,
      printedTaxYear: null,
      verifiedOn: '2026-10-13',
    },
  },
  'form-119': {
    authority: 'רשות המסים',
    taxYearForm: true,
    officialUrl: 'https://www.gov.il/he/service/itc119',
    pdfUrl: 'https://www.gov.il/BlobFolder/service/itc119/he/Service_Pages_Income_tax_annual-report-2024_itc119-2024.pdf',
    // Read out of the file itself on 2026-07-30 (HTTP 200, application/pdf, 346,435 B,
    // sha256 93f61db652e074df4d738008f09630b3b8892eb87c6ce354e1f6e60ffa9d6bce).
    // Same shape as form-101 and for the same reason: `revision` is the Tax Authority's
    // print stamp ("מעודכן ל-11.2024"), not a tax year. `printedTaxYear: null` because
    // the form's "שנת המס" box is blank — the 2014-2022 years that appear in the body
    // are degree-completion eligibility windows, not the form's own year. So there is no
    // "2026 edition" of this file, and copy must not promise one.
    pdfEdition: {
      revision: '11.2024',
      pages: 2,
      fillable: false,
      printedTaxYear: null,
      verifiedOn: '2026-07-30',
    },
  },
  'form-135': {
    authority: 'רשות המסים',
    taxYearForm: true,
    officialUrl: 'https://www.gov.il/he/service/itc135',
    // Each tax year has its own Form 135 (the service page lists 2013 to 2025,
    // read 2026-11-05; the 2025 PDF, "מעודכן ל-1.2026", has no fillable
    // fields). The download stays the service page's year selector rather than
    // one year's PDF; the page's body links the 2025 edition by name and year.
    pdfUrl: null,
  },
  'form-1345': {
    authority: 'רשות המסים',
    taxYearForm: true,
    officialUrl: 'https://www.gov.il/he/service/itc1345',
    pdfUrl: 'https://www.gov.il/BlobFolder/service/itc1345/he/Service_Pages_Income_tax_annual-report-2021_1345-2021.pdf',
  },
  'form-1346': {
    authority: 'רשות המסים',
    taxYearForm: true,
    officialUrl: 'https://www.gov.il/he/service/itc1346',
    pdfUrl: 'https://www.gov.il/BlobFolder/service/itc1346/he/Service_Pages_Income_tax_Income-tax-1346-2025.pdf',
  },
  'form-250': {
    authority: 'הביטוח הלאומי',
    taxYearForm: false,
    // Read on 2026-11-06 (both HTTP 200): the form's own page on btl.gov.il, and the
    // file it links, edition בל/250 07.2026. Before that the entry named only the
    // site's home page and no file.
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/matanTipul.aspx',
    pdfUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/T250.pdf',
  },
  'form-5329': {
    authority: 'רשות המסים',
    taxYearForm: false,
    officialUrl: 'https://www.gov.il/he/service/itc5329',
    pdfUrl: 'https://www.gov.il/BlobFolder/service/itc5329/he/Service_Pages_Income_tax_itc5329.pdf',
  },
}

export const getGovFormSource = (slug) => {
  if (!slug) return null
  return GOV_FORM_SOURCES[slug] || null
}

// What each card of the government forms hub (/templates/israeli-government-forms)
// was checked against, keyed by the card's anchor id on that page. The card
// prints its edition and check date ("גרסת הטופס: 11.2025 · נבדק מול המקור
// הרשמי ב-5.11.2026"), or the check date alone when there is no edition.
//
//   officialUrl  : the authority's page the card's "למקור הרשמי" opens.
//   edition      : the print stamp read out of the official file itself
//                  ("מעודכן ל-11.2025" on a Tax Authority form, "בל/250 (07.2026)"
//                  on a National Insurance one), verbatim and never advanced with
//                  the calendar. null when the card names an online report or a
//                  file the employer transmits, which has no printed edition, or
//                  when the official file prints none (the Employment Service's
//                  form 53).
//   editionYear  : for a form the authority issues per tax year, the tax year of
//                  the file that was read.
//   checkedOn    : the day the card's summary, audience and timing were compared
//                  with that page and file. Do not advance it without a new
//                  comparison: it is the date the page shows.
//
// The 2026-11-05 check is recorded in
// docs/seo/decision-log/2026-11-05-helpful-content-template-hubs-improve.md.
// The 2026-11-12 entries were compared with the National Insurance and
// Employment Service pages and PDFs read that day, one request at a time, for
// lane F (official forms; docs/seo/official-forms/). form-102 and form-100 keep
// 2026-11-05: their pages were not read again. An online form's officialUrl is
// the btl.gov.il page that lists it; the online service itself (govforms.gov.il,
// b2b.btl.gov.il) is linked from the card as a plain link and is never read.
// The B2 entries (form-6101, form-672, form-6127, form-6124 and form-6134) were
// compared with the National Insurance pages and PDFs read on 2026-11-12 for
// batch B2: the four form pages and PDFs of 6101, 672, 6127 and 6124 that
// morning, and the self-employed and debt pages, the 6134 page and its PDF that
// evening.
// Guarded by test/unit/seo-gov-form-sources.test.ts.
export const GOV_FORM_HUB_CHECKS = {
  'form-101': { officialUrl: 'https://www.gov.il/he/service/itc101', edition: '11.2025', editionYear: null, checkedOn: '2026-11-05' },
  'form-106': { officialUrl: 'https://www.gov.il/he/service/itc-106', edition: '1.2026', editionYear: null, checkedOn: '2026-11-05' },
  'form-116': { officialUrl: 'https://www.gov.il/he/service/tax-coordination-online', edition: '12.2024', editionYear: null, checkedOn: '2026-11-05' },
  'form-119': { officialUrl: 'https://www.gov.il/he/service/itc119', edition: '11.2024', editionYear: null, checkedOn: '2026-11-05' },
  'form-135': { officialUrl: 'https://www.gov.il/he/service/itc135', edition: '1.2026', editionYear: '2025', checkedOn: '2026-11-05' },
  'form-250': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/matanTipul.aspx',
    edition: '07.2026',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-283': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/tipulREfuiLeatzmaii.aspx',
    edition: '05.2010',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-284': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/bl284.aspx',
    edition: '08.2021',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-501': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Reserve_Service_forms/Pages/501%20-%20%D7%AA%D7%91%D7%99%D7%A2%D7%AA%20%D7%9E%D7%A2%D7%A1%D7%99%D7%A7%20%D7%9C%D7%94%D7%97%D7%96%D7%A8%D7%AA%20%D7%AA%D7%92%D7%9E%D7%95%D7%9C%D7%99%20%D7%9E%D7%99%D7%9C%D7%95%D7%90%D7%99%D7%9D.aspx',
    edition: '04.2023',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-1345': { officialUrl: 'https://www.gov.il/he/service/itc1345', edition: '10.2021', editionYear: null, checkedOn: '2026-11-05' },
  'form-1346': { officialUrl: 'https://www.gov.il/he/service/itc1346', edition: '1.2026', editionYear: '2025', checkedOn: '2026-11-05' },
  'form-5329': { officialUrl: 'https://www.gov.il/he/service/itc5329', edition: '8.2017', editionYear: null, checkedOn: '2026-11-05' },
  // itc2542 was read on 2026-11-05 in a headless Chromium, because gov.il answers a
  // scripted read of its /he/service/ pages with 403. The page says it was last
  // updated on 15.11.2020. Its form, Service_Pages_Income_tax_itc2542.pdf, is stamped
  // (5.2002) and is set in a legacy Hebrew font: pdftotext reads it only after its
  // glyphs are mapped back to ISO-8859-8.
  'form-2542': { officialUrl: 'https://www.gov.il/he/service/itc2542', edition: '5.2002', editionYear: null, checkedOn: '2026-11-05' },
  'form-poa-representative': { officialUrl: 'https://www.gov.il/he/service/itc2279a', edition: '8.2020', editionYear: null, checkedOn: '2026-11-05' },
  'form-161': { officialUrl: 'https://www.gov.il/he/pages/notice-of-retirement', edition: '1.2024', editionYear: null, checkedOn: '2026-11-05' },
  // Divuhach states the deadline (the 15th, for the month before); personal100 states that the report is online only.
  'form-102': { officialUrl: 'https://www.btl.gov.il/Insurance/Maasik/MToshavYisrael/DivuahVetashlum/Pages/Divuhach.aspx', edition: null, editionYear: null, checkedOn: '2026-11-05' },
  'form-126': { officialUrl: 'https://www.gov.il/he/pages/report126', edition: null, editionYear: null, checkedOn: '2026-11-05' },
  // National Insurance's own form 126, reported online only (b2b.btl.gov.il).
  'form-126-btl': { officialUrl: 'https://www.btl.gov.il/Insurance/Maasik/Pages/Tofes126.aspx', edition: null, editionYear: null, checkedOn: '2026-11-12' },
  'form-1301': {
    officialUrl: 'https://www.gov.il/he/pages/reporting-and-payment-2025-annual-tax-report-for-individuals',
    edition: '1.2026',
    editionYear: '2025',
    checkedOn: '2026-11-05',
  },
  'form-100': { officialUrl: 'https://www.btl.gov.il/Insurance/Maasik/Pages/personal100.aspx', edition: null, editionYear: null, checkedOn: '2026-11-05' },
  'form-1514': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/unemployment_forms/Pages/default.aspx',
    edition: '11.2017',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-unemployment-claim': { officialUrl: 'https://www.btl.gov.il/benefits/Unemployment/Pages/submit.aspx', edition: '05.2026', editionYear: null, checkedOn: '2026-11-12' },
  // 676, 699, 754 and the representative's power of attorney are online only:
  // their source is National Insurance's list of online forms.
  'form-676': {
    officialUrl: 'https://www.btl.gov.il/%d7%98%d7%a4%d7%a1%d7%99%d7%9d%20%d7%95%d7%90%d7%99%d7%a9%d7%95%d7%a8%d7%99%d7%9d/tfassim-mekuvanim/Pages/default.aspx',
    edition: null,
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-699': {
    officialUrl: 'https://www.btl.gov.il/%d7%98%d7%a4%d7%a1%d7%99%d7%9d%20%d7%95%d7%90%d7%99%d7%a9%d7%95%d7%a8%d7%99%d7%9d/tfassim-mekuvanim/Pages/default.aspx',
    edition: null,
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-754': {
    officialUrl: 'https://www.btl.gov.il/%d7%98%d7%a4%d7%a1%d7%99%d7%9d%20%d7%95%d7%90%d7%99%d7%a9%d7%95%d7%a8%d7%99%d7%9d/tfassim-mekuvanim/Pages/default.aspx',
    edition: null,
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-btl-power-of-attorney': {
    officialUrl: 'https://www.btl.gov.il/%d7%98%d7%a4%d7%a1%d7%99%d7%9d%20%d7%95%d7%90%d7%99%d7%a9%d7%95%d7%a8%d7%99%d7%9d/tfassim-mekuvanim/Pages/default.aspx',
    edition: null,
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  // The self-employed forms (batch B2): each source is the form's own page, and
  // the edition is the one printed on the PDF it links.
  'form-6101': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/6101%20-%20%20%D7%93%D7%99%D7%9F%20%D7%95%D7%97%D7%A9%D7%91%D7%95%D7%9F%20%D7%A8%D7%91%20%D7%A9%D7%A0%D7%AA%D7%99.aspx',
    edition: '06.2026',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-672': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/672%20-%20%D7%91%D7%A7%D7%A9%D7%94%20%D7%9C%D7%AA%D7%99%D7%A7%D7%95%D7%9F%20%D7%9E%D7%A7%D7%93%D7%9E%D7%95%D7%AA.aspx',
    edition: '10.2025',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-6127': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/meyatzgim/Pages/6127%20-%20%D7%94%D7%95%D7%A8%D7%90%D7%94%20%D7%9C%D7%97%D7%99%D7%95%D7%91%20%D7%97%D7%A9%D7%91%D7%95%D7%9F.aspx',
    edition: '06.2018',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-6124': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/Form6124.aspx',
    edition: '07.2019',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-6134': {
    officialUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/6134%20-%20%D7%91%D7%A7%D7%A9%D7%94%20%D7%9C%D7%91%D7%99%D7%98%D7%95%D7%9C%D7%94%D7%A4%D7%97%D7%AA%D7%AA%20%D7%A7%D7%A0%D7%A1%D7%95%D7%AA%20%D7%95%D7%94%D7%A6%D7%9E%D7%93%D7%94.aspx',
    edition: '11.2022',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  // 252 and 253 are linked from the volunteer pages, whose wording the cards follow.
  'form-252': {
    officialUrl: 'https://www.btl.gov.il/benefits/Volunteer_Rights/Pages/%D7%9C%D7%9E%D7%99%20%D7%94%D7%A1%D7%9E%D7%9B%D7%95%D7%AA%20%D7%9C%D7%94%D7%A4%D7%A0%D7%95%D7%AA%20%D7%9E%D7%AA%D7%A0%D7%93%D7%91%D7%99%D7%9D.aspx',
    edition: '12.2009',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  'form-253': {
    officialUrl: 'https://www.btl.gov.il/benefits/Volunteer_Rights/Pages/%D7%94%D7%92%D7%A9%D7%AA%20%D7%91%D7%A7%D7%A9%D7%94%20%D7%9C%D7%A7%D7%91%D7%9C%D7%AA%20%D7%90%D7%99%D7%A9%D7%95%D7%A8%20%D7%9B%D7%92%D7%95%D7%A3%20%D7%A6%D7%99%D7%91%D7%95%D7%A8%D7%99.aspx',
    edition: '09.2024',
    editionYear: null,
    checkedOn: '2026-11-12',
  },
  // The Employment Service's forms page gives the number 53; the PDF prints no number and no edition.
  'form-53': { officialUrl: 'https://www.taasuka.gov.il/about/kaforms/', edition: null, editionYear: null, checkedOn: '2026-11-12' },
}
