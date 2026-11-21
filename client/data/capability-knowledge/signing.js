/**
 * @fileoverview Signing — the paid core of the product — as the form assistant
 * knows it. See `client/data/capabilities.js` for the entry format; every label
 * here is a token the manifest build resolves against the interface.
 *
 * The legal line every entry here holds: a Formy signature is an ordinary
 * electronic signature with an evidence trail. It is not a qualified,
 * certified or "approved" electronic signature, and nothing here may say or
 * imply otherwise (`scripts/check-commercial-claims.sh` pins the wording).
 */
export const signingCapabilities = [
  {
    id: 'signing-flow',
    area: 'signing',
    summary: {
      en: 'A signing round sends each submitted response on to more people, one after another: someone to sign, to approve, to confirm they read it, or only to receive a copy. By default, when it completes, every party gets the signed PDF by email.',
      he: 'סבב חתימות מעביר כל תגובה שנשלחה לאנשים נוספים, אחד אחרי השני: מי שצריך לחתום, לאשר, לאשר שקרא או רק לקבל עותק. כברירת מחדל, בסיום הסבב כל הצדדים מקבלים במייל את ה-PDF החתום.',
    },
    asks: {
      he: [
        'אחרי שהלקוח חותם אני רוצה לחתום גם',
        'איך מוסיפים חותם נוסף לטופס',
        'איך שולחים את הטופס לאישור של המנהל אחרי שהעובד ממלא',
        'איך מגדירים סבב חתימות',
        'שישלח עותק למשרד אחרי החתימה',
        'אפשר שכמה אנשים יחתמו על אותו מסמך',
        'כמה חותמים אפשר להוסיף',
        'איך משנים את סדר החותמים',
        'החותם השני לא תמיד קיים, איך מדלגים עליו',
        'מה קורה אם לא מילאו את המייל של אחד החותמים',
        'כל החותמים יקבלו את המסמך החתום במייל?',
        'הלקוח שמילא את הטופס יקבל עותק חתום?',
        'איך מפסיקים לשלוח את ה-PDF החתום לכולם',
        'לאיזה מייל נשלח העותק החתום ללקוח',
      ],
      en: [
        'after the client signs I want to sign too',
        'how do I add another signer',
        'route the form to a manager for approval',
        'how do I set up a signing round',
        'send a copy to the office after signing',
        'how many signers can a document have',
        'skip a signer when their email is empty',
        'does everyone get the signed PDF',
        'email the signed document to the respondent',
      ],
    },
    keywords: {
      he: ['סבב', 'חותם', 'חותמים', 'מאשר', 'אישור', 'עותק', 'שלב', 'שלבים', 'חתימה כפולה', 'חתימה נגדית', 'מנהל', 'שלב רשות', 'דילוג', 'PDF חתום', 'עותק חתום', 'בסיום הסבב'],
      en: ['signing round', 'signer', 'approver', 'approval', 'countersign', 'cc', 'copy', 'routing', 'workflow', 'optional step', 'skip signer', 'signed copy', 'signed pdf', 'outcome email'],
    },
    knowledge:
      'A signing round ({label:editor.signing.title}) sends every submitted response on to further people after the respondent has filled it in, one step after another in the order listed. '
      + 'It is set up on a form that has been saved: {label:editor.settings_button} in the editor, the {label:editor.settings_modal.submission} tab, the {label:editor.signing.title} section, switch on {label:editor.signing.enable}, then {label:editor.signing.add_step} once per person. '
      + 'Each step has {label:editor.signing.step_action} — {label:editor.signing.action_sign}, {label:editor.signing.action_approve}, {label:editor.signing.action_acknowledge} or {label:editor.signing.action_cc} — and {label:editor.signing.recipient_source}: {label:editor.signing.mode_fixed}, an email address the owner types, or {label:editor.signing.mode_from_field}, an email question in the form. '
      + 'Steps run in the order shown under {label:editor.signing.chain_preview} and are reordered with {label:editor.signing.move_up} and {label:editor.signing.move_down}; the editor runs them one at a time, never two at once. '
      + 'A step whose address comes from {label:editor.signing.mode_from_field} can be switched to {label:editor.signing.optional_step}: when that email question is left empty in a response, the step is skipped and the round goes on to the next step. The response\'s timeline shows {label:signing.timeline.detail.skipped}, and the completion certificate lists it under {label:editor.preview.pdf.certificate.chain.skipped_title}. Only steps that take the address from the form can be optional; if the chosen email question is required, the editor says {label:editor.signing.optional_step_required_field}. A step that is not optional and has no usable address stops the whole round from starting, and nobody is sent anything. '
      + 'Two or more steps may go to the same email address. Each of those people still gets a personal link and acts separately, in order, and the editor notes {label:editor.signing.shared_fixed_email_note} (how they confirm who is signing is under the one-time code capability). '
      + 'The round has its own save button, {label:editor.signing.save}: saving the form does not save the round. '
      + 'A round holds up to 3 steps on Free, 5 on Lite and 10 on Basic, with no step cap on Pro and above; whatever the plan, one round is saved with at most 20 participants. '
      + 'Only a step that asks someone to sign makes the response a signed document, which counts once against the plan\'s signed documents however many people sign it; approval, read confirmation and copy steps count nothing. '
      + '{label:editor.signing.start_conditions} sends only the responses that meet conditions on to the round, and {label:editor.signing.notify_respondent} tells the respondent the form continues to approval. '
      + 'When the round ends, its outcome is emailed to everyone the round invited (signers, approvers, read confirmations and copy recipients), to the form owner and to the respondent. This works on every plan and is set in the round\'s {label:editor.signing.round_end_title} card, saved with {label:editor.signing.save}; both of its switches are on by default. '
      + '{label:editor.signing.respondent_outcome_email} includes the respondent, and only while {label:editor.signing.notify_respondent} is on. Their address is, in this order: the address the response was sent to for signing (bulk send or a signing request from another system), the email question chosen in {label:editor.signing.respondent_email_field}, the address they confirmed with a one-time code when signing, and, only while that choice is left on {label:editor.signing.respondent_email_field_auto}, the first answered email question. With no address the respondent gets no email. '
      + 'Each address gets one email, even when it belongs to several parties. A declined round emails everyone at once without a PDF, and someone who is only the respondent is not shown the reason.',
    extras: [
      {
        deployment: 'pdf',
        open: '{label:editor.signing.send_signed_copy}: when everyone has signed or approved, the outcome email carries the signed PDF itself, with the answers, every signature and, when the form adds it, the signature record page. A PDF over 7 MiB arrives as a download link that works for 7 days, and if the PDF still cannot be produced after retries, the email carries a link that builds it when opened. Whenever a PDF is sent, the owner gets it too. The respondent gets the email without the PDF when the PDF prints hidden fields and one of them was answered, and on a form with {label:editor.form_settings.privacy.preset_protected_title} nobody gets the PDF by email. When the switch is off, or the answers were changed after they were signed, the email instead tells each party that the sender of the form keeps the signed copy, and tells the owner it is on the form\'s responses page.',
        closed: 'This installation does not produce PDFs, so the outcome email never carries the signed PDF, whatever {label:editor.signing.send_signed_copy} says: it tells each party that the sender of the form keeps the signed copy, and tells the owner it is on the form\'s responses page.',
      },
    ],
    location: {
      labelKeys: [
        'editor.signing.title',
        'editor.signing.enable',
        'editor.signing.add_step',
        'editor.signing.step_action',
        'editor.signing.action_sign',
        'editor.signing.action_approve',
        'editor.signing.action_acknowledge',
        'editor.signing.action_cc',
        'editor.signing.save',
        'editor.signing.optional_step',
        'editor.signing.optional_step_help',
        'signing.timeline.detail.skipped',
        'editor.signing.round_end_title',
        'editor.signing.send_signed_copy',
        'editor.signing.send_signed_copy_help',
        'editor.signing.respondent_outcome_email',
        'editor.signing.respondent_email_field',
      ],
      files: [
        'client/components/signing/SigningFlowBuilder.vue',
        'client/components/signing/SigningFlowStepRow.vue',
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php',
        'api/app/Services/Signing/SigningFlowService.php',
        'api/app/Services/Signing/OutcomeRecipients.php',
        'api/app/Jobs/Signing/DeliverSignedCopiesJob.php',
        'api/app/Mail/Forms/SigningOutcomeMail.php',
      ],
    },
    docs: 'features/document-signing',
    see: ['signing-otp', 'bulk-send'],
  },
  // UpdateSigningStepsRequest enforces 1-8760 hours; ParticipantSigningController stops a declined round and returns change requests to the owner.
  // Reminders follow config/signing.php (`reminders`: after 72 hours, at most 3), run hourly by
  // `formy:process-signing-reminders`; that job does not read a step's `reminder_after_hours`, so
  // nothing here may promise a per-step reminder time (SEO plan item #1's truth audit, 2026-10-16).
  // The manual reminder's 15-minute cooldown is `signing.abuse.remind_cooldown_minutes`; a link's
  // lifetime is the step's `expires_after_hours`, else `signing.participant_token_ttl_seconds`
  // (14 days), minted afresh with every invitation and reminder (SigningFlowService::issueTokenFor).
  {
    id: 'signing-reminders-and-returns',
    area: 'signing',
    summary: {
      en: 'A signing-round participant who has not acted is reminded automatically every 72 hours, up to three times, and the owner can also send a reminder by hand. Each step can expire after a set number of hours, and participants can approve, decline, or send the document back when allowed.',
      he: 'נמען בסבב חתימות שעוד לא פעל מקבל תזכורת אוטומטית כל 72 שעות, עד שלוש פעמים, ואפשר גם לשלוח לו תזכורת ידנית. לכל שלב אפשר לקבוע פקיעה אחרי מספר שעות, והנמען יכול לאשר, לדחות או להחזיר לתיקון כשזה מותר.',
    },
    asks: {
      he: [
        'אפשר לשלוח תזכורת אוטומטית לחותם',
        'איך מגבילים תוקף של קישור חתימה',
        'החותם יכול להחזיר לי חוזה לתיקונים',
        'מה קורה אם חותם דוחה את המסמך',
        'איפה רואים אם המסמך הוחזר לתיקון',
        'אפשר שהמנהל יאשר או ידחה',
        'איך מגדירים מתי קישור חתימה פג',
      ],
      en: [
        'can I send automatic reminders to a signer',
        'how do I expire a signing link',
        'can a participant send the document back for changes',
        'what happens when a signer declines',
        'where do I see the signing round status',
      ],
    },
    keywords: {
      he: ['תזכורת', 'תזכורות', 'פקיעה', 'תוקף', 'החזרה לתיקון', 'דחייה', 'סטטוס חתימה', 'סבב נתקע'],
      en: ['reminder', 'expiry', 'expiration', 'send back', 'changes requested', 'decline', 'round status'],
    },
    knowledge:
      'Per participant, open the saved form editor, {label:editor.settings_button}, the {label:editor.settings_modal.submission} tab, {label:editor.signing.title}, then a step\'s {label:editor.signing.advanced}. '
      + 'Reminders are automatic and the same for every step: whoever the round is waiting on gets one 72 hours after the invitation and again every 72 hours, at most three. The step\'s {label:editor.signing.reminder_hours} field does not change that schedule, so never promise a custom reminder time. The owner can also press {label:signing.timeline.remind} in the response\'s {label:signing.timeline.title}, at most once every 15 minutes. '
      + '{label:editor.signing.expiry_hours} accepts whole hours from 1 to 8760: each invitation or reminder link to that step then works for that long, and left empty it works for 14 days. A participant whose link runs out is marked {label:signing.status.expired}. '
      + '{label:editor.signing.can_request_changes} controls whether that participant may use {label:signing.cta_changes} on the signing page. If they use it, the round moves to {label:signing.status.changes_requested} and the owner has to revise or resume it; it does not advance to the next participant. '
      + '{label:signing.cta_approve} completes that participant\'s action and advances the round when everyone at that order is done. {label:signing.cta_decline} is stronger: it changes the round to {label:signing.status.declined} and stops the round for everyone. '
      + 'The owner sees the per-response state in the response detail panel under {label:signing.timeline.title}, with {label:signing.status.in_progress}, {label:signing.status.completed}, {label:signing.status.declined}, {label:signing.status.changes_requested}, {label:signing.status.cancelled} and {label:signing.status.expired}.',
    location: {
      labelKeys: [
        'editor.signing.advanced',
        'editor.signing.reminder_hours',
        'editor.signing.expiry_hours',
        'editor.signing.can_request_changes',
        'signing.cta_approve',
        'signing.cta_decline',
        'signing.cta_changes',
        'signing.timeline.title',
        'signing.timeline.remind',
        'signing.status.changes_requested',
      ],
      files: [
        'client/components/signing/SigningFlowStepRow.vue',
        'client/components/signing/SigningTimeline.vue',
        'client/components/signing/SigningStatusBadge.vue',
        'api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php',
        'api/app/Http/Controllers/Forms/ParticipantSigningController.php',
        'api/app/Console/Commands/ProcessSigningReminders.php',
      ],
    },
    see: ['signing-flow'],
  },
  // FormSubmissionSettings renders the public-form switch; SigningFlowStepRow renders the participant switch. Both default false in signingDefaults/model defaults.
  {
    id: 'signing-otp',
    area: 'signing',
    summary: {
      en: 'Formy can require a one-time code before a signature; it checks access to the signer address or delivery channel, not legal identity.',
      he: 'אפשר לדרוש קוד חד־פעמי לפני חתימה; הקוד בודק גישה לכתובת או לערוץ השליחה, לא זהות משפטית.',
    },
    asks: {
      he: [
        'אפשר לחייב קוד אימות לפני חתימה',
        'איך מפעילים OTP לחתימה',
        'האם הקוד מוכיח מי חתם',
        'איפה מכבים אימות אימייל לחותם',
        'אפשר שכל חותם יקבל קוד חד פעמי',
        'קוד חתימה נשלח ב-SMS',
        'שני חותמים משתמשים באותו מייל',
        'בני זוג עם תיבת מייל משותפת צריכים לחתום',
        'למה החותם צריך להקליד את השם שלו',
      ],
      en: [
        'can I require an OTP before signing',
        'where do I enable signer email verification',
        'does the one-time code prove identity',
        'can each signing step require a code',
        'two signers share one email address',
      ],
    },
    keywords: {
      he: ['OTP', 'קוד חד פעמי', 'אימות אימייל', 'אימות זהות', 'קוד חתימה', 'מייל חותם', 'מייל משותף', 'תיבה משותפת', 'אישור שם'],
      en: ['otp', 'one-time code', 'email verification', 'signer identity', 'mailbox access', 'shared email', 'shared mailbox', 'name statement'],
    },
    knowledge:
      'There are two separate switches, both off by default. For a signature collected on the public form itself, use {label:editor.settings_button}, the {label:editor.settings_modal.submission} tab, and {label:editor.form_settings.submission.require_signer_identity} in the submission settings. '
      + 'For a later participant in {label:editor.signing.title}, open that step and turn on {label:editor.signing.require_otp}. The participant then sees {label:signing.verify.heading} on the signing page and must request and confirm {label:signing.verify.code_label} before approving or signing. '
      + 'This is evidence of access to the email address, or to the configured delivery channel when a routed participant has a phone channel that is actually available; otherwise it falls back to email. It is not proof of civil identity, signing authority, or legal validity. '
      + 'Codes, resend waits and wrong-attempt counts belong to each participant, never to a mailbox, so two signers who share an email address never share a code. '
      + 'When several participants of one document share one email address (spouses, co-owners, a family mailbox), the timeline marks them {label:signing.timeline.shared_email}, and before deciding each must complete {label:signing.statement.heading} on the signing page: type {label:signing.statement.name_label} and tick {label:signing.statement.declare}. A copy-only step is not asked. The typed name is recorded on the timeline and the certificate as the signer\'s own statement, and a name that differs from the one set on the step is recorded as different, not refused; it is a statement, not proof of who signed. '
      + 'If such a step asks for a code and Formy holds that signer\'s own mobile number (from the step, or in a bulk send from that signer\'s row), the code is texted to that number, using messaging credits ({label:editor.signing.otp_shared_email_sms_note}); when there is no such number or the text cannot be sent, the code goes to the shared mailbox and the page says {label:signing.verify.shared_mailbox_note} A code read from a shared mailbox shows only that someone with access to it took part, not which of them signed. '
      + 'Unsigned responses are not forced through a code just because the form-level signer verification switch is on.',
    location: {
      labelKeys: [
        'editor.form_settings.submission.require_signer_identity',
        'editor.form_settings.submission.require_signer_identity_help',
        'editor.form_settings.submission.require_signer_identity_note_title',
        'editor.signing.require_otp',
        'editor.signing.require_otp_help',
        'signing.verify.heading',
        'signing.verify.code_label',
        'signing.statement.heading',
        'signing.statement.declare',
        'signing.verify.shared_mailbox_note',
        'signing.timeline.shared_email',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'client/components/signing/SigningFlowStepRow.vue',
        'client/pages/signing/[token].vue',
        'api/app/Services/Signature/SignerIdentityVerifier.php',
        'api/app/Http/Controllers/Forms/ParticipantSigningController.php',
        'api/app/Services/Signing/SignerNameMatcher.php',
      ],
    },
    docs: 'features/signature-verification',
    see: ['signing-flow', 'signing-delivery-channels'],
  },
  // SubmissionPdfRenderer includes the certificate only when the PDF setting is enabled; SigningChainEvidence stores the hash-linked evidence independently.
  {
    id: 'signing-certificate-and-evidence',
    area: 'signing',
    summary: {
      en: 'The response PDF can include a completion certificate that summarizes the signing evidence, while the evidence trail also exists on the signed response record.',
      he: 'אפשר לצרף ל-PDF של התגובה תעודת השלמה שמסכמת את ראיות החתימה, והראיות נשמרות גם ברשומת התגובה החתומה.',
    },
    asks: {
      he: [
        'מה יש בתעודת השלמת חתימה',
        'איך מוסיפים אישור חתימה ל-PDF',
        'האם התעודה מוכיחה זהות משפטית',
        'איפה רואים IP ושעת חתימה',
        'יש שרשרת ראיות לחתימה',
        'אפשר לכבות את תעודת ההשלמה ב-PDF',
      ],
      en: [
        'what is in the signing completion certificate',
        'how do I include signing evidence in the PDF',
        'does the certificate prove legal identity',
        'can I turn off the certificate pages',
      ],
    },
    keywords: {
      he: ['תעודת השלמה', 'אישור השלמה', 'ראיות חתימה', 'IP', 'טביעת אצבע', 'יומן ביקורת', 'שרשרת חתימות'],
      en: ['completion certificate', 'evidence trail', 'audit log', 'fingerprint', 'ip address', 'signed data hash'],
    },
    knowledge:
      'The PDF option lives in the editor under {label:editor.settings_button}, the {label:editor.settings_modal.submission} tab, the {label:editor.form_settings.pdf.title} section, as {label:editor.form_settings.pdf.include_signature_certificate}. '
      + 'When included in a generated response PDF, the certificate is headed {label:editor.preview.pdf.certificate.title} and can show the document, reference, signing or received time, IP address, browser/device, signer-verification state, consent, a fingerprint of the signed response data, a hash-linked audit log and the signing round chain. '
      + 'For each participant in the chain it records how a one-time code was delivered (for example {label:editor.preview.pdf.certificate.chain.code_sms}), and, where several signers shared one email address, {label:editor.preview.pdf.certificate.chain.shared_email} together with the name each one typed, {label:editor.preview.pdf.certificate.chain.statement}, and {label:editor.preview.pdf.certificate.chain.statement_note} A code that went to that shared mailbox is recorded as {label:editor.preview.pdf.certificate.chain.code_shared_mailbox} Optional steps that were skipped are listed under {label:editor.preview.pdf.certificate.chain.skipped_title}. '
      + 'The same evidence trail is stored on the signed response record even when the owner opts the PDF certificate pages out. The certificate summarizes Formy records; it is not a certified electronic signature, does not by itself prove a person\'s legal identity or authority, and does not guarantee legal validity.',
    extras: [
      {
        deployment: 'pdf',
        closed: 'This workspace is not producing server-side PDFs, so the PDF-specific certificate pages are not available here. The signing evidence stored on the response record can still exist for signed responses.',
      },
    ],
    location: {
      labelKeys: [
        'editor.form_settings.pdf.include_signature_certificate',
        'editor.form_settings.pdf.include_signature_certificate_help',
        'editor.preview.pdf.certificate.title',
        'editor.preview.pdf.certificate.label_signed_at',
        'editor.preview.pdf.certificate.label_ip',
        'editor.preview.pdf.certificate.label_device',
        'editor.preview.pdf.certificate.label_consent',
        'editor.preview.pdf.certificate.label_hash',
        'editor.preview.pdf.certificate.label_audit',
        'editor.preview.pdf.certificate.legal_note',
        'editor.preview.pdf.certificate.chain.shared_email',
        'editor.preview.pdf.certificate.chain.statement_note',
        'editor.preview.pdf.certificate.chain.skipped_title',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'client/lib/forms/pdf/PdfDocumentModel.js',
        'api/app/Services/Pdf/SubmissionPdfRenderer.php',
        'api/app/Services/Signing/SigningChainEvidence.php',
      ],
    },
    docs: 'features/signature-verification',
    see: ['signature-verification', 'signing-otp'],
  },
  // ViewSubmissionModal links signed responses to /verify; the public verifier recomputes stored hashes and optional archived-PDF equality.
  // The stamp is the owner's `signature_stamp` field setting (FieldOptions.vue)
  // or a sign step's `stamp` (SigningFlowStepRow.vue), gated on `file_upload`
  // by PlanPolicy and FormCleaner. SignatureStamps.php stores the stamp, the
  // signature and the composite as separate files and records the stamp in the
  // signature evidence; the owner has no path that applies one for a signer.
  {
    id: 'signature-stamp',
    area: 'signing',
    // Every word here is matched against the owner's messages, and a word no
    // other entry uses selects this one by itself, so the phrasings keep to
    // the stamp: "החברה", "העסק" or "the second signer" would pull it into
    // questions that have nothing to do with stamps.
    summary: {
      en: 'A signature question can also ask for a stamp, which the signer places and signs over; the PDF prints the stamp and the signature in one box.',
      he: 'לחתימה אפשר להוסיף גם חותמת: החותם מניח את החותמת וחותם עליה, וב-PDF החתימה מודפסת מעל החותמת.',
    },
    asks: {
      he: [
        'איך מוסיפים חותמת לטופס',
        'צריך חתימה וחותמת',
        'החתימה מעל החותמת',
        'להעלות תמונה של חותמת',
        'צילום של חותמת על דף',
        'ליצור חותמת בטופס',
        'חותמת לכל אחד מהחותמים',
      ],
      en: [
        'how do I add a stamp to a form',
        'signature and stamp in one field',
        'sign on top of a stamp',
        'upload a picture of a stamp',
      ],
    },
    keywords: {
      he: ['חותמת', 'חותמות', 'החותמת', 'חתימה וחותמת', 'חותמת גומי'],
      en: ['stamp', 'stamps', 'rubber stamp', 'signature and stamp'],
    },
    knowledge:
      'A signature question can ask the signer to place their company stamp in the same field and sign over it, the way a stamped paper form is signed. '
      + 'In the editor, add {ui:client/data/blocks_types.json|חתימה וחותמת} from the list of fields, which is a signature with the stamp required, or open an existing signature question and under {label:editor.field_options.signature_stamp.title} choose {label:editor.field_options.signature_stamp.off}, {label:editor.field_options.signature_stamp.optional} or {label:editor.field_options.signature_stamp.required}. '
      + 'The signer presses {label:forms.signatureStamp.controls.addStamp} and picks one of three ways: {label:forms.signatureStamp.picker.photo.title}, where a photo or scan of a stamp on light paper is cleaned automatically on their own device so only the ink remains, with the original one tap away; {label:forms.signatureStamp.picker.maker.title}, from the company name, its registration number, an optional address line, a shape and an ink colour; or a stamp they chose to keep with {label:forms.signatureStamp.picker.remember}, which they can forget at any time. '
      + 'They drag, resize and turn the stamp, then sign over it, on the phone in a full-screen signing sheet. When the stamp is required the form cannot be sent without both, and the field says {label:forms.signatureStamp.errors.missingStamp}. '
      + 'The response keeps the stamp and the signature as separate images besides the combined one. The PDF prints them together in one larger box captioned {label:editor.preview.pdf.stamp_caption}, and the completion certificate lists each stamp with its SHA-256 fingerprint and that the signer applied it, and its audit trail records when the signer added it. The owner cannot add a stamp for a signer. '
      + 'In a signing round each sign step has its own {label:editor.signing.stamp} setting, so a later signer can sign over their own stamp too. '
      + 'A stamp image is part of an ordinary electronic signature: it does not verify who signed or their authority to sign for the company.',
    gates: [
      {
        feature: 'file_upload',
        closed: 'Signing over a company stamp comes with {label:plan_limits.plan_labels.lite} and above, the same plans that let a signer upload a picture of their signature. On this workspace the stamp setting shows the upgrade badge, and a form whose owner moved to a lower plan keeps working as a plain signature.',
      },
    ],
    location: {
      labelKeys: [
        'editor.field_options.signature_stamp.title',
        'editor.field_options.signature_stamp.label',
        'editor.signing.stamp',
        'forms.signatureStamp.controls.addStamp',
        'forms.signatureStamp.picker.photo.title',
        'forms.signatureStamp.picker.maker.title',
        'forms.signatureStamp.picker.remember',
        'editor.preview.pdf.stamp_caption',
      ],
      files: [
        'client/components/forms/heavy/signature-stamp/SignatureStampComposer.vue',
        'client/components/open/forms/fields/components/FieldOptions.vue',
        'client/components/signing/SigningFlowStepRow.vue',
        'api/app/Services/Signature/SignatureStamps.php',
      ],
    },
    docs: 'features/signature-stamp',
    see: ['signing-certificate-and-evidence', 'signing-flow'],
  },
  {
    id: 'signature-verification',
    area: 'signing',
    summary: {
      en: 'A signed response can be checked later from the response panel, from the certificate’s verification page, or with the free local file inspector.',
      he: 'אפשר לבדוק תגובה חתומה מאוחר יותר מחלון התגובה, מעמוד האימות שמקושר מהתעודה, או בכלי החינמי לבדיקת קבצים.',
    },
    asks: {
      he: [
        'איך בודקים שחתימה עדיין תקינה',
        'איפה לוחצים בדיקת חתימה',
        'קיבלתי PDF חתום איך מאמתים אותו',
        'יש כלי חינמי לבדיקת חתימה',
        'מה מוכיחה בדיקת הרשומה של Formy',
        'אפשר לבדוק חתימה מתוך טבלת התגובות',
      ],
      en: [
        'how do I verify a signed response later',
        'where is check signature',
        'can I inspect a signed PDF file',
        'what does the Formy record check prove',
      ],
    },
    keywords: {
      he: ['אימות חתימה', 'בדיקת חתימה', 'בדיקת רשומה', 'מזהה תעודה', 'PDF חתום', 'כלי חינמי'],
      en: ['verify signature', 'signature verification', 'record check', 'file inspector', 'certificate reference'],
    },
    knowledge:
      'For a signed response, the owner can open the response detail panel from the responses screen and use {label:forms.submissions.actions.verify_signature}; it opens the Formy record-check page with that response reference filled in. '
      + 'The completion certificate also points to the verification page linked from the certificate; do not invent or quote an address. That page checks the stored submission record by reference and can optionally compare a selected PDF up to 50 MiB by sending only its SHA-256 checksum for comparison with the archived rendition. '
      + 'There is also a free file inspector, shown as {ui:client/pages/tools/signature-verification.vue|בדיקת קובץ עכשיו}, for received files; it reads the file in the browser and looks for file-format markers to guide the next check. '
      + 'Be strict: local file inspection does not perform cryptographic signature verification, and the Formy record check does not independently prove legal identity, certificate trust, revocation, trusted signing time, or legal validity.',
    location: {
      labelKeys: [
        'forms.submissions.actions.verify_signature',
        'verify.title',
        'verify.verifyButton',
        'verify.pdfFileLabel',
        'verify.legalNote',
      ],
      files: [
        'client/components/open/components/ViewSubmissionModal.vue',
        'client/pages/verify.vue',
        'client/pages/tools/signature-verification.vue',
        'api/app/Http/Controllers/Forms/SignatureEvidenceVerificationController.php',
      ],
    },
    docs: 'features/signature-verification',
    see: ['signing-certificate-and-evidence'],
  },
  // FormDocumentTemplate::available requires the PDF pipeline; the controller and gateway enforce 10 MiB, 30 pages, page-size validation and 200 placements.
  {
    id: 'document-signing-pdf',
    area: 'signing',
    summary: {
      en: 'Original-PDF mode lets an owner upload an unsigned PDF, place existing form fields on its pages, and collect ordinary electronic signatures on that document.',
      he: 'מצב PDF מקורי מאפשר להעלות PDF לא חתום, למקם עליו שדות קיימים בטופס, ולאסוף עליו חתימות אלקטרוניות רגילות.',
    },
    asks: {
      he: [
        'אפשר להחתים על PDF שכבר יש לי',
        'איך מעלים חוזה PDF ושמים עליו שדות',
        'מה המגבלות של PDF מקורי',
        'למה PDF חתום דיגיטלית לא מתקבל',
        'כמה עמודים אפשר להעלות למסמך לחתימה',
        'איפה ממקמים חתימות על PDF',
      ],
      en: [
        'can I sign an uploaded PDF',
        'how do I place fields on an original PDF',
        'what are the limits for original PDF signing',
        'are encrypted PDFs supported',
      ],
    },
    keywords: {
      he: ['PDF מקורי', 'חוזה PDF', 'מיקומי שדות', 'צירוף PDF', 'מסמך סרוק', 'חתימה על PDF'],
      en: ['original pdf', 'uploaded pdf', 'pdf signing', 'field placements', 'document template'],
    },
    gates: [
      {
        deployment: 'pdf',
        closed: 'Original-PDF signing needs the PDF pipeline. On this workspace {label:document_template.unavailable} is shown instead, so owners cannot upload and place fields on an original PDF here.',
      },
    ],
    knowledge:
      'Original-PDF mode is in the editor under {label:editor.settings_button}, the {label:editor.settings_modal.submission} tab, {label:document_template.settings_title}. Save the form first, then use {label:document_template.add_document} or {label:document_template.edit_document}; in the editor modal the owner accepts {label:document_template.visibility_consent}, uses {label:document_template.choose_source}, selects an existing field with {label:document_template.choose_field}, adds {label:document_template.add_placement}, and saves with {label:document_template.save_placements}. '
      + 'Supported placed fields are text, email, phone number, number, date, URL, select, multi-select, checkbox and signature. The source PDF limit is 10 MiB and 30 pages; the document can have up to 200 placements, page dimensions must be 72-2000 PDF points, and font size is 6-36 points. '
      + 'Encrypted PDFs, PDFs that already contain digital signatures, and unsupported interactive PDFs are refused. This is ordinary electronic signing on top of preserved original pages, not a certified electronic signature.',
    location: {
      labelKeys: [
        'document_template.settings_title',
        'document_template.add_document',
        'document_template.edit_document',
        'document_template.visibility_consent',
        'document_template.choose_source',
        'document_template.source_help',
        'document_template.choose_field',
        'document_template.add_placement',
        'document_template.save_placements',
      ],
      files: [
        'client/components/open/forms/document/FormDocumentSettings.vue',
        'client/components/open/forms/document/FormDocumentEditor.vue',
        'client/lib/forms/document-template.js',
        'api/app/Http/Controllers/Forms/FormDocumentTemplateController.php',
        'api/app/Services/Pdf/DocumentPdfGateway.php',
        'api/app/Services/Pdf/FormDocumentTemplate.php',
      ],
    },
    docs: 'features/document-signing',
    see: ['signing-flow', 'signing-certificate-and-evidence'],
  },
  // quote-acceptance.mdx is the procedure; /features/quote-acceptance (SEO plan item #15) states the same facts for buyers. The price-quote
  // template computes VAT and the total and carries no signature (price-quote-form-template.test.ts); a saved quote, a PDF or a payment is not customer acceptance.
  {
    id: 'quote-acceptance',
    area: 'signing',
    summary: {
      en: 'Quote acceptance is built as a normal form plus a customer signing round: supplier preparation is separate from the customer’s signed decision.',
      he: 'אישור הצעת מחיר נבנה כטופס רגיל עם סבב חתימה ללקוח: הכנת הספק נפרדת מהחלטת הלקוח החתומה.',
    },
    asks: {
      he: [
        'איך שולחים הצעת מחיר לאישור לקוח',
        'הלקוח צריך לחתום על הצעת מחיר',
        'חתימת ספק נחשבת אישור לקוח',
        'אפשר להשתמש בתבנית הצעת מחיר לחתימה',
        'איך בונים סבב חתימה להצעת מחיר',
        'הצעת מחיר חתומה נספרת כמה פעמים',
      ],
      en: [
        'how do I get customer acceptance on a quote',
        'does the supplier signature count as customer acceptance',
        'how should I configure a quote signing round',
        'how many signed documents does a quote use',
      ],
    },
    keywords: {
      he: ['הצעת מחיר', 'אישור לקוח', 'חתימת ספק', 'לקוח חותם', 'quote', 'קבלת הצעה'],
      en: ['quote acceptance', 'quotation', 'price quote', 'supplier signature', 'customer approval'],
    },
    knowledge:
      'Use the normal form workflow, not a special quote-acceptance screen: the business fills the quote in a form, and a signing round sends each saved quote to the customer for a decision. '
      + 'The price-quote template is filled by the business, not the customer. Its calculated fields work out the VAT amount and the total from the price, the VAT rate (18%, or none for an exempt dealer) and the customer type: a private customer is quoted a price including VAT, a business a price before VAT. Its customer email field is already required. It has no signature field and no signing round, because a template cannot carry a round. '
      + 'For customer acceptance, save the form, then configure {label:editor.signing.title}: {label:editor.signing.enable}, {label:editor.signing.add_step}, a {label:editor.signing.step_label} such as the customer, and {label:editor.signing.mode_from_field} pointing at the customer email field. Choose {label:editor.signing.action_approve} for an approval, which never counts against the plan, or {label:editor.signing.action_sign} when the customer must sign, which counts one signed document per quote however many people sign it. Save the round with {label:editor.signing.save}. '
      + 'Submit a fresh quote for each customer. The customer gets a personal email link, sees the submitted answers read-only and cannot change the amounts, and can approve or sign, use {label:signing.cta_changes} when the step allows it, or {label:signing.cta_decline}. '
      + 'The validity date written in the quote does not close the link: each link lasts for the step {label:editor.signing.expiry_hours}, or 14 days, and every reminder sends a new one, so the owner cancels the round when a quote lapses. Accepting a quote takes no payment and issues no invoice or receipt, and the free price-quote generator only makes a PDF in the browser and transfers nothing into a form.',
    location: {
      labelKeys: [
        'editor.signing.title',
        'editor.signing.enable',
        'editor.signing.add_step',
        'editor.signing.step_label',
        'editor.signing.mode_from_field',
        'editor.signing.action_sign',
        'editor.signing.action_approve',
        'editor.signing.save',
        'editor.signing.expiry_hours',
        'signing.cta_changes',
        'signing.cta_decline',
      ],
      files: [
        'client/components/signing/SigningFlowBuilder.vue',
        'client/components/signing/SigningFlowStepRow.vue',
        'client/data/templates/content/price-quote-form-template.json',
        'docs/features/quote-acceptance.mdx',
      ],
    },
    docs: 'features/quote-acceptance',
    see: ['signing-flow', 'signed-documents-meter'],
  },
  // There is no app page named send-for-signature besides the marketing page; the app routes are public form sharing, signing-round fixed/from-field recipients, bulk-send, and the external signing-request API.
  {
    id: 'send-for-signature',
    area: 'signing',
    summary: {
      en: 'To get one specific person to sign, use the real sending route that matches the job: a form link, a fixed signing-round recipient, bulk send with one recipient, or the signing-request API.',
      he: 'כדי שאדם מסוים יחתום, משתמשים במסלול השליחה האמיתי שמתאים למקרה: קישור לטופס, נמען קבוע בסבב, שליחה מרוכזת לנמען אחד, או API לבקשת חתימה.',
    },
    asks: {
      he: [
        'איך שולחים לדנה את החוזה לחתימה',
        'איפה יש כפתור שליחה לחתימה',
        'אני רוצה שאדם אחד יחתום על מסמך',
        'אפשר לשלוח חוזה לנמען קבוע',
        'איך שולחים טופס חתימה לאימייל מסוים',
        'האם יש מסך שלח לחתימה',
      ],
      en: [
        'how do I send a contract to Dana for signature',
        'where is send for signature in the app',
        'send one person a document to sign',
        'can I use bulk send for one signer',
      ],
    },
    keywords: {
      he: ['שליחה לחתימה', 'לשלוח לחתימה', 'חוזה לדנה', 'נמען קבוע', 'נמען אחד', 'bulk send'],
      en: ['send for signature', 'single signer', 'fixed recipient', 'send contract', 'bulk send one recipient'],
    },
    knowledge:
      'There is no separate in-app single-document screen called send for signature; the page under features is marketing, not an app workflow. Pick the route by what the owner means. '
      + 'If Dana is the respondent who fills or signs the public form, share the form link and make the signature field required if needed. If Dana signs after someone submits the form, configure {label:editor.signing.title} in {label:editor.settings_button} > {label:editor.settings_modal.submission}: add a step with {label:editor.signing.action_sign}, set {label:editor.signing.recipient_source} to {label:editor.signing.mode_fixed}, and enter Dana in {label:editor.signing.recipient_email}; when a response arrives, that step is emailed. '
      + 'If the owner needs to prepare one document and send it as a personal invitation, the app\'s {label:bulk_send.title} page can be used with one valid recipient after the form has a signing round; it still creates one personal document for that recipient. When the same document needs several people to sign it, give the round one step per person; from a list, {label:bulk_send.import.grouping.label} turns rows that share a value into one document with several signers. The external signing-request API also exists for systems that create signing requests programmatically. '
      + 'However it was sent, when the round completes its outcome email goes to everyone in it, the owner and the respondent, and by default carries the signed PDF; the round\'s {label:editor.signing.round_end_title} card controls this.',
    extras: [
      {
        feature: 'bulk_send',
        closed: '{label:bulk_send.title} is not available on this owner\'s plan or trial. It opens on a paid Lite-or-above plan; while closed, use the public form link, a fixed signing-round recipient on submitted responses, or the signing-request API instead.',
      },
    ],
    location: {
      labelKeys: [
        'editor.signing.title',
        'editor.signing.action_sign',
        'editor.signing.recipient_source',
        'editor.signing.mode_fixed',
        'editor.signing.recipient_email',
        'bulk_send.title',
        'bulk_send.mode.sign',
        'bulk_send.blocker.no_recipient_step.title',
      ],
      files: [
        'client/components/signing/SigningFlowStepRow.vue',
        'client/pages/bulk-send.vue',
        'api/app/Http/Controllers/Integrations/External/CreateSigningRequestController.php',
        'client/pages/features/send-for-signature.vue',
      ],
    },
    see: ['signing-flow', 'signed-documents-meter'],
  },
  // PlanPolicy::signedSubmissionsUsed counts signed submissions and unreleased sign participants; PublicFormController refuses before saving when quota is exhausted.
  {
    id: 'signed-documents-meter',
    area: 'signing',
    summary: {
      en: 'The plan meter counts signed documents, not signers: one signed response or routed document uses one unit, while approvals and copies use none.',
      he: 'המכסה במסלול סופרת מסמכים חתומים, לא חותמים: תגובה חתומה או מסמך שנשלח לחתימה מנצלים יחידה אחת, ואישורים או עותקים לא מנצלים.',
    },
    asks: {
      he: [
        'איך נספרים מסמכים חתומים במכסה',
        'כמה חתימות נשארו לי',
        'אם שלושה אנשים חותמים זה נספר שלוש פעמים',
        'אישור מנהל מנצל מכסה',
        'מה קורה כשנגמרת מכסת החתימות',
        'מסמך שממתין לחתימה שומר יחידה',
        'כמה מסמכים חתומים יש בכל מסלול',
      ],
      en: [
        'how are signed documents counted',
        'does each signer use a credit',
        'where can I see remaining signed documents',
        'what happens when the signed allowance is exhausted',
        'does a pending signing round reserve quota',
      ],
    },
    keywords: {
      he: ['מכסת חתימות', 'מסמכים חתומים', 'חתימות שנותרו', 'quota', 'קרדיט חתימה', 'יחידה'],
      en: ['signed allowance', 'signed quota', 'signed documents', 'signature credits', 'remaining signatures'],
    },
    knowledge:
      'The meter is signed documents. One submitted response with a signature, or one response routed to at least one {label:editor.signing.action_sign} step, counts once however many people sign it. A routed document with a pending signer keeps that unit reserved while the signing participant is pending, notified, viewed or bounced; declined, expired or superseded signature participants release the reservation. '
      + 'A {label:bulk_send.title} for signing uses one unit per document it sends, also when rows were grouped into one document with several signers; documents its {label:bulk_send.row_check.title} holds back are not sent and use nothing. '
      + '{label:editor.signing.action_approve}, {label:editor.signing.action_acknowledge} and {label:editor.signing.action_cc} do not consume the signed-documents meter, and the editor explains this with {label:editor.signing.cost_none} or {label:editor.signing.cost_per_submission}. '
      + 'Plan allowances: Free 5 per calendar month; Lite 25, Basic 150 and Pro 500 per monthly billing period; Enterprise unlimited. On annual billing the twelve monthly allowances are pooled for the year. '
      + 'Owners see the balance in the responses quota indicator, e.g. {label:forms.submissions.signed_quota.exhausted}, and in signed-allowance notices on the dashboard/editor. At zero, a signer-facing public submission that would consume a signed document is refused before it is saved; the respondent sees an unavailable state, and the owner is notified rather than receiving a partial saved signature.',
    location: {
      labelKeys: [
        'editor.signing.cost_none',
        'editor.signing.cost_per_submission',
        'editor.signing.action_sign',
        'editor.signing.action_approve',
        'editor.signing.action_acknowledge',
        'editor.signing.action_cc',
        'forms.submissions.signed_quota.exhausted',
        'forms.submissions.signed_quota.hint',
        'signed_allowance.exhausted_body',
      ],
      files: [
        'api/config/plans.php',
        'api/app/Service/Plans/PlanPolicy.php',
        'api/app/Models/Forms/FormSubmissionParticipant.php',
        'api/app/Services/Signing/SigningFlowService.php',
        'api/app/Http/Controllers/Forms/PublicFormController.php',
        'client/components/open/forms/components/SignedQuotaIndicator.vue',
        'client/components/dashboard/SignedAllowanceNotice.vue',
        'client/components/open/forms/components/SignedAllowanceEditorStatus.vue',
      ],
    },
    see: ['signing-flow', 'send-for-signature'],
  },
  // FormSigningStep defines channels; ProductAvailability and MessageDispatcher decide whether phone channels can really deliver for this workspace.
  {
    id: 'signing-delivery-channels',
    area: 'signing',
    summary: {
      en: 'A signing-round request is always email-backed; paid phone delivery can add an SMS channel when both the plan and this deployment allow it.',
      he: 'בקשת חתימה תמיד מגובה במייל; במסלולים בתשלום אפשר להוסיף ערוץ SMS כשהמסלול וההתקנה מאפשרים זאת.',
    },
    asks: {
      he: [
        'איך החותם מקבל את הבקשה',
        'אפשר לשלוח חתימה ב-SMS',
        'אפשר לשלוח בקשת חתימה בוואטסאפ',
        'האם תמיד נשלח גם מייל',
        'מאיפה נלקח מספר הטלפון של החותם',
        'למה כתוב שהערוץ לא מוגדר',
      ],
      en: [
        'how does a signer receive the request',
        'can signing requests go by SMS',
        'is email always sent too',
        'where does the signer phone number come from',
        'why is the channel unconfigured',
      ],
    },
    keywords: {
      he: ['ערוץ שליחה', 'SMS', 'וואטסאפ', 'מייל בלבד', 'טלפון חותם', 'לא מוגדר'],
      en: ['delivery channel', 'sms', 'whatsapp', 'email fallback', 'phone delivery', 'unconfigured channel'],
    },
    gates: [
      {
        feature: 'phone_delivery',
        closed: 'Phone delivery for signing requests is a paid-plan feature, available from Lite and above and withheld on trials. On this owner\'s current plan the request goes by email only, using {label:editor.signing.channel_email}.',
      },
      {
        deployment: 'sms',
        closed: 'Phone delivery is included in the plan, but SMS delivery is not switched on for this workspace yet. The step may show {label:editor.signing.channel_unconfigured}; requests still go by email only until the channel is configured.',
      },
    ],
    knowledge:
      'In each actionable signing-round step, {label:editor.signing.delivery_channel} chooses how the request reaches the participant. {label:editor.signing.channel_email} sends email only. {label:editor.signing.channel_sms} adds SMS, and the help text says email is still sent too so there is always a findable copy. '
      + 'A phone channel requires either {label:editor.signing.recipient_phone}, a fixed number on the step, or {label:editor.signing.recipient_phone_field}, a phone-capable answer from the submitted form. Email remains the identity address and fallback. '
      + 'If the deployment cannot actually send the chosen phone channel, the editor keeps the option visible but shows {label:editor.signing.channel_unconfigured}; until setup is complete, signing requests are delivered by email only. '
      + 'One-time codes are held per participant and checked against that participant\'s email address; when a routed participant has an available phone delivery channel, the code may travel over that channel, otherwise it falls back to email. A signer who shares an email address with another signer of the same document gets the code by SMS on their own mobile number when Formy holds one, as described under the one-time code capability.',
    extras: [
      {
        deployment: 'whatsapp',
        open: '{label:editor.signing.channel_whatsapp} is also available on this workspace. It is still email-backed and still needs a usable phone number on the step or from a phone field.',
      },
    ],
    location: {
      labelKeys: [
        'editor.signing.delivery_channel',
        'editor.signing.delivery_channel_help',
        'editor.signing.channel_email',
        'editor.signing.channel_sms',
        'editor.signing.channel_whatsapp',
        'editor.signing.channel_unconfigured',
        'editor.signing.recipient_phone',
        'editor.signing.recipient_phone_field',
      ],
      files: [
        'client/components/signing/SigningFlowStepRow.vue',
        'api/app/Models/Forms/FormSigningStep.php',
        'api/app/Services/Messaging/MessageDispatcher.php',
        'api/app/Service/AI/FormChat/ProductAvailability.php',
        'api/app/Services/Signature/SignerIdentityVerifier.php',
      ],
    },
    see: ['signing-flow', 'signing-otp'],
  },
]

export default signingCapabilities
