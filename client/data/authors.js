// Named authors of Formy's public content: blog guides, comparisons, government-form
// and legal guides, and integration guides.
//
// A byline renders "<name>, <role>" and links to the author's page. The article
// JSON-LD carries the same person, following Google's author markup best practices:
// type Person, only the name in `name`, the role in `jobTitle`, and a `url` that leads
// to a page about the author
// (https://developers.google.com/search/docs/appearance/structured-data/article#author-bp).
//
// The facts are limited to what Formy can stand behind: the person's name, role and
// organization, and the photo and profile link the person supplied. Never add a
// credential, history, photo or profile link that is not recorded here first.
// `sameAs` lists only profiles that exist and belong to the person.
//
// Tomer Gal supplied his LinkedIn profile and his headshot on 2026-10-16. The headshot
// is a photograph, not AI-generated, stored without metadata in public/img/authors/.
// /img/** is cached as immutable, so a new photo needs new file names.
//
// A Person node carries `image` only on a page that shows the person's photo, and
// it names the file that page shows: the byline avatar (`{ image: 'avatar' }`) or
// the author page's photo (`{ image: 'photo' }`). Without the option a node has no
// `image`, so the site-wide Organization graph and an owner-review `reviewedBy`
// never claim a photo the reader cannot see (docs/seo/entity-facts.md).
//
// On 2026-11-04 he supplied his professional background in a guided interview: his
// roles and years, his education, his certification, the companies he co-founded
// and his contact address. He approved the texts built from them "as written"
// (docs/seo/decision-log/2026-11-04-helpful-content-who.md). They are recorded below
// as `bio`, `summary`, `career`, `education`, `certifications`, `coFounded` and
// `email`. His author page shows them, and its Person markup carries them
// (authorProfileJsonLd); a byline shows only his name and role.
//
// Adva Bar is recorded as a person, not as an author. Tomer Gal confirmed on
// 2026-11-04 that she agreed to be named. /about introduces her, and the
// Organization markup names her as a founder. She is kept out of AUTHORS, so no
// content can carry her byline, and she supplied no photo.
//
// Tomer Gal is responsible for the pages that carry his byline, and AI tools
// help him with drafts and research; a page says he approved it only from
// data/seo/tomer-approvals.js (docs/seo/decision-log/2026-11-27-authorship-narrow.md).
// AI is never listed as an author.

export const TOMER_GAL = Object.freeze({
  id: 'tomer-gal',
  name: 'תומר גל',
  alternateName: 'Tomer Gal',
  jobTitle: 'Co-founder and CTO',
  role: 'שותף מייסד ו-CTO ב-Formy',
  path: '/authors/tomer-gal',
  sameAs: Object.freeze(['https://www.linkedin.com/in/tomergal']),
  linkedin: 'https://www.linkedin.com/in/tomergal',
  email: 'tomer@formy.co.il',
  // Text A of 2026-11-04, approved as written: the author page shows it in full.
  bio: 'תומר גל הוא שותף מייסד ו-CTO של Formy. יש לו יותר מ-20 שנות ניסיון בתעשיית ההייטק הישראלית בפיתוח מוצרי תוכנה ובתכנון ארכיטקטורות מורכבות, כמהנדס תוכנה בכיר, ראש צוות טכני וארכיטקט תוכנה. מאז 2022 הוא ארכיטקט תוכנה בכיר במיקרוסופט. לפני כן היה ארכיטקט תוכנה בכיר ב-AppsFlyer (2020-2022), שם התמחה בתשתיות ותכנן את פלטפורמת התשתיות מהיום הראשון, ולפני כן מהנדס תוכנה בכיר ב-Broadcom. יש לו תואר B.Sc. במדעי המחשב מהמכללה האקדמית תל אביב-יפו (2012-2016) והסמכת Microsoft Certified: Azure Solutions Architect Expert. הוא גם שותף מייסד של CodePal, פלטפורמה לבניית אפליקציות בעזרת AI (vibe coding), ושל Glim, שהופכת תמונות לסרטון מונפש עם מוזיקה וכותרות בעברית בעזרת AI.',
  // The opening of text A, for /about and the Person `description`. It names
  // no employer, so nothing ties another company to Formy.
  summary: 'תומר גל הוא שותף מייסד ו-CTO של Formy. יש לו יותר מ-20 שנות ניסיון בתעשיית ההייטק הישראלית בפיתוח מוצרי תוכנה ובתכנון ארכיטקטורות מורכבות, כמהנדס תוכנה בכיר, ראש צוות טכני וארכיטקט תוכנה.',
  // Newest first. `organizationHe` is how Hebrew copy names the company;
  // Microsoft is his employer, stated as his role and nothing more: it is never
  // his `worksFor` and never shown as connected to Formy.
  career: Object.freeze([
    Object.freeze({ organization: 'Formy', role: 'שותף מייסד ו-CTO', from: '2026-04', period: 'מאפריל 2026' }),
    Object.freeze({ organization: 'Microsoft', organizationHe: 'מיקרוסופט', role: 'ארכיטקט תוכנה בכיר', from: '2022', period: 'מאז 2022' }),
    Object.freeze({
      organization: 'AppsFlyer',
      role: 'ארכיטקט תוכנה בכיר',
      from: '2020',
      to: '2022',
      period: '2020-2022',
      detail: 'התמחה בתשתיות ותכנן את פלטפורמת התשתיות מהיום הראשון',
    }),
    Object.freeze({ organization: 'Broadcom', role: 'מהנדס תוכנה בכיר' }),
  ]),
  education: Object.freeze([
    Object.freeze({
      degree: 'B.Sc.',
      field: 'מדעי המחשב',
      institution: 'המכללה האקדמית תל אביב-יפו',
      institutionEn: 'The Academic College of Tel Aviv-Yaffo',
      period: '2012-2016',
    }),
  ]),
  certifications: Object.freeze([
    Object.freeze({ name: 'Microsoft Certified: Azure Solutions Architect Expert' }),
  ]),
  coFounded: Object.freeze([
    Object.freeze({ name: 'CodePal', description: 'פלטפורמה לבניית אפליקציות בעזרת AI (vibe coding)' }),
    Object.freeze({ name: 'Glim', description: 'הופכת תמונות לסרטון מונפש עם מוזיקה וכותרות בעברית בעזרת AI' }),
  ]),
  // The subjects his background and his pages cover, in the author page's own words.
  knowsAbout: Object.freeze(['פיתוח מוצרי תוכנה', 'תכנון ארכיטקטורות מורכבות', 'תשתיות', 'טפסים דיגיטליים', 'חתימה דיגיטלית']),
  photo: Object.freeze({
    alt: 'תומר גל, שותף מייסד ו-CTO של Formy',
    // The author page: 400×400, shown at up to 128 CSS pixels.
    webp: '/img/authors/tomer-gal-400.webp',
    jpg: '/img/authors/tomer-gal-400.jpg',
    size: 400,
    // Bylines: 96×96, cropped to the face, shown at 24 CSS pixels.
    avatarWebp: '/img/authors/tomer-gal-96.webp',
    avatarJpg: '/img/authors/tomer-gal-96.jpg',
    avatarSize: 96,
  }),
})

// A person, not an author: never add her to AUTHORS.
export const ADVA_BAR = Object.freeze({
  id: 'adva-bar',
  name: 'אדוה בר',
  alternateName: 'Adva Bar',
  jobTitle: 'Co-founder and CEO',
  role: 'שותפה מייסדת ו-CEO של Formy',
  // Her section on /about, which is also her Person `@id`.
  anchor: 'adva-bar',
  // She is part of Formy, so her node points `worksFor` at its Organization.
  worksForFormy: true,
  sameAs: Object.freeze(['https://www.linkedin.com/in/adva-bar/']),
  linkedin: 'https://www.linkedin.com/in/adva-bar/',
  // Text B of 2026-11-04, approved as written.
  bio: 'אדוה בר היא שותפה מייסדת ו-CEO של Formy, מעצבת המוצר ומובילת הצלחת הלקוחות. היא אחראית על הקשר עם הלקוחות, ולפעמים גם על שותפויות. אדוה ותומר הקימו יחד גם את CodePal, ו-Formy היא מוצר של CodePal.',
})

const AUTHORS = Object.freeze({ [TOMER_GAL.id]: TOMER_GAL })

export const AUTHOR_IDS = Object.freeze(Object.keys(AUTHORS))

/** The author record for a content entry's `author` id, or null when unknown. */
export const getAuthor = (id) => (typeof id === 'string' && Object.hasOwn(AUTHORS, id) ? AUTHORS[id] : null)

// Everyone the site names, authors or not.
const PEOPLE = Object.freeze({ [TOMER_GAL.id]: TOMER_GAL, [ADVA_BAR.id]: ADVA_BAR })

export const PERSON_IDS = Object.freeze(Object.keys(PEOPLE))

/** The record of a person the site names, or null when unknown. */
export const getPerson = (id) => (typeof id === 'string' && Object.hasOwn(PEOPLE, id) ? PEOPLE[id] : null)

const stripTrailingSlash = (origin) => String(origin || '').replace(/\/$/, '')

/** Absolute author-page URL when the origin is known, else the site path. */
export const authorUrl = (author, origin) => `${stripTrailingSlash(origin)}${author.path}`

// The photo a page shows, by the file its img element loads: the byline avatar or
// the author page's photo. The JPEG is the img src; the WebP is only a source for it.
const SHOWN_PHOTO_FILES = Object.freeze({ avatar: 'avatarJpg', photo: 'jpg' })

/**
 * The URL of the photo a page shows of this person (`'avatar'` or `'photo'`), on
 * the site origin like every other JSON-LD URL, or null when the page shows none
 * or the person supplied no photo.
 */
export const shownPhotoUrl = (person, origin, shown) => {
  const file = Object.hasOwn(SHOWN_PHOTO_FILES, shown) ? person.photo?.[SHOWN_PHOTO_FILES[shown]] : null
  return file ? `${stripTrailingSlash(origin)}${file}` : null
}

/**
 * The Person node for an article's `author` (and an author page's `mainEntity`).
 * With an origin it carries a stable `@id` and points `worksFor` at the site-wide
 * Organization node (`<origin>/#organization`, lib/seo/global-jsonld.js).
 *
 * `options.image` names the photo the page shows next to his name: `'avatar'` on
 * a byline, `'photo'` on the author page. Without it the node has no `image`.
 */
export const authorPersonJsonLd = (author, origin, options = {}) => {
  const base = stripTrailingSlash(origin)
  const url = authorUrl(author, base)
  const image = shownPhotoUrl(author, base, options?.image)
  return {
    '@type': 'Person',
    ...(base ? { '@id': `${url}#person` } : {}),
    name: author.name,
    alternateName: author.alternateName,
    jobTitle: author.jobTitle,
    url,
    ...(image ? { image } : {}),
    worksFor: base ? { '@id': `${base}/#organization` } : { '@type': 'Organization', name: 'Formy' },
    ...(author.sameAs.length ? { sameAs: [...author.sameAs] } : {}),
  }
}

/**
 * The Person node for anyone the site names: an author's byline node, or, for
 * a person without an author page, a node whose `@id` is her section on /about.
 * Only a person recorded with `worksForFormy` is said to work for Formy.
 * `options.image` works as it does for authorPersonJsonLd.
 */
export const personJsonLd = (person, origin, options = {}) => {
  if (person.path) return authorPersonJsonLd(person, origin, options)
  const base = stripTrailingSlash(origin)
  const image = shownPhotoUrl(person, base, options?.image)
  return {
    '@type': 'Person',
    ...(base && person.anchor ? { '@id': `${base}/about#${person.anchor}` } : {}),
    name: person.name,
    alternateName: person.alternateName,
    jobTitle: person.jobTitle,
    ...(image ? { image } : {}),
    ...(person.worksForFormy
      ? { worksFor: base ? { '@id': `${base}/#organization` } : { '@type': 'Organization', name: 'Formy' } }
      : {}),
    ...(person.sameAs?.length ? { sameAs: [...person.sameAs] } : {}),
  }
}

/**
 * What only the author page adds to his Person node, because only that page
 * shows it: the summary, the college, the certification, the subjects and the
 * contact address. No employer appears here; `worksFor` stays Formy.
 */
export const authorProfileJsonLd = (author) => ({
  ...(author.summary ? { description: author.summary } : {}),
  ...(author.email ? { email: author.email } : {}),
  ...(author.education?.length
    ? {
        alumniOf: author.education.map((entry) => ({
          '@type': 'CollegeOrUniversity',
          name: entry.institution,
          ...(entry.institutionEn ? { alternateName: entry.institutionEn } : {}),
        })),
      }
    : {}),
  ...(author.certifications?.length
    ? {
        hasCredential: author.certifications.map((entry) => ({
          '@type': 'EducationalOccupationalCredential',
          name: entry.name,
          credentialCategory: 'certification',
        })),
      }
    : {}),
  ...(author.knowsAbout?.length ? { knowsAbout: [...author.knowsAbout] } : {}),
})
