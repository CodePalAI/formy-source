/**
 * /help/connect-chatgpt-or-claude: connecting Claude or ChatGPT to a Formy
 * account over MCP, choosing what it may read, and disconnecting it.
 *
 * Sources: client/data/seo/ai-assistants.js (labels pinned by its page test;
 * limits from api/config/mcp.php and mcp-operations.php; vendor steps from
 * Anthropic's and OpenAI's documentation read 2026-10-16), pages/settings/mcp
 * (connections, consent), the manifest entry connect-ai-assistants (switch
 * mcp, on), and SEO #21's finding that production exposes read tools only.
 * Checked 2026-10-17. The consent steps follow the one-screen choice the
 * consent page opens on since 2026-10-17 (components/mcp/McpSimpleConsent.vue);
 * the permission editor is its advanced settings.
 */

export default {
  intro: [
    'ב-Formy מחברים את Claude או את ChatGPT לחשבון דרך MCP, תקן פתוח לחיבור עוזרי AI לשירותים: מוסיפים בעוזר את הכתובת `https://formy.co.il/mcp`, מתחברים ל-Formy ובוחרים בדיוק מה העוזר רשאי לקרוא. אחר כך שואלים אותו בשיחה, למשל "כמה נרשמו השבוע לכל קבוצה?".',
    'החיבור זמין בכל המסלולים של Formy, כולל Free, ולא עולה כסף. נכון ל-17 באוקטובר 2026 העוזר יכול רק לקרוא: הוא לא יוצר, לא עורך ולא שולח טפסים.',
  ],
  before: [
    'ב-Claude: כל המסלולים, באתר claude.ai ובאפליקציה למחשב. במסלול החינמי של Claude אפשר להוסיף מחבר מותאם אחד.',
    'ב-ChatGPT: בדפדפן בלבד, בחשבון Business,‏ Enterprise או Edu. בחשבון Pro אפשר לחבר לקריאה ושליפה בלבד, וזה מספיק ל-Formy. לפי OpenAI, בחשבונות Free ו-Plus אי אפשר להוסיף שרת MCP.',
    'החליטו מראש אילו טפסים ושדות העוזר צריך. מה שהוא קורא עובר לספק שלו, Anthropic או OpenAI.',
  ],
  steps: [
    {
      title: 'פותחים את דף החיבורים ב-Formy',
      figure: 'aiConnectGuide',
      text: 'בהגדרות החשבון ב-Formy עוברים ללשונית [[mcp.settings_label]] ולוחצים [[mcp.manage_connections]]. הדף מציג את השלבים לכל עוזר ומתעדכן כשהחיבור מאושר.',
    },
    {
      title: 'ב-Claude: מוסיפים מחבר מותאם',
      text: 'פותחים [[ext:Customize]] ואז [[ext:Connectors]], לוחצים [[ext:+ Add]] ובוחרים [[ext:Add custom connector]]. בשם כותבים Formy, מדביקים את הכתובת `https://formy.co.il/mcp` ולוחצים [[ext:Continue]]. בהגדרות ההתחברות משאירים את ברירת המחדל של Claude ולוחצים [[ext:Add]].',
      note: 'בחשבון Team או Enterprise של Claude, בעלי הארגון מוסיפים את Formy פעם אחת, וכל אחד מחבר את החשבון שלו.',
    },
    {
      title: 'ב-ChatGPT: מוסיפים שרת MCP',
      text: 'בדפדפן פותחים [[ext:Plugins]], לוחצים [[ext:+]] ובוחרים [[ext:Add custom MCP server]]. בשם כותבים Formy, מדביקים את הכתובת `https://formy.co.il/mcp`, ובאימות בוחרים [[ext:OAuth]]. ChatGPT מציג אזהרה לפני שמוסיפים שרת מותאם; זה צפוי.',
    },
    {
      title: 'מתחברים ל-Formy ובודקים את החשבון',
      text: 'העוזר פותח חלון של Formy בשם [[mcp.consent_title]]. מתחברים, מוודאים שזה החשבון הנכון ולוחצים [[mcp.review_request]].',
    },
    {
      title: 'בוחרים מה העוזר יראה',
      figure: 'aiConsentChoice',
      text: 'משאירים [[mcp.simple.level_structure]] (השאלות והשדות, בלי תשובות) או בוחרים [[mcp.simple.level_responses]]. ב[[mcp.simple.some_forms]] מסמנים את הטפסים שהעוזר יראה, או בוחרים את כל הטפסים בסביבת העבודה. שום טופס לא מסומן מראש.',
    },
    {
      title: 'מאשרים',
      text: 'בודקים את המשפט שמסכם מה העוזר יוכל לקרוא ולוחצים [[mcp.approve_connection]]. Formy מחזירה אתכם לעוזר.',
      note: 'יש 10 דקות להשלים את האישור. אחרי זה מתחילים את החיבור מחדש מתוך העוזר.',
    },
  ],
  check: [
    'בשיחה חדשה מפעילים את Formy: ב-Claude דרך [[ext:+]] ואז [[ext:Connectors]], וב-ChatGPT בהקלדת `@` ובחירה ב-Formy. שאלו "אילו טפסים יש לי ב-Formy?" וודאו שהתשובה כוללת רק את מה שאישרתם.',
    'ב-Formy, בדף [[mcp.connections_title]], מופיע החיבור: מתי אושר, מתי נעשה בו שימוש אחרון ועד מתי הוא בתוקף. [[mcp.view_access]] מראה בדיוק מה הוא רשאי לקרוא.',
  ],
  checkFigures: ['aiConnection'],
  problems: [
    {
      problem: 'ב-ChatGPT אין אפשרות להוסיף שרת MCP',
      fix: 'החשבון כנראה Free או Plus, או שאתם באפליקציה לנייד. צריך ChatGPT בדפדפן, בחשבון Business,‏ Enterprise,‏ Edu או Pro. ב-Business רק מנהלים ובעלים מוסיפים שרתים.',
    },
    {
      problem: 'החלון של Formy אומר שהבקשה פגה',
      fix: 'עברו יותר מ-10 דקות, או שהתחברתם בינתיים לחשבון Formy אחר. התחילו את החיבור מחדש מתוך העוזר.',
    },
    {
      problem: 'העוזר לא רואה תשובות, רק את מבנה הטפסים',
      fix: 'בחרתם [[mcp.simple.level_structure]], או שבהגדרות המתקדמות לא סימנתם [[mcp.grants.submissions_read]] ו[[mcp.grants.data_sensitive_read]] או לא בחרתם את השדה. מנתקים ומחברים מחדש עם [[mcp.simple.level_responses]].',
    },
    {
      problem: 'העוזר אומר שהוא לא יכול ליצור או לערוך טופס',
      fix: 'נכון ל-17 באוקטובר 2026 החיבור הוא לקריאה בלבד. כדי לבנות או לשנות טופס בעזרת AI, משתמשים ב[עוזר ה-AI שבעורך של Formy](/help/ai-assistant-edit-form).',
    },
    {
      problem: 'אחרי כמה שבועות העוזר מבקש להתחבר שוב',
      fix: 'כך זה מתוכנן: אחרי 7 ימים בלי שימוש, ובכל מקרה אחרי 30 יום, צריך להתחבר ל-Formy ולאשר מחדש. ההסכמה עצמה בתוקף 90 יום.',
    },
    {
      problem: 'Gemini,‏ Microsoft Copilot או Perplexity לא מצליחים להתחבר',
      fix: 'Formy מקבלת רק את Claude,‏ ChatGPT,‏ Cursor,‏ VS Code עם GitHub Copilot ו-Claude Code. עוזר אחר נדחה בשלב ההתחברות.',
    },
  ],
  limits: {
    caption: 'חיבור עוזר AI ל-Formy',
    headers: ['מה', 'מגבלה'],
    rows: [
      ['מסלולים ב-Formy', 'כל המסלולים, כולל Free, בלי עלות'],
      ['חיבורים פעילים למשתמש', 'עד 25'],
      ['תגובות בכל בקשה של העוזר', 'עד 50, והוא יכול לבקש את הבאות'],
      ['קצב בקשות', 'עד 120 בדקה למשתמש, ועד 60 בדקה לחיבור'],
      ['תוקף ההסכמה', '90 יום. התחברות מחדש אחרי 7 ימים בלי שימוש, ובכל מקרה אחרי 30 יום'],
    ],
  },
  limitNotes: [
    'השלבים בעוזרים לפי התיעוד של [Anthropic](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) ושל [OpenAI](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt), כפי שנקרא ב-16 באוקטובר 2026. השמות בממשק שלהם עשויים להשתנות.',
  ],
  cannot: [
    'ליצור, לערוך, לפרסם או למחוק טפסים דרך העוזר.',
    'לשלוח טופס לחתימה, תזכורת או הודעה בשמכם.',
    'לפתוח קבצים שהועלו או חתימות, או לקבל כתובות IP.',
    'להתחבר עם אסימון API של Formy. החיבור הוא בהתחברות OAuth מתוך העוזר בלבד.',
  ],
  sections: [
    {
      title: 'איך מגבילים לשדות מסוימים',
      figure: 'aiConsentScope',
      paragraphs: [
        'בחלון האישור לוחצים [[mcp.simple.advanced]]. שם בוחרים כל הרשאה בנפרד, ובכל טופס אפשר לבחור [[mcp.select_fields]] ולסמן רק את השדות שהעוזר צריך, למשל בלי הטלפון והמייל של המשיבים. אחר כך לוחצים [[mcp.review_access]], מסמנים [[mcp.confirm_exact_access]] ולוחצים [[mcp.approve_connection]].',
      ],
    },
    {
      title: 'איך מנתקים או מצמצמים',
      paragraphs: [
        'בדף [[mcp.connections_title]] ב-Formy, ליד כל חיבור: [[mcp.reduce_access]] מסירה הרשאות, ואחריה העוזר צריך לאשר מחדש. [[mcp.disconnect]] עוצר כל עבודה עתידית דרך החיבור, אבל לא מבטל דברים שכבר נעשו.',
        'Cursor,‏ VS Code ו-Claude Code מתחברים באותה כתובת. השלבים שלהם מפורטים [בעמוד על חיבור עוזרי AI](/features/ai-assistants).',
      ],
    },
  ],
  related: [
    { to: '/help/ai-assistant-edit-form', label: 'איך משתמשים בעוזר ה-AI כדי לערוך טופס' },
    { to: '/help/export-responses-to-excel', label: 'איך מייצאים תשובות לאקסל' },
  ],
}
