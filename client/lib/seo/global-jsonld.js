// Formy global structured-data contract.
//
// The Organization, WebSite and product SoftwareApplication nodes defined here
// are the *root* of the site's JSON-LD graph. They are emitted once, site-wide,
// from app.vue, and a large number of page-level JSON-LD blocks reference them
// by `@id` (`<origin>/#organization`, `<origin>/#website`,
// `<origin>/#software-application`) instead of re-declaring a thinner duplicate
// node — e.g. templates/[slug].vue (CreativeWork publisher +
// isPartOf), blog/[slug].vue, the legal pages, and the homepage
// SoftwareApplication `provider`. Keeping the builder here (pure, with the
// entity facts in data/ as its only inputs) makes that shared contract a single
// source of truth and lets a unit test pin it so the `@id` references can never
// silently dangle. The facts themselves (name, description, operator) live in
// data/formy-entity.js and docs/seo/entity-facts.md.

import { ADVA_BAR, TOMER_GAL, authorPersonJsonLd, personJsonLd } from '../../data/authors.js'
import {
  FORMY_DESCRIPTION_HE,
  FORMY_DISAMBIGUATING_DESCRIPTION_EN,
  FORMY_FOUNDING_DATE,
  FORMY_KNOWS_ABOUT_EN,
  FORMY_HEBREW_NAME,
  FORMY_NAME,
  FORMY_OPERATOR_ADDRESS,
  FORMY_OPERATOR_BUSINESS_NUMBER,
  FORMY_OPERATOR_LEGAL_NAME,
  FORMY_OPERATOR_NAME,
  FORMY_OPERATOR_URL,
} from '../../data/formy-entity.js'

// Canonical Hebrew description of the Formy product/organization: the site
// footer shows the same sentence on every page. Exported so callers and tests
// share the exact string.
export const FORMY_ORGANIZATION_DESCRIPTION = FORMY_DESCRIPTION_HE

// Hebrew transliteration(s) of the Latin brand "Formy". Google's Organization
// + Site Names guidance treats `alternateName` as "another common name your
// organization goes by" and uses it (alongside `name`) to pick the site name
// shown in Search and to DISAMBIGUATE the entity. Brand-defense queries land on
// both writing systems — 'formy' (Latin) and 'פורמי' (Hebrew) — so emitting the
// Hebrew name as an explicit alternateName bridges the two strings to one
// entity instead of letting Google rank a foreign "Formy" for the Latin query.
export const FORMY_BRAND_ALTERNATE_NAMES = Object.freeze([FORMY_HEBREW_NAME])

// "Formy" is also an npm form library, other products' names and a word in
// Polish, Czech and Slovak, and answer engines have mixed them up (GEO audit of
// 2026-11-26, E2). One English sentence on the Organization and on the product
// says which Formy this is; `knowsAbout` names the subjects its pages cover.
export const FORMY_DISAMBIGUATING_DESCRIPTION = FORMY_DISAMBIGUATING_DESCRIPTION_EN
export const FORMY_KNOWS_ABOUT = FORMY_KNOWS_ABOUT_EN

// Registered operating company behind the Formy product brand. Distinct from
// `name` (the brand), so it maps to schema.org/legalName — a trust + entity
// disambiguation signal Google reads on the home-page Organization node.
export const FORMY_LEGAL_NAME = FORMY_OPERATOR_LEGAL_NAME

// The same company as an organization of its own, at its own site: Formy is a
// product of CodePal. `legalName` says what the operator is called; this says
// where it is, and it is the website Meta verified CodePal's business with.
// The site footer and /about state it in words and link the same URL.
export const FORMY_PARENT_ORGANIZATION = Object.freeze({
  '@type': 'Organization',
  name: FORMY_OPERATOR_NAME,
  url: FORMY_OPERATOR_URL,
})

// People the Organization names as its staff, as the same Person nodes their
// bylines and author pages carry (data/authors.js, one `@id` per person). Only
// people whose role is stated on the site: Tomer Gal (/about, the author
// page). The role is `jobTitle`.
export const FORMY_ORGANIZATION_EMPLOYEES = Object.freeze([TOMER_GAL])

// The people who founded Formy, and when, as /about states them ("מי אנחנו",
// "איך Formy התחילה"): Tomer Gal and Adva Bar, in April 2026. Tomer Gal
// supplied and approved these facts on 2026-11-04 (docs/seo/entity-facts.md).
// A founder who is also an employee is referenced by `@id`, so the graph
// declares each person once; Adva Bar's node is her section on /about.
export const FORMY_ORGANIZATION_FOUNDERS = Object.freeze([TOMER_GAL, ADVA_BAR])
export const FORMY_ORGANIZATION_FOUNDING_DATE = FORMY_FOUNDING_DATE

// The one SoftwareApplication node for Formy itself. The home page and /about
// both describe the product, so they share one `@id` (and these core facts)
// instead of declaring two different applications with two descriptions.
export const formySoftwareApplicationId = (origin) => `${stripTrailingSlash(origin)}/#software-application`

// A reference to that node, for a page-level node that points at the product
// (a feature page's SoftwareApplication `isPartOf`, a template's `provider`).
// The node itself is in the site-wide graph below, so the reference resolves
// on every page.
export const formySoftwareApplicationRef = (origin) => {
  const base = stripTrailingSlash(origin)
  return base ? { '@id': formySoftwareApplicationId(base) } : undefined
}

// The same for the Organization: one `@id` instead of an inline "Formy"
// Organization a page declares for itself. Without an origin (a local build
// with no app URL) the page keeps a minimal inline node, as before.
export const formyOrganizationRef = (origin, appName = FORMY_NAME) => {
  const base = stripTrailingSlash(origin)
  return base ? { '@id': `${base}/#organization` } : { '@type': 'Organization', name: appName }
}

export const buildFormySoftwareApplicationCore = ({ origin, appName = FORMY_NAME } = {}) => {
  const base = stripTrailingSlash(origin)
  return {
    '@type': 'SoftwareApplication',
    ...(base ? { '@id': formySoftwareApplicationId(base) } : {}),
    name: appName,
    alternateName: FORMY_HEBREW_NAME,
    url: `${base}/`,
    description: FORMY_DESCRIPTION_HE,
    disambiguatingDescription: FORMY_DISAMBIGUATING_DESCRIPTION,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    // The product is run in Hebrew; a form can be built in Hebrew or in English.
    inLanguage: ['he', 'en'],
    ...(base ? { provider: { '@id': `${base}/#organization` } } : {}),
  }
}

// CodePal operates out of Israel. `areaServed` below says who we sell to;
// `address.addressCountry` says where the operating entity itself is based.
// Google reads them as separate signals, and the second one is what binds the
// entity to Israel rather than to a foreign "Formy" of the same name.
export const FORMY_ORGANIZATION_COUNTRY = 'IL'

// The operator's registered address (data/formy-entity.js), the one /about
// prints, and its עוסק מורשה number as `vatID`.
export const FORMY_ORGANIZATION_ADDRESS = Object.freeze({
  streetAddress: FORMY_OPERATOR_ADDRESS.streetEn,
  addressLocality: FORMY_OPERATOR_ADDRESS.cityEn,
  postalCode: FORMY_OPERATOR_ADDRESS.postalCode,
})

// Build the absolute logo URL from a configured value that may be a path or an
// already-absolute URL.
export const resolveOrganizationLogoUrl = (logo, origin) => {
  const value = logo || '/img/logo.png'
  if (/^https?:/i.test(value)) return value
  if (!origin) return value
  return `${origin}${value.startsWith('/') ? value : `/${value}`}`
}

// Parse the comma-separated `organizationSameAs` config into a clean array.
export const parseOrganizationSameAs = (raw) =>
  String(raw || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)

const stripTrailingSlash = (origin) => String(origin || '').replace(/\/$/, '')

// Build the global `@graph` (Organization + WebSite) for a given origin.
// Returns `null` when no origin is known so callers can skip emitting an
// origin-less, unmergeable node.
export const buildGlobalJsonLdGraph = ({
  origin,
  appName = FORMY_NAME,
  organizationLogo,
  organizationSameAs = [],
  description = FORMY_ORGANIZATION_DESCRIPTION,
  disambiguatingDescription = FORMY_DISAMBIGUATING_DESCRIPTION,
  knowsAbout = FORMY_KNOWS_ABOUT,
  alternateName = FORMY_BRAND_ALTERNATE_NAMES,
  legalName = FORMY_LEGAL_NAME,
  parentOrganization = FORMY_PARENT_ORGANIZATION,
  addressCountry = FORMY_ORGANIZATION_COUNTRY,
  address = FORMY_ORGANIZATION_ADDRESS,
  vatID = FORMY_OPERATOR_BUSINESS_NUMBER,
  employees = FORMY_ORGANIZATION_EMPLOYEES,
  founders = FORMY_ORGANIZATION_FOUNDERS,
  foundingDate = FORMY_ORGANIZATION_FOUNDING_DATE,
  // The product's core SoftwareApplication node, so that every page declares
  // the one Formy product its own nodes point at (feature pages, template
  // services, /about and the home page, which add their offers and feature
  // lists under the same `@id`). Off on a customer's public form: the page is
  // the customer's.
  includeSoftwareApplication = true,
} = {}) => {
  const base = stripTrailingSlash(origin)
  if (!base) return null

  const logoUrl = resolveOrganizationLogoUrl(organizationLogo, base)
  const sameAs = Array.isArray(organizationSameAs)
    ? organizationSameAs.filter(Boolean)
    : parseOrganizationSameAs(organizationSameAs)
  // Normalize alternateName to a clean array, then collapse to a scalar when a
  // single value (Google accepts string or array; a scalar is the tidier form
  // every example uses) and omit entirely when empty.
  const alternateNames = (Array.isArray(alternateName) ? alternateName : [alternateName])
    .map((value) => String(value || '').trim())
    .filter((value) => value && value !== appName)
  const alternateNameValue = alternateNames.length === 1 ? alternateNames[0] : alternateNames
  // The full Person node, with the `@id` its bylines and author page use, so
  // the graph needs no other block to resolve it. It has no `image`: this graph
  // is on every page, and most pages show no photo of him. A page that shows
  // one (a byline avatar, the author page) adds `image` to its own node under
  // the same `@id`.
  const employee = (employees || []).filter(Boolean).map((person) => authorPersonJsonLd(person, base))
  const employeeIds = new Set(employee.map((node) => node['@id']))
  const founder = (founders || []).filter(Boolean).map((person) => {
    const node = personJsonLd(person, base)
    return employeeIds.has(node['@id']) ? { '@id': node['@id'] } : node
  })

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${base}/#organization`,
        name: appName,
        ...(alternateNames.length ? { alternateName: alternateNameValue } : {}),
        ...(legalName && legalName !== appName ? { legalName } : {}),
        ...(parentOrganization ? { parentOrganization: { ...parentOrganization } } : {}),
        url: `${base}/`,
        logo: {
          '@type': 'ImageObject',
          '@id': `${base}/#organization-logo`,
          url: logoUrl,
          contentUrl: logoUrl,
          width: 512,
          height: 512,
          caption: appName,
        },
        image: { '@id': `${base}/#organization-logo` },
        description,
        ...(disambiguatingDescription ? { disambiguatingDescription } : {}),
        ...(knowsAbout?.length ? { knowsAbout: [...knowsAbout] } : {}),
        ...(addressCountry
          ? { address: { '@type': 'PostalAddress', ...(address || {}), addressCountry } }
          : {}),
        ...(vatID ? { vatID } : {}),
        areaServed: { '@type': 'Country', name: 'IL' },
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'customer support',
          email: 'support@formy.co.il',
          availableLanguage: ['he', 'en'],
          areaServed: 'IL',
        },
        ...(sameAs.length ? { sameAs } : {}),
        ...(employee.length ? { employee } : {}),
        ...(founder.length ? { founder } : {}),
        ...(foundingDate ? { foundingDate } : {}),
        publishingPrinciples: `${base}/editorial-policy`,
      },
      {
        '@type': 'WebSite',
        '@id': `${base}/#website`,
        url: `${base}/`,
        name: appName,
        ...(alternateNames.length ? { alternateName: alternateNameValue } : {}),
        inLanguage: 'he-IL',
        publisher: { '@id': `${base}/#organization` },
        ...(includeSoftwareApplication ? { about: { '@id': formySoftwareApplicationId(base) } } : {}),
        potentialAction: {
          '@type': 'SearchAction',
          target: `${base}/templates?search={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
      ...(includeSoftwareApplication ? [buildFormySoftwareApplicationCore({ origin: base, appName })] : []),
    ],
  }
}
