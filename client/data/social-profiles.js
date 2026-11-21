// Authoritative public profiles of the Formy brand.
//
// Single source of truth for two consumers that must never drift apart:
//   1. `components/global/SiteFooter.vue` — the visible, crawlable links.
//   2. `runtimeConfig.js` → `public.seo.organizationSameAs` — the Organization
//      `sameAs` array in the global JSON-LD graph (`lib/seo/global-jsonld.js`).
//
// Google corroborates a brand entity by matching the profiles it can crawl from
// the page against the ones declared in `sameAs`; a mismatch weakens the signal,
// so both sides read this list.
//
// Only profiles that exist and belong to Formy. Checked on 2026-10-17
// (docs/seo/entity-facts.md): each URL answers 200 and its page names Formy —
// the Facebook page "Formy - טפסים דיגיטליים בעברית לעסקים", the Instagram
// account @formy.co.il, the YouTube channel @formyil (channel id
// UCFeCM0ECiipkAIem8fQZbaQ) that carries the how-to videos, and the LinkedIn
// showcase page "Formy" under CodePal's page (organization id 145317729),
// which carries the About text of docs/seo/entity-profile-copy.md. LinkedIn's
// canonical address for it is the vanity /showcase/formyil/: the numeric
// /showcase/145317729/ sends signed-out visitors and crawlers to a login wall.
// CodePal's own LinkedIn page describes CodePal's business and is not a Formy
// profile, and the AGPL source archive (/open-source) is a code release.
export const SOCIAL_PROFILES = [
  {
    key: 'facebook',
    // `label` is the plain network name; `linkText` is the inflected Hebrew
    // phrase used to build the accessible name of the icon-only link
    // ("Formy בפייסבוק"), so the preposition cannot be concatenated in the
    // template.
    label: 'פייסבוק',
    linkText: 'בפייסבוק',
    url: 'https://www.facebook.com/formy.co.il/',
  },
  {
    key: 'instagram',
    label: 'אינסטגרם',
    linkText: 'באינסטגרם',
    url: 'https://www.instagram.com/formy.co.il/',
  },
  {
    key: 'youtube',
    label: 'יוטיוב',
    linkText: 'ביוטיוב',
    url: 'https://www.youtube.com/@formyil',
  },
  {
    key: 'linkedin',
    label: 'לינקדאין',
    linkText: 'בלינקדאין',
    url: 'https://www.linkedin.com/showcase/formyil/',
  },
]

export const SOCIAL_PROFILE_URLS = SOCIAL_PROFILES.map((profile) => profile.url)

export default SOCIAL_PROFILES
