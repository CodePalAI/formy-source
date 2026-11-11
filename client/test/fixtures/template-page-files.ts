// Fixture data files for the per-template video and page override contract
// (client/data/templates/README.md). Every slug here is synthetic; no real
// template's data is defined by a test.

export const FIXTURE_VIDEO_SLUG = 'synthetic-template-with-video'
export const FIXTURE_VERSION = 'a1b2c3d4'

export function templateVideoFixture(slug = FIXTURE_VIDEO_SLUG, extra: Record<string, unknown> = {}) {
  const base = `${slug}.${FIXTURE_VERSION}`
  return {
    schema: 1,
    slug,
    version: FIXTURE_VERSION,
    recordedAt: '2026-10-05T10:00:00Z',
    uploadDate: '2026-10-06',
    title: 'סרטון הדגמה: ממלאים וחותמים על התבנית מהנייד',
    description: 'בסרטון רואים איך פותחים את התבנית, ממלאים את כל הפרטים בטלפון, חותמים בשדה החתימה ושולחים את הטופס המוכן, וגם איפה מוצאים אחר כך את התשובות.',
    duration: 47.3,
    width: 1280,
    height: 720,
    media: {
      video: `${base}.mp4`,
      poster: { jpg: `${base}.jpg`, webp: `${base}.webp`, avif: `${base}.avif` },
      captions: `${base}.he.vtt`,
      bytes: { video: 5123456, jpg: 123456, webp: 61234, avif: 40123, captions: 1200 },
    },
    portrait: null,
    chapters: [
      { start: 0, title: 'פתיחה' },
      { start: 12.4, title: 'ממלאים את הפרטים' },
      { start: 30.2, title: 'חותמים ושולחים' },
    ],
    cues: [
      { start: 0.3, end: 4.6, text: 'כך ממלאים את התבנית מהנייד.' },
      { start: 5, end: 9.5, text: 'פותחים את הקישור ומתחילים.' },
      { start: 12.6, end: 17, text: 'ממלאים שם, תאריך ופרטי קשר.' },
      { start: 30.4, end: 36, text: 'חותמים באצבע ושולחים.' },
    ],
    placement: 'after-preview',
    youtubeId: null,
    placements: [],
    ...extra,
  }
}

export const FIXTURE_PAGE_SLUG = 'synthetic-template-with-override'

export function templatePageOverrideFixture(slug = FIXTURE_PAGE_SLUG, extra: Record<string, unknown> = {}) {
  return {
    schema: 1,
    slug,
    seo_title: 'תבנית סינתטית לבדיקה: טופס מקוון עם חתימה',
    seo_description: 'תבנית סינתטית לבדיקת שכבת הדף: ממלאים את הטופס מהנייד, חותמים באצבע ושולחים. התשובות נשמרות בחשבון ואפשר לייצא אותן לקובץ.',
    h1: 'כותרת סינתטית מקובץ הדף',
    short_description: 'תיאור קצר סינתטי מקובץ הדף.',
    intro: 'פסקת פתיחה סינתטית שעונה מיד על השאלה של מי שהגיע לדף, לפני כל דבר אחר.',
    description: '<h2 id="what">מה יש בתבנית</h2><p>גוף סינתטי.</p>',
    questions: [
      { question: 'שאלה סינתטית ראשונה?', answer: 'תשובה סינתטית ראשונה.' },
      { question: 'שאלה סינתטית שנייה?', answer: 'תשובה סינתטית שנייה.' },
    ],
    sources: [
      { title: 'מקור סינתטי ראשון', url: 'https://www.gov.il/he/departments/synthetic-guide', publisher: 'רשות סינתטית', accessed: '2026-10-05' },
      { title: 'מקור סינתטי שני', url: 'https://www.btl.gov.il/synthetic.pdf' },
    ],
    related_templates: ['synthetic-related-one'],
    keywords: ['ביטוי סינתטי ראשון', 'ביטוי סינתטי שני'],
    last_reviewed: '2026-10-05',
    download_url: 'https://www.gov.il/BlobFolder/synthetic.pdf',
    download_label: 'הורדת הטופס הרשמי',
    official_source: {
      url: 'https://www.gov.il/he/service/synthetic-form',
      name: 'טופס סינתטי',
      publisher: 'רשות סינתטית',
      date_modified: '2026-08-09',
    },
    ...extra,
  }
}
