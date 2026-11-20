/**
 * @fileoverview Capabilities for how a form and its PDF look: the PDF
 * letterhead, the organization brand every form starts on, the page
 * background and the Hebrew fonts. Entry format: `client/data/capabilities.js`.
 */

export const designCapabilities = [
  // LetterheadEditor and buildPdfHtml draw it; FormBrand and PlanPolicy gate it on remove_branding.
  {
    id: 'pdf-letterhead',
    area: 'design',
    summary: {
      en: 'On Lite and above, a form\'s PDFs can print on the organization\'s letterhead. It is either an uploaded A4 artwork (an image or a one-page PDF) or a header and footer built from the logo, the organization name, a contact line and an accent rule.',
      he: 'במסלול Lite ומעלה, קובצי ה-PDF של טופס יכולים לצאת על נייר המכתבים של הארגון: קובץ מוכן של עמוד A4, כתמונה או כ-PDF של עמוד אחד, או כותרת ותחתית מהלוגו, שם הארגון, שורת פרטי קשר וקו מפריד.',
    },
    asks: {
      he: [
        'איך מוסיפים נייר מכתבים ל-PDF',
        'אפשר שה-PDF ייצא על הנייר הרשמי שלנו',
        'איך שמים את הלוגו והכתובת שלנו בראש כל עמוד ב-PDF',
        'יש לנו נייר מכתבים בקובץ PDF, אפשר להשתמש בו',
        'הטופס עולה על הכותרת של נייר המכתבים',
        'איך מוסיפים כותרת ותחתית לקובץ ה-PDF',
        'אפשר שהעותק החתום ייצא על נייר המכתבים של החברה',
      ],
      en: [
        'how do I add our letterhead to the PDF',
        'can the PDF print on our company letterhead',
        'how do I put our logo and address on every PDF page',
        'can I upload our letterhead as a PDF',
        'the form overlaps the letterhead header',
      ],
    },
    keywords: {
      he: ['נייר מכתבים', 'נייר רשמי', 'כותרת', 'תחתית', 'לוגו', 'פרטי קשר', 'PDF ממותג', 'מסמך ממותג', 'רקע ל-PDF', 'סטיישנרי'],
      en: ['letterhead', 'stationery', 'header', 'footer', 'pdf branding', 'company paper', 'branded pdf'],
    },
    knowledge:
      'The letterhead is set for one form in the editor\'s {label:editor.tabs.design} tab, in the {label:brand.letterhead.title} group, or once for every form in {label:dashboard.workspace.settings}, on the {label:brand.workspace.tab} tab. '
      + 'There are two kinds. {label:brand.letterhead.mode_artwork}: the owner clicks {label:brand.letterhead.artwork_upload} and picks a PNG or JPG of a full A4 page or of the header strip alone, or a PDF, whose first page is used. Formy measures where the artwork ends and sets {label:brand.letterhead.margins_title} at the top, the bottom and the sides, so the form stays clear of it; the owner can change them if the content touches the artwork. '
      + '{label:brand.letterhead.mode_composed}: Formy prints the logo, the organization name and an optional accent-colored rule at the top of every page, and the contact line at the bottom, aligned right, center or left. '
      + 'The letterhead repeats on every page of the response PDF, including the signed copy and the signature record page, and the PDF\'s own footer line (form title, document fingerprint, page counter) stays in place. With a letterhead, the logo is not printed a second time on the first page. While editing, a preview drawn by the real PDF renderer shows the first page and a later page. '
      + 'A form built on an uploaded document keeps that document as its page and takes no letterhead. '
      + 'When a form has a letterhead of its own that differs from the organization\'s, a workspace admin can click {label:brand.editor.letterhead_everywhere_cta} to make it the letterhead of every form that has none of its own. '
      + 'The assistant cannot upload or compose a letterhead in the chat: it points the owner to these controls.',
    gates: [
      {
        feature: 'remove_branding',
        closed:
          'The PDF letterhead comes with {label:plan_limits.plan_labels.lite} and above, and the trial includes it. On this workspace the {label:brand.letterhead.title} group shows {label:brand.letterhead.upgrade_title} with an upgrade button instead of its controls. A letterhead saved before a downgrade is kept, shown as {label:brand.letterhead.dormant_title}, and prints again after an upgrade.',
      },
    ],
    location: {
      labelKeys: [
        'editor.tabs.design',
        'brand.letterhead.title',
        'brand.letterhead.mode_artwork',
        'brand.letterhead.mode_composed',
        'brand.letterhead.artwork_upload',
        'brand.letterhead.margins_title',
        'brand.letterhead.upgrade_title',
        'brand.letterhead.dormant_title',
        'brand.editor.letterhead_everywhere_cta',
        'dashboard.workspace.settings',
        'brand.workspace.tab',
        'plan_limits.plan_labels.lite',
      ],
      files: [
        'client/components/open/forms/components/design/LetterheadEditor.vue',
        'client/components/open/forms/components/design/LetterheadPreview.vue',
        'client/components/open/forms/components/form-components/FormCustomization.vue',
        'client/lib/forms/letterhead.js',
        'client/lib/forms/pdf/buildPdfHtml.js',
        'api/app/Service/Forms/FormBrand.php',
      ],
    },
    docs: 'features/brand-and-letterhead',
    see: ['workspace-brand', 'page-background', 'response-pdf'],
  },

  // Brand.vue edits it through WorkspaceController::saveBrandSettings; FormBrand applies it to forms that keep Formy's default.
  {
    id: 'workspace-brand',
    area: 'design',
    summary: {
      en: 'On Lite and above, a workspace admin sets the organization brand once (logo, font, page background, PDF letterhead), and every form in the workspace uses it unless the form sets its own.',
      he: 'במסלול Lite ומעלה, מנהלי סביבת העבודה מגדירים פעם אחת את המיתוג של הארגון, מהלוגו והגופן ועד רקע העמוד ונייר המכתבים, וכל טופס בסביבת העבודה משתמש בו, אלא אם קבעו לו משהו אחר.',
    },
    asks: {
      he: [
        'איך מגדירים את הלוגו פעם אחת לכל הטפסים',
        'אפשר שכל הטפסים של הארגון ייראו אותו דבר',
        'איך קובעים גופן ולוגו אחידים לכל הטפסים',
        'איך מחזירים טופס למיתוג של הארגון',
        'למה הטופס לא מקבל את הלוגו של הארגון',
        'מי יכול לשנות את המיתוג של הארגון',
        'טופס חדש יקבל את העיצוב שלנו',
      ],
      en: [
        'how do I set our brand once for every form',
        'can every form use the same logo and font',
        'how do I make a form follow the workspace brand again',
        'who can edit the workspace brand',
        'do new forms start with our brand',
      ],
    },
    keywords: {
      he: ['מיתוג', 'מיתוג הארגון', 'מיתוג ארגוני', 'המותג שלנו', 'לוגו', 'גופן', 'עיצוב אחיד', 'ברירת מחדל', 'כל הטפסים', 'סביבת עבודה', 'שפה עיצובית'],
      en: ['brand', 'brand kit', 'workspace brand', 'default design', 'logo', 'every form'],
    },
    knowledge:
      'The organization brand is in {label:dashboard.workspace.settings}, on the {label:brand.workspace.tab} tab: {label:brand.workspace.logo}, {label:brand.workspace.color}, {label:brand.workspace.font}, {label:brand.workspace.background} and {label:brand.workspace.letterhead}, beside a live preview of a sample form that switches between {label:brand.workspace.preview_web} and {label:brand.workspace.preview_pdf}, and turns to the PDF while the letterhead is edited. Workspace admins edit it and click {label:brand.workspace.save}; other members can only view it. '
      + 'Each form uses each part of the brand for as long as the form keeps Formy\'s default for that part, so existing forms show the brand as soon as it is saved, and new forms start on it. '
      + 'In the editor\'s {label:editor.tabs.design} tab, a setting that comes from the brand is marked {label:brand.source.workspace}. Changing it overrides it for that form alone, and {label:brand.source.follow} beside an overridden setting returns it to the brand. {label:brand.editor.card_follow_all}, in the brand card at the top of that tab, returns every setting of the form at once, and the message that follows offers {label:brand.editor.followed_all_undo}. '
      + 'The brand applies to the public form, the editor preview and the response PDF.',
    gates: [
      {
        feature: 'remove_branding',
        closed:
          'One brand for every form comes with {label:plan_limits.plan_labels.lite} and above, and the trial includes it. On this workspace the {label:brand.workspace.tab} tab shows {label:brand.workspace.locked_title} with an upgrade button, and each form is designed on its own in the {label:editor.tabs.design} tab. A brand saved before a downgrade is kept, and every form shows it again after an upgrade.',
      },
    ],
    location: {
      labelKeys: [
        'dashboard.workspace.settings',
        'brand.workspace.tab',
        'brand.workspace.logo',
        'brand.workspace.color',
        'brand.workspace.font',
        'brand.workspace.background',
        'brand.workspace.letterhead',
        'brand.workspace.save',
        'brand.workspace.locked_title',
        'brand.source.workspace',
        'brand.source.follow',
        'brand.workspace.preview_web',
        'brand.workspace.preview_pdf',
        'brand.editor.card_follow_all',
        'brand.editor.followed_all_undo',
        'editor.tabs.design',
        'plan_limits.plan_labels.lite',
      ],
      files: [
        'client/components/workspaces/settings/Brand.vue',
        'client/components/open/forms/components/design/BrandSourceLabel.vue',
        'client/lib/forms/workspace-brand.js',
        'client/composables/forms/useWorkspaceBrand.js',
        'api/app/Service/Forms/FormBrand.php',
        'api/app/Http/Controllers/WorkspaceController.php',
      ],
    },
    docs: 'features/brand-and-letterhead',
    see: ['pdf-letterhead', 'page-background', 'form-fonts', 'team-members'],
  },

  // PageBackgroundEditor edits it; FormPageBackground paints it behind OpenCompleteForm.
  {
    id: 'page-background',
    area: 'design',
    summary: {
      en: 'A form\'s page can have a plain, gradient or image background while the questions stay on an opaque surface, and the PDF can take a light matching tint.',
      he: 'לעמוד של הטופס אפשר לתת רקע: גוון אחד, מעבר הדרגתי או תמונה, והשאלות נשארות על משטח אטום. ה-PDF יכול לקבל גוון בהיר תואם.',
    },
    asks: {
      he: [
        'איך משנים את הרקע של הטופס',
        'אפשר לשים תמונה ברקע של הטופס',
        'איך עושים רקע בגוון של הלוגו שלנו',
        'אפשר רקע עם מעבר הדרגתי',
        'למה הרקע לא מופיע בטופס שהטמעתי באתר',
        'איך עושים שגם ה-PDF יהיה בגוון של הרקע',
      ],
      en: [
        'how do I change the form background',
        'can I use an image as the form background',
        'can the background be a gradient',
        'why is the background missing in the embed',
        'can the PDF match the background',
      ],
    },
    keywords: {
      he: ['רקע', 'תמונת רקע', 'מעבר הדרגתי', 'גרדיאנט', 'עיצוב הטופס', 'טפט'],
      en: ['background', 'background image', 'gradient', 'page tint', 'wallpaper'],
    },
    knowledge:
      'The page background is in the editor\'s {label:editor.tabs.design} tab, in the {label:brand.background.title} group, on every plan. The choices are {label:brand.background.type_none}, {label:brand.background.type_color}, {label:brand.background.type_gradient} (ready presets, or two colors and an angle) and {label:brand.background.type_image} (JPG, PNG or WebP; Formy also prepares a lighter copy for phones). For an image, the owner drags {label:brand.background.focal_point} onto what matters so it stays in view on every screen, and can tone a busy photo down with {label:brand.background.brightness} and {label:brand.background.overlay}. '
      + 'The questions always sit on a solid surface. When the background is too close to the form\'s own color, Formy adds a subtle frame, and in dark mode a light background is dimmed automatically. '
      + 'The background shows on the public form and in website embeds. A form set to {label:editor.form_settings.customization.transparent_background} shows no background, so it blends into the host site, and a one-question-at-a-time form with a cover image uses the cover as its background instead. '
      + '{label:brand.background.pdf_paper} prints the PDF pages on a light tint of the background; an image contributes only its tint, and a letterhead takes precedence. The assistant can switch that option on or off. '
      + 'A workspace on {label:plan_limits.plan_labels.lite} and above can set one background for every form in its organization brand.',
    location: {
      labelKeys: [
        'editor.tabs.design',
        'brand.background.title',
        'brand.background.type_none',
        'brand.background.type_color',
        'brand.background.type_gradient',
        'brand.background.type_image',
        'brand.background.focal_point',
        'brand.background.brightness',
        'brand.background.overlay',
        'brand.background.pdf_paper',
        'editor.form_settings.customization.transparent_background',
        'plan_limits.plan_labels.lite',
      ],
      files: [
        'client/components/open/forms/components/design/PageBackgroundEditor.vue',
        'client/components/open/forms/FormPageBackground.vue',
        'client/lib/forms/page-background.js',
      ],
    },
    docs: 'features/brand-and-letterhead',
    see: ['workspace-brand', 'pdf-letterhead', 'form-fonts', 'embed-form'],
  },

  // FORM_FONTS in form-typography.js; the faces are self-hosted in css/fonts.css and reach the PDF.
  {
    id: 'form-fonts',
    area: 'design',
    summary: {
      en: 'Each form can use one of ten Hebrew fonts, sans, serif or rounded, and its PDF uses the same font.',
      he: 'כל טופס יכול להשתמש באחד מעשרה גופנים בעברית, בלי תגים, עם תגים או מעוגל, וה-PDF שלו יוצא באותו גופן.',
    },
    asks: {
      he: [
        'איך משנים את הגופן של הטופס',
        'יש גופן עם סריפים',
        'אפשר גופן כמו דוד',
        'אילו גופנים יש בעברית',
        'הגופן ב-PDF שונה מהגופן בטופס',
        'אפשר להעלות גופן משלנו',
      ],
      en: [
        'how do I change the form font',
        'is there a serif font',
        'which Hebrew fonts are available',
        'does the PDF use the same font',
        'can I upload my own font',
      ],
    },
    keywords: {
      he: ['גופן', 'פונט', 'סריף', 'עם תגים', 'דוד', 'פרנק רוהל', 'כתב', 'טיפוגרפיה'],
      en: ['font', 'typeface', 'serif', 'sans', 'typography', 'hebrew font'],
    },
    knowledge:
      'The font is chosen in the editor\'s {label:editor.tabs.design} tab, under {label:editor.form_settings.customization.font}, on every plan, and the picker shows each font in Hebrew. '
      + 'Sans: Rubik (Formy\'s default), Heebo, Assistant, Noto Sans Hebrew, IBM Plex Sans Hebrew and Miriam Libre. Serif: Frank Ruhl Libre, David Libre and Noto Serif Hebrew. Rounded: Fredoka. '
      + 'The font applies to the public form, the editor preview and the PDF of every response. Uploading a font file of your own is not supported. The assistant can change the font when asked. '
      + 'A workspace on {label:plan_limits.plan_labels.lite} and above can set one font for every form in its organization brand.',
    location: {
      labelKeys: [
        'editor.tabs.design',
        'editor.form_settings.customization.font',
        'plan_limits.plan_labels.lite',
      ],
      files: [
        'client/lib/forms/form-typography.js',
        'client/css/fonts.css',
        'client/components/open/forms/components/form-components/FormCustomization.vue',
      ],
    },
    docs: 'features/brand-and-letterhead',
    see: ['workspace-brand', 'page-background'],
  },
]

export default designCapabilities
