/**
 * @fileoverview Where respondents' answers live and who can read them, as the
 * form assistant knows it. The four privacy controls themselves are entries in
 * `client/data/capabilities.js`; this is the question that comes before them.
 * Every fact here is stated in `docs/features/form-privacy.mdx`, which is the
 * page to change first if any of it changes.
 */
export const privacyCapabilities = [
  {
    id: 'data-storage-and-access',
    area: 'privacy',
    summary: {
      en: 'Responses and files are stored on AWS in the United States, encrypted at rest, sent from the browser to Formy over an encrypted connection, and readable by the workspace and its integrations.',
      he: 'התגובות והקבצים נשמרים ב-AWS בארצות הברית, מוצפנים באחסון, עוברים מהדפדפן ל-Formy בחיבור מוצפן, ונגישים לסביבת העבודה ולאינטגרציות שלה.',
    },
    asks: {
      he: [
        'איפה נשמר המידע שממלאים בטופס',
        'אני צריך לדעת לגבי הפרטיות של המידע שממלאים בשאלון',
        'האם המידע מוצפן',
        'מי יכול לראות את התגובות',
        'האם השרתים בישראל',
        'האם אתם עומדים בחוק הגנת הפרטיות',
        'כמה זמן שומרים גיבויים',
      ],
      en: [
        'where is the data stored',
        'is the data encrypted',
        'who can see the responses',
        'are the servers in israel',
        'data residency',
      ],
    },
    keywords: {
      he: ['פרטיות', 'אבטחת מידע', 'הצפנה', 'שרתים', 'אחסון', 'גיבוי', 'אמזון', 'ארצות הברית', 'מאגר מידע'],
      en: ['privacy', 'security', 'encryption', 'servers', 'storage', 'backup', 'aws', 'gdpr', 'residency'],
    },
    knowledge:
      'Responses and uploaded files are stored on AWS in the United States (one region; there is no setting for another region and no Israeli or EU residency option on any plan). '
      + 'Traffic between the browser and Formy is encrypted with TLS, and data is encrypted at rest; database backups are automatic and kept for seven days. There is no field-level or end-to-end encryption: the application reads answers, which is what makes search, exports, integrations and conditional logic work. '
      + 'Who can read responses: the workspace members the owner invited, by role (admin, member, read-only), and every integration the owner connected — once an integration delivers a response, that copy is governed by that service, and deleting the response in Formy does not delete it there. '
      + 'Formy staff see counts, not answer content, except when the owner raises a support request and an authorised staff member signs in to reproduce it; starting that session is logged internally, and there is no access log the owner can view. '
      + 'Whether a form meets a particular law is a question for the owner\'s own advisor, not a claim to make. '
      + 'The controls that change what is collected are the measurement-consent prompt, IP collection, automatic deletion and masked input.',
    location: {
      labelKeys: [],
      files: ['docs/features/form-privacy.mdx'],
    },
    docs: 'features/form-privacy',
    see: ['tracking-consent', 'ip-collection', 'submission-retention', 'masked-input'],
  },
]

export default privacyCapabilities
