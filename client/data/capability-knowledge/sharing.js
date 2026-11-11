/**
 * @fileoverview Sharing capabilities as the form assistant knows them. Every
 * UI label is a checked token; hard-coded Hebrew comes from the component that
 * renders it.
 */
export const sharingCapabilities = [
  // share.vue renders the whole share card only after a form is no longer a draft; PublicFormController::show 404s drafts.
  {
    id: 'share-link',
    area: 'sharing',
    summary: {
      en: 'A published form has a public share link owners can copy, open, send through their own apps, prefill, or regenerate.',
      he: 'לטופס שפורסם יש קישור ציבורי שאפשר להעתיק, לפתוח, לשתף דרך האפליקציות שלכם, למלא מראש או לחדש.',
    },
    asks: {
      he: [
        'איפה הקישור של הטופס',
        'איך שולחים את הטופס ללקוח',
        'אפשר לפתוח את הטופס ולמלא בעצמי',
        'איך משתפים בוואטסאפ',
        'איך שולחים את הטופס במייל',
        'איך משנים את הקישור של הטופס',
        'אם חידשתי קישור מה קורה לקישור הישן',
        'למה הקישור לא נפתח כשהטופס בטיוטה',
      ],
      en: [
        'where is the public form link',
        'how do I send the form to a client',
        'can I open the form myself',
        'how do I share by WhatsApp',
        'how do I regenerate the form link',
      ],
    },
    keywords: {
      he: ['קישור', 'לינק', 'שיתוף', 'וואטסאפ', 'אימייל', 'מייל', 'פתיחה', 'חידוש קישור', 'כתובת', 'מילוי מראש'],
      en: ['share link', 'public link', 'url', 'whatsapp', 'email', 'mailto', 'regenerate link', 'prefill', 'open form'],
    },
    knowledge:
      'The public link is on the form management page, in the {label:forms.show.nav.share} tab, under {ui:client/pages/forms/[slug]/show/share.vue|שיתוף הטופס}. '
      + 'The tab is reached from the dashboard by opening a form, then choosing {label:forms.show.nav.share}; the form page also has {label:forms.show.open_form} for already published forms. '
      + 'When the form is not a draft, the share card shows the URL and {label:copy_content.copy_link}, a primary {label:forms.share.whatsapp_cta} button, a {label:forms.share.social.tooltip} menu with {label:forms.share.social.whatsapp}, {label:forms.share.social.email}, {label:forms.share.social.linkedin} and {label:forms.share.social.twitter}, {label:forms.qr_code.tooltip}, {label:forms.share.url_prefill.cta}, and {ui:client/components/pages/forms/show/RegenerateFormLink.vue|חידוש הקישור}. '
      + 'WhatsApp and email sharing open the owner\'s own apps with the link filled in; Formy does not send those messages for them. '
      + '{label:forms.share.url_prefill.cta} creates a link with selected answers already in the query string. '
      + '{ui:client/components/pages/forms/show/RegenerateFormLink.vue|חידוש הקישור} changes the form slug to either a human-readable slug or a random id; the old public link stops being the current form address, so update places where it was shared. '
      + 'A draft public link returns the not-found page {ui:client/components/pages/NotFoundForm.vue|מצטערים! הטופס הזה כבר לא כאן}. A closed form can still open, but shows {label:forms.closed_default} and does not accept new responses. '
      + 'For a published and accepting form, owners also see {ui:client/pages/forms/[slug]/show/share.vue|פתיחת הטופס למילוי} to submit a business record themselves.',
    location: {
      labelKeys: [
        'forms.show.nav.share',
        'copy_content.copy_link',
        'forms.share.whatsapp_cta',
        'forms.share.social.tooltip',
        'forms.share.url_prefill.cta',
        'forms.closed_default',
      ],
      files: [
        'client/pages/forms/[slug]/show/share.vue',
        'client/components/pages/forms/show/SocialShareButton.vue',
        'client/components/pages/forms/show/RegenerateFormLink.vue',
        'client/components/pages/forms/show/UrlFormPrefill.vue',
        'client/lib/forms/share-links.js',
        'api/app/Http/Controllers/Forms/PublicFormController.php',
      ],
    },
    docs: 'features/prefill-and-field-ids',
    see: ['qr-code', 'embed-form', 'home-screen-shortcut'],
  },

  // FormQrCode.copyImage writes a ClipboardItem; there is no download path.
  {
    id: 'qr-code',
    area: 'sharing',
    summary: {
      en: 'The share tab can show a QR code for the form link and copy the QR image to the clipboard.',
      he: 'בלשונית השיתוף אפשר להציג קוד QR לקישור הטופס ולהעתיק את תמונת הקוד ללוח.',
    },
    asks: {
      he: [
        'איך יוצרים קוד QR לטופס',
        'איפה ה-QR של הטופס',
        'אפשר להוריד קוד QR',
        'איך מעתיקים תמונת QR',
        'צריך QR לפתיחת הטופס בטלפון',
      ],
      en: [
        'where is the form QR code',
        'how do I create a QR code for the form',
        'can I download the QR image',
        'copy the QR code image',
      ],
    },
    keywords: {
      he: ['קוד QR', 'ברקוד', 'סריקה', 'מצלמה', 'העתקת תמונה', 'טלפון'],
      en: ['qr', 'qr code', 'barcode', 'scan', 'copy image', 'phone camera'],
    },
    knowledge:
      'The QR code is on the form management page in the {label:forms.show.nav.share} tab, inside the {ui:client/pages/forms/[slug]/show/share.vue|שיתוף הטופס} section. '
      + 'Click {label:forms.qr_code.tooltip} to open a popover with {label:forms.qr_code.title}, the QR image for the same share URL currently shown on the page, and {label:forms.qr_code.copy_image}. '
      + 'That button copies the QR image to the clipboard and then shows {label:forms.qr_code.image_copied}; the component does not download a file. '
      + 'The QR follows the advanced share-link options on that page, such as auto-submit, but a link built with {label:forms.share.url_prefill.cta} has no QR of its own: '
      + 'to print a QR for a prefilled or UTM-tagged link, the owner copies that link into any QR generator. '
      + 'The separate {label:forms.share.home_screen.title} section also shows a QR on desktop screens so a phone can scan the form link before saving it to the home screen.',
    location: {
      labelKeys: [
        'forms.show.nav.share',
        'forms.qr_code.tooltip',
        'forms.qr_code.title',
        'forms.qr_code.copy_image',
        'forms.qr_code.image_copied',
        'forms.share.home_screen.title',
      ],
      files: [
        'client/pages/forms/[slug]/show/share.vue',
        'client/components/pages/forms/show/FormQrCode.vue',
        'client/components/pages/forms/show/FormHomeScreenShortcut.vue',
      ],
    },
    see: ['share-link', 'home-screen-shortcut'],
  },

  // EmbedCode always provides an iframe/script snippet for non-draft forms; popup click refuses focused presentation.
  {
    id: 'embed-form',
    area: 'sharing',
    summary: {
      en: 'A published form can be embedded on a website with a copied iframe/script code snippet, or as a popup when the form style supports it.',
      he: 'אפשר להטמיע טופס שפורסם באתר בעזרת קוד iframe/script מועתק, או כפופאפ כשהסגנון של הטופס תומך בזה.',
    },
    asks: {
      he: [
        'איך מטמיעים את הטופס באתר',
        'יש קוד iframe לטופס',
        'אפשר לשים את הטופס כפופאפ באתר',
        'למה הפופאפ לא עובד בטופס שאלה בכל פעם',
        'איך מעתיקים קוד הטמעה',
        'אפשר להשתמש ב-JavaScript SDK לטופס מוטמע',
      ],
      en: [
        'how do I embed the form on my website',
        'where is the iframe code',
        'can I show the form as a popup',
        'does popup embed work for one question at a time forms',
        'how do I use the JavaScript SDK for an embed',
      ],
    },
    keywords: {
      he: ['הטמעה', 'אתר', 'iframe', 'פופאפ', 'קוד HTML', 'ווידג׳ט', 'SDK', 'שאלה בכל פעם'],
      en: ['embed', 'iframe', 'popup', 'html code', 'widget', 'javascript sdk', 'focused form'],
    },
    knowledge:
      'Embedding is on the form management page in the {label:forms.show.nav.share} tab, under {ui:client/pages/forms/[slug]/show/share.vue|הטמעת הטופס}. '
      + 'It appears only after the form is no longer a draft, because draft public links resolve to the not-found page rather than a fillable form. '
      + 'The section shows a code box copied with {label:copy_content.copy_code}; the generated snippet contains an iframe for the form\'s current share URL and a script that resizes the embed. '
      + 'If the installation enables the newer SDK bridge, the copied code includes the SDK script instead of the legacy iframe initializer; public-form SDK behavior is documented under the JavaScript SDK docs. '
      + 'The same section offers {ui:client/components/pages/forms/show/EmbedFormAsPopupModal.vue|הטמעה כ-פופאפ}. It opens a modal with a live demo, a script snippet to paste in the site head, and options for circle background color, emoji, position and max width. '
      + 'Popup embed is refused when the form presentation style is focused / one-question-at-a-time: clicking the popup button shows a warning and does not open the modal. '
      + 'Partner-only editor embedding is separate from public form embedding and is not offered here.',
    location: {
      labelKeys: [
        'forms.show.nav.share',
        'copy_content.copy_code',
      ],
      files: [
        'client/pages/forms/[slug]/show/share.vue',
        'client/components/pages/forms/show/EmbedCode.vue',
        'client/components/pages/forms/show/EmbedFormAsPopupModal.vue',
        'docs/embedding/javascript-sdk.mdx',
        'docs/embedding/editor-embed.mdx',
      ],
    },
    docs: 'embedding/javascript-sdk',
    see: ['share-link'],
  },

  // share.vue renders FormHomeScreenShortcut only when the form is public and not closed.
  {
    id: 'home-screen-shortcut',
    area: 'sharing',
    summary: {
      en: 'A published, accepting form can be saved as a phone home-screen icon that opens the form directly.',
      he: 'טופס שפורסם ומקבל תגובות יכול להישמר כאייקון במסך הבית של הטלפון ולפתוח את הטופס ישירות.',
    },
    asks: {
      he: [
        'איך שומרים את הטופס כאפליקציה בטלפון',
        'אפשר לשים אייקון של הטופס במסך הבית',
        'איך הטכנאים יפתחו את הטופס מהשטח',
        'איפה ההוראות לאייפון ואנדרואיד',
        'למה אני לא רואה גישה מהירה מהטלפון',
        'מה קורה לאייקון אחרי חידוש קישור',
      ],
      en: [
        'save the form as a phone app icon',
        'add the form to the home screen',
        'where are iPhone and Android instructions',
        'why is quick phone access not visible',
        'what happens after regenerating the link',
      ],
    },
    keywords: {
      he: ['מסך הבית', 'אייקון', 'טלפון', 'אייפון', 'אנדרואיד', 'קיצור דרך', 'שטח', 'טכנאים'],
      en: ['home screen', 'app icon', 'phone shortcut', 'iPhone', 'Android', 'field team', 'PWA'],
    },
    knowledge:
      '{label:forms.share.home_screen.title} is on the form management page in the {label:forms.show.nav.share} tab. '
      + 'It appears only when the form is published and accepting responses: not while it is a draft and not while it is closed. '
      + 'The section explains how to save the form link as a phone home-screen icon for the owner or team. It has tabs for {label:forms.share.home_screen.platform_ios} and {label:forms.share.home_screen.platform_android}. '
      + 'On desktop it shows a QR with {label:forms.share.home_screen.qr_caption}; on a phone it shows {label:forms.share.home_screen.open_form}. '
      + 'There is also {label:forms.share.home_screen.whatsapp_cta}, which opens the owner\'s own WhatsApp with the link and the instructions filled in; Formy does not send that message itself. '
      + 'The icon opens the same share URL the page is currently using, including prefill or auto-submit query settings. '
      + '{label:forms.share.home_screen.personal_cta} opens {label:forms.share.url_prefill.cta} so the owner can make a personal prefilled link before saving it as an icon. '
      + 'If the owner later uses {ui:client/components/pages/forms/show/RegenerateFormLink.vue|חידוש הקישור}, previously saved icons stop opening the current form address and must be saved again.',
    location: {
      labelKeys: [
        'forms.share.home_screen.title',
        'forms.share.home_screen.platform_ios',
        'forms.share.home_screen.platform_android',
        'forms.share.home_screen.qr_caption',
        'forms.share.home_screen.open_form',
        'forms.share.home_screen.whatsapp_cta',
        'forms.share.home_screen.personal_cta',
        'forms.share.url_prefill.cta',
      ],
      files: [
        'client/pages/forms/[slug]/show/share.vue',
        'client/components/pages/forms/show/FormHomeScreenShortcut.vue',
        'client/lib/forms/form-manifest.js',
        'docs/features/home-screen-shortcut.mdx',
      ],
    },
    docs: 'features/home-screen-shortcut',
    see: ['share-link', 'qr-code'],
  },

  // Contacts are a true plan feature in every tier and are consumed by the bulk-send recipient picker.
  {
    id: 'contacts',
    area: 'sharing',
    summary: {
      en: 'The address book stores workspace contacts and groups so bulk sends can choose saved people instead of retyping recipients.',
      he: 'פנקס הכתובות שומר אנשי קשר וקבוצות בסביבת העבודה כדי שבשליחה מרוכזת אפשר לבחור אנשים שמורים במקום להקליד מחדש.',
    },
    asks: {
      he: [
        'איפה פנקס הכתובות',
        'איך מוסיפים איש קשר',
        'אפשר לייבא אנשי קשר מקובץ',
        'מה עושים עם קבוצות אנשי קשר',
        'האם שמירת טלפון מפעילה SMS או וואטסאפ',
        'איך בוחרים אנשי קשר בשליחה מרוכזת',
        'אפשר לחפש איש קשר לפי חברה או טלפון',
      ],
      en: [
        'where is the address book',
        'how do I add a contact',
        'can I import contacts',
        'what are contact groups for',
        'does saving a phone number enable SMS or WhatsApp',
      ],
    },
    keywords: {
      he: ['פנקס כתובות', 'אנשי קשר', 'קבוצות', 'ייבוא', 'CSV', 'טלפון', 'נמענים', 'שליחה מרוכזת'],
      en: ['contacts', 'address book', 'groups', 'csv import', 'phone number', 'recipients', 'bulk send'],
    },
    knowledge:
      '{label:contacts.title} is the workspace address book, on every plan. '
      + 'Owners can open it from the app navigation, then use {label:contacts.add}, {label:contacts.import.title}, {label:contacts.groups_modal.title}, {label:contacts.search_placeholder}, group filtering, CSV export, bulk selection, notes and locale. '
      + 'A contact stores {label:contacts.email}, {label:contacts.name}, {label:contacts.phone}, {label:contacts.company}, {label:contacts.groups} and {label:contacts.notes}. '
      + '{label:contacts.phone_help} is literal: saving a phone number does not enable SMS or WhatsApp delivery. Phone-message delivery is a separate gated sending capability, not an address-book side effect. '
      + 'Contacts are used by {label:bulk_send.title}: the recipient step has tabs for {label:bulk_send.step_recipients.tab_groups}, {label:bulk_send.step_recipients.tab_contacts} and pasted/imported recipients. Saved groups and individual contacts can be combined; overlap is resolved on the server so the same person is not intentionally sent the same batch twice.',
    location: {
      labelKeys: [
        'contacts.title',
        'contacts.add',
        'contacts.import.title',
        'contacts.groups_modal.title',
        'contacts.search_placeholder',
        'contacts.phone_help',
        'bulk_send.title',
        'bulk_send.step_recipients.tab_groups',
        'bulk_send.step_recipients.tab_contacts',
      ],
      files: [
        'client/pages/contacts.vue',
        'client/components/contacts/ContactFormModal.vue',
        'client/components/contacts/ContactImportModal.vue',
        'client/components/contacts/ContactGroupsModal.vue',
        'client/components/bulk-send/BulkSendRecipientsStep.vue',
        'api/config/plans.php',
      ],
    },
    see: ['bulk-send'],
  },

  // BulkSendPreflight builds the row check from the same per-document plan sendOne
  // sends (BulkSendDocumentBuilder + SigningFlowService::planRecipients), so what the
  // owner reads before sending is what goes out. One quota unit per document.
  {
    id: 'bulk-send',
    area: 'sharing',
    summary: {
      en: 'Bulk send sends one form to a whole list: a personal link to fill in, or a document to sign for each row or each group of rows, checked row by row before sending.',
      he: 'שליחה מרוכזת שולחת טופס אחד לרשימה שלמה: קישור אישי למילוי, או מסמך לחתימה לכל שורה או לכל קבוצת שורות עם כמה חותמים, אחרי בדיקה של כל השורות לפני השליחה.',
    },
    asks: {
      he: [
        'איך שולחים את אותו מסמך לחתימה להרבה אנשים',
        'אפשר להעלות קובץ CSV ולשלוח לכל אחד מסמך',
        'איך שולחים מסמך אחד לכמה חותמים מתוך רשימה',
        'בכל דירה יש כמה בעלים, איך כולם חותמים על אותו מסמך',
        'שני הורים צריכים לחתום על אותו טופס',
        'מה זה בדיקת שורות',
        'למה חלק מהשורות לא יישלחו',
        'איך מתקנים את השורות שלא נשלחו',
        'כמה מכסה מנצל מסמך עם כמה חותמים בשליחה מרוכזת',
      ],
      en: [
        'how do I send the same document to many people for signature',
        'upload a csv and send everyone a document',
        'several signers per document from one list',
        'group csv rows into one document',
        'why will some rows not be sent',
        'what is the row check',
      ],
    },
    keywords: {
      he: ['שליחה מרוכזת', 'רשימת נמענים', 'CSV', 'קיבוץ שורות', 'כמה חותמים', 'בדיקת שורות', 'שורות לתיקון', 'ועד בית', 'בעלי דירה'],
      en: ['bulk send', 'mass send', 'recipient list', 'csv', 'group rows', 'several signers', 'row check', 'rows to fix'],
    },
    gates: [
      {
        feature: 'bulk_send',
        closed: '{label:bulk_send.title} is not available on this owner\'s plan or trial. It opens on a paid Lite-or-above plan; until then, share the form link, or give the form a signing round so each submitted response goes on to the next signer.',
      },
    ],
    knowledge:
      '{label:bulk_send.title} is in the app navigation. Pick the form, then {label:bulk_send.mode.fill} (each recipient gets a personal link to fill it in) or {label:bulk_send.mode.sign} (each recipient gets a prepared document to sign; the form needs a signing round in which someone is asked to act, and the page offers to add a step where the recipient signs). '
      + 'Recipients come from {label:bulk_send.step_recipients.tab_groups}, {label:bulk_send.step_recipients.tab_contacts} or {label:bulk_send.step_recipients.tab_import} (a pasted list or a CSV file), up to 5,000 per send. A CSV column headed with a field\'s name prefills that field on that recipient\'s own document. Sending can be scheduled. '
      + 'Several signers per document: in a signing send whose list has a header row with an email column, {label:bulk_send.import.grouping.label} chooses a column (an apartment, a case, a class). {label:bulk_send.import.grouping.help} The default is {label:bulk_send.import.grouping.none}. Each signer row fills the next signer step of the round in order, so the round needs one signer step per possible signer: step 1 can be the recipient, and each further signer needs an email question of their own in the form (it may be hidden from respondents) and a step that takes its address from that question, set to {label:editor.signing.optional_step} so a document with fewer signers skips the empty steps. A group with more signers than the round has steps is not sent; adding steps is capped by the plan\'s signing-round size. Each document runs its own round, one signer after another, and all the documents go out together. '
      + 'Before anything is sent, the last step, {label:bulk_send.steps.review}, shows {label:bulk_send.row_check.title}: every document that will be created, its signers in signing order, the optional steps it will skip, and any problem, filtered by {label:bulk_send.row_check.chip.ready}, {label:bulk_send.row_check.chip.warning} and {label:bulk_send.row_check.chip.error}. Documents that will not be sent include rows with an invalid or missing address, an address repeated on two separate rows, a missing grouping value, or more signers than the round takes; notes include a phone number that cannot be used, and several signers of one document sharing one email address (each still gets a personal link and confirms their name before signing). {label:bulk_send.row_check.first_problem} jumps to the first one, and {label:bulk_send.row_check.download} downloads just the rows to fix, with the problem next to each, to correct and upload again. '
      + 'The send button counts the documents that will go out and how many will not. Documents held back are not sent and use no quota; in the batch\'s history they show {label:bulk_send.detail.status.skipped} with the reason. A signing send uses one signed-documents unit per document sent, however many people sign it.',
    location: {
      labelKeys: [
        'bulk_send.title',
        'bulk_send.mode.fill',
        'bulk_send.mode.sign',
        'bulk_send.step_recipients.tab_import',
        'bulk_send.import.grouping.title',
        'bulk_send.import.grouping.label',
        'bulk_send.import.grouping.none',
        'bulk_send.import.grouping.help',
        'bulk_send.steps.review',
        'bulk_send.row_check.title',
        'bulk_send.row_check.chip.error',
        'bulk_send.row_check.download',
        'bulk_send.row_check.first_problem',
        'bulk_send.detail.status.skipped',
      ],
      files: [
        'client/pages/bulk-send.vue',
        'client/components/bulk-send/BulkSendImportPanel.vue',
        'client/components/bulk-send/BulkSendRowCheck.vue',
        'client/lib/bulk-send/recipients.js',
        'api/app/Http/Controllers/BulkSendController.php',
        'api/app/Services/BulkSend/BulkSendService.php',
        'api/app/Services/BulkSend/BulkSendPreflight.php',
        'api/app/Services/BulkSend/BulkSendDocumentBuilder.php',
      ],
    },
    see: ['contacts', 'signing-flow', 'signing-otp', 'signed-documents-meter', 'per-recipient-values'],
  },

  // Domains.vue gates first on the plan limit, then on the custom_domains deployment switch.
  {
    id: 'custom-domain',
    area: 'sharing',
    summary: {
      en: 'A workspace can save custom domains for public forms only when its plan limit and this installation both allow custom domains.',
      he: 'סביבת עבודה יכולה לשמור דומיינים מותאמים לטפסים ציבוריים רק כשהמסלול וההתקנה מאפשרים דומיינים מותאמים.',
    },
    asks: {
      he: [
        'איך מחברים דומיין משלי לטופס',
        'למה אני רואה שצריך לשדרג בשביל דומיין',
        'איזה מסלול כולל דומיין מותאם',
        'אפשר להוסיף כמה דומיינים',
        'האם שמירת דומיין אומרת שה-DNS עובד',
        'למה דומיינים מותאמים לא זמינים בהתקנה הזאת',
      ],
      en: [
        'how do I connect my own domain',
        'which plan includes a custom domain',
        'why do I need to upgrade for custom domains',
        'how many custom domains can I add',
        'does saving the domain verify DNS',
      ],
    },
    keywords: {
      he: ['דומיין', 'דומיין מותאם', 'דומיינים מותאמים', 'כתובת משלי', 'DNS', 'CNAME', 'סביבת עבודה'],
      en: ['custom domain', 'domains', 'own domain', 'DNS', 'CNAME', 'workspace domain'],
    },
    knowledge:
      'Custom domains are managed in the workspace settings, in {label:workspaces.settings.domains.title}. '
      + 'The screen lets an admin type a domain like the placeholder example, use {label:workspaces.settings.domains.add}, and then {label:workspaces.settings.domains.save}. '
      + 'A domain already used by another workspace is refused, as is a number of domains above the plan\'s allowance. '
      + 'Free and Lite include no custom domain, Basic and Pro include one, Enterprise has no limit. '
      + 'Saving a domain only records it on the workspace: the DNS records are set at the owner\'s domain provider, and saving does not prove they point to Formy. '
      + 'On a custom domain only the public forms open; everything else redirects to the main site.',
    gates: [
      {
        limit: 'custom_domains',
        closed:
          'This owner\'s plan does not include a custom domain. Basic and above include one custom domain, and Enterprise has no custom-domain limit; the {label:workspaces.settings.domains.title} screen shows an upgrade notice instead of letting them save one.',
      },
      {
        deployment: 'custom_domains',
        closed:
          'Custom domains are not switched on for this installation/workspace. The {label:workspaces.settings.domains.title} screen says the capability is unavailable; upgrading the plan alone will not make a custom domain work here.',
      },
    ],
    location: {
      labelKeys: [
        'workspaces.settings.domains.title',
        'workspaces.settings.domains.add',
        'workspaces.settings.domains.save',
        'workspaces.settings.domains.empty',
        'pricing.plans.quotas.custom_domains',
        'pricing.plans.quotas.custom_domains_unlimited',
      ],
      files: [
        'client/components/workspaces/settings/Domains.vue',
        'client/middleware/custom-domain.global.js',
        'api/app/Http/Requests/Workspace/CustomDomainRequest.php',
        'api/app/Http/Controllers/WorkspaceController.php',
        'api/app/Service/Plans/PlanPolicy.php',
        'api/config/plans.php',
        'api/config/custom-domains.php',
      ],
    },
    see: ['share-link'],
  },
]

export default sharingCapabilities
