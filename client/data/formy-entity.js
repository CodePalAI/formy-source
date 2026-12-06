// Formy as an entity: the one name, the one description and the facts that
// every surface describing Formy repeats. The human-readable record, with the
// source and check date of each fact, is docs/seo/entity-facts.md.
//
// Search engines and AI assistants decide what Formy is from the places that
// describe it: the site-wide Organization and WebSite JSON-LD
// (lib/seo/global-jsonld.js), the SoftwareApplication on the home page and on
// /about, the default meta and Open Graph description (i18n `app.seo`), the
// site footer, the web app manifest, the author page and public/llms.txt. Each
// of them reads the strings below, or test/unit/formy-entity-consistency.test.ts
// pins its copy to them, so no surface describes a second, different Formy.
//
// Change a fact here only after checking it against production, and record
// the date and the source in docs/seo/entity-facts.md.

/** The brand in Latin script: the site name, and the name on every page. */
export const FORMY_NAME = 'Formy'

/** The brand in Hebrew script (`alternateName` in the JSON-LD). */
export const FORMY_HEBREW_NAME = 'פורמי'

/**
 * The bridge between the two scripts. It belongs only on the pages that define
 * the entity: the home page, the /solutions hub, the author page and llms.txt
 * (DoD C6). Repeated on every page it would read as keyword stuffing.
 */
export const FORMY_BRIDGE_NAME = `${FORMY_NAME} (${FORMY_HEBREW_NAME})`

/** The one-line description, in Hebrew. */
export const FORMY_DESCRIPTION_HE = 'Formy היא מערכת ישראלית לבניית טפסים דיגיטליים בעברית לעסקים ולארגונים, עם חתימה דיגיטלית בתוך הטופס ושליחת מסמכים לחתימה.'

/** The same sentence in English, for llms.txt and English listings. */
export const FORMY_DESCRIPTION_EN = 'Formy is an Israeli, Hebrew-first online form builder for businesses and organizations, with electronic signatures inside the form and documents sent out for signature.'

/**
 * What tells this Formy apart from the other things called "formy" in
 * English (an open-source JavaScript form library on npm, other products and
 * sites with the name, and the Polish, Czech and Slovak word for "forms"):
 * `disambiguatingDescription` on the Organization and the product
 * (lib/seo/global-jsonld.js). English, because the collision is in English.
 */
export const FORMY_DISAMBIGUATING_DESCRIPTION_EN = 'Formy (formy.co.il) is an Israeli, Hebrew-first online form builder with built-in electronic signatures; it is not the open-source JavaScript form library named formy on npm.'

/**
 * The subjects the Organization's own pages cover (`knowsAbout`): each is a
 * hub or feature page on formy.co.il (/features, /features/digital-signature,
 * /features/hebrew-rtl-forms, /features/paper-form-to-digital).
 */
export const FORMY_KNOWS_ABOUT_EN = Object.freeze([
  'Online form builders',
  'Electronic signatures',
  'Hebrew and right-to-left (RTL) forms',
  'Converting paper forms to online forms',
])

/** The business that operates Formy (README.md, /about). */
export const FORMY_OPERATOR_NAME = 'CodePal'

/** How the operator is described in Hebrew copy. */
export const FORMY_OPERATOR_HE = 'CodePal, עוסק מורשה בישראל'

/**
 * The operator's registration details, which a distance seller must disclose
 * (Consumer Protection Law, 1981, section 14ג(א)(1): the business's name,
 * identity number and address). Supplied and approved for publication by
 * Tomer Gal on 2026-11-18. The brand stays FORMY_OPERATOR_NAME everywhere
 * else; this is the registered business behind it.
 */
export const FORMY_OPERATOR_LEGAL_NAME = 'CodePal.AI'
export const FORMY_OPERATOR_LEGAL_NAME_HE = 'קודפאל'
export const FORMY_OPERATOR_BUSINESS_NUMBER = '205666134'
export const FORMY_OPERATOR_ADDRESS = Object.freeze({
  streetHe: 'חושן 10',
  streetEn: 'Hoshen 10',
  cityHe: 'נס ציונה',
  cityEn: 'Ness Ziona',
  postalCode: '7403766',
  country: 'IL',
})
/** The disclosure line, in Hebrew, as /about and the terms print it. */
export const FORMY_OPERATOR_DISCLOSURE_HE = `${FORMY_OPERATOR_LEGAL_NAME} (${FORMY_OPERATOR_LEGAL_NAME_HE}), עוסק מורשה מס׳ ${FORMY_OPERATOR_BUSINESS_NUMBER}, ${FORMY_OPERATOR_ADDRESS.streetHe}, ${FORMY_OPERATOR_ADDRESS.cityHe}, מיקוד ${FORMY_OPERATOR_ADDRESS.postalCode}`

/**
 * The operator's own website (README.md): the one Meta verified CodePal's
 * business portfolio with. Every surface that states the relationship links
 * it. Checked on 2026-10-20: it answers 200 as CodePal's site.
 */
export const FORMY_OPERATOR_URL = 'https://codepal.ai/'

/**
 * The brand and its operator, in English: "Formy by CodePal", the WhatsApp
 * Business display name requested from Meta. Meta approves a display name
 * only when the site's own branding shows the same relationship to the
 * business it verified, so the site footer shows it on every page. A
 * tagline, not a name: the site name stays FORMY_NAME.
 */
export const FORMY_BY_OPERATOR_EN = `${FORMY_NAME} by ${FORMY_OPERATOR_NAME}`

/**
 * The relationship in one English sentence: the site footer and llms.txt.
 * /about says it in Hebrew, with the followed link to the operator's site,
 * and its footer carries this line like every other page's.
 */
export const FORMY_OPERATOR_STATEMENT_EN = `${FORMY_NAME} is a product of ${FORMY_OPERATOR_NAME}.`

/**
 * When Formy started: April 2026, as /about says ("איך Formy התחילה") and the
 * Organization's `foundingDate` (lib/seo/global-jsonld.js). Tomer Gal stated
 * and approved it on 2026-11-04; the repository's first commit is of
 * 2026-04-22. The founders are in data/authors.js.
 */
export const FORMY_FOUNDING_DATE = '2026-04'

/** The day the facts in this module were last checked against production. */
export const FORMY_ENTITY_FACTS_CHECKED_AT = '2026-10-17'
