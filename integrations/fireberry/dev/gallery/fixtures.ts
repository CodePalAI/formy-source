import { toSnapshot, type CardSnapshot } from '../../src/core/card'
import type { Bootstrap, Entitlement, Identity, MappingEntry, PreviewField, RequestItem, ReturnSummary, State, Template } from '../../src/core/types'

/*
 * One set of sample data for every direction in the gallery, so A, B and C
 * are compared on exactly the same card, deal and answers. Mirrors the
 * starter forms (api/app/Service/Fireberry/Templates/StarterTemplates.php)
 * and the sample records in the founder's organization.
 */

const now = Date.now()
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()

const field = (id: string, name: string, type: string, extra: Partial<PreviewField> = {}): PreviewField => ({
  id, name, type, required: false, hidden: false, placeholder: null, width: 'full', multi_lines: false, ...extra,
})

const text = (id: string, blocks: PreviewField['blocks']): PreviewField => ({ ...field(id, 'פתיח', 'nf-text'), blocks })

const entry = (fieldId: string, fbField: string, fbLabel: string, fbType: string, role: string, whenKnown: MappingEntry['when_known'], extra: Partial<MappingEntry> = {}): MappingEntry => ({
  field: fieldId, target: 'self', fb_field: fbField, fb_label: fbLabel, fb_type: fbType, role, when_known: whenKnown,
  write_back: 'fill_empty', status: 'ok', required: true, ...extra,
})

export const onboarding: Template = {
  id: 2, object_type: 1, starter_key: 'onboarding', enabled: true, position: 1, title: 'קליטת לקוח',
  form: {
    id: 2, slug: 'onboarding', visibility: 'public', submit_button_text: 'שליחה וחתימה', color: '#3B82F6',
    fields: [
      text('fb-intro', [{ kind: 'heading', text: 'ברוכים הבאים' }, { kind: 'text', text: 'כמה פרטים כדי שנוכל להתחיל לעבוד יחד.' }]),
      field('fb-full-name', 'שם מלא', 'text', { required: true, placeholder: 'שם פרטי ושם משפחה' }),
      field('fb-id-number', 'תעודת זהות או ח.פ.', 'text', { width: '1/2', placeholder: '9 ספרות' }),
      field('fb-mobile', 'טלפון נייד', 'phone_number', { width: '1/2', required: true, placeholder: '050-0000000' }),
      field('fb-email', 'אימייל', 'email', { placeholder: 'name@example.com' }),
      field('fb-street', 'רחוב ומספר', 'text'),
      field('fb-city', 'עיר', 'text', { width: '1/2' }),
      field('fb-zip', 'מיקוד', 'text', { width: '1/2' }),
      field('fb-birthdate', 'תאריך לידה', 'date', { width: '1/2' }),
      field('fb-needs', 'מה חשוב לך שנדע?', 'text', { multi_lines: true, placeholder: 'במה נוכל לעזור, ומה חשוב לך בשירות' }),
      text('fb-terms', [{ kind: 'heading', text: 'אישור' }, { kind: 'text', text: 'אני מאשר/ת שהפרטים שמסרתי נכונים, ושהעסק רשאי לשמור אותם כדי לתת לי את השירות.' }]),
      field('fb-terms-confirm', 'קראתי ואני מאשר/ת', 'checkbox', { required: true }),
      field('fb-signature', 'חתימה', 'signature', { required: true }),
    ],
  },
  mapping: {
    version: 1,
    entries: [
      entry('fb-full-name', 'accountname', 'שם לקוח', 'text', 'full_name', 'confirm'),
      entry('fb-id-number', 'idnumber', 'ת.ז./ח.פ.', 'text', 'il_id', 'confirm'),
      entry('fb-mobile', 'telephone1', 'טלפון ראשי', 'telephone', 'phone', 'confirm'),
      entry('fb-email', 'emailaddress1', 'דואר אלקטרוני', 'emailAddress', 'email', 'confirm'),
      entry('fb-street', 'billingstreet', 'רחוב', 'text', 'street', 'confirm'),
      entry('fb-city', 'billingcity', 'עיר', 'text', 'city', 'confirm'),
      entry('fb-zip', 'billingzipcode', 'מיקוד', 'text', 'zip', 'confirm'),
      entry('fb-birthdate', 'birthdaydate', 'תאריך יום הולדת', 'date', 'birthdate', 'confirm'),
      entry('fb-needs', 'needs', 'צרכים', 'textArea', 'notes', 'confirm', { required: false }),
    ],
  },
  mapping_health: 'ok',
  mapping_issues: [],
  recommend: { rule: 'new_customer', status_labels: ['חדש'] },
  checked_at: ago(60),
  last_used_at: null,
}

export const detailsConsent: Template = {
  ...onboarding,
  id: 1,
  starter_key: 'details_consent',
  position: 0,
  title: 'השלמת פרטים והסכמה',
  form: {
    id: 1, slug: 'details', visibility: 'public', submit_button_text: 'שליחה וחתימה', color: '#3B82F6',
    fields: [
      text('fb-intro', [{ kind: 'heading', text: 'השלמת פרטים' }, { kind: 'text', text: 'חסרים לנו כמה פרטים כדי להשלים את התיק שלך. זה לוקח פחות מדקה.' }]),
      field('fb-full-name', 'שם מלא', 'text', { required: true, placeholder: 'שם פרטי ושם משפחה' }),
      field('fb-id-number', 'תעודת זהות או ח.פ.', 'text', { width: '1/2', placeholder: '9 ספרות' }),
      field('fb-mobile', 'טלפון נייד', 'phone_number', { width: '1/2', placeholder: '050-0000000' }),
      field('fb-email', 'אימייל', 'email', { placeholder: 'name@example.com' }),
      field('fb-street', 'רחוב ומספר', 'text', { placeholder: 'למשל: הרצל 12' }),
      field('fb-city', 'עיר', 'text', { width: '1/2' }),
      field('fb-zip', 'מיקוד', 'text', { width: '1/2' }),
      field('fb-birthdate', 'תאריך לידה', 'date', { width: '1/2' }),
      text('fb-consent-title', [{ kind: 'heading', text: 'אישור' }]),
      field('fb-details-confirm', 'אני מאשר/ת שהפרטים נכונים ומלאים', 'checkbox', { required: true }),
      field('fb-email-updates', 'אשמח לקבל עדכונים באימייל', 'checkbox'),
      field('fb-signature', 'חתימה', 'signature', { required: true }),
    ],
  },
  mapping: {
    version: 1,
    entries: [
      entry('fb-full-name', 'accountname', 'שם לקוח', 'text', 'full_name', 'confirm'),
      entry('fb-id-number', 'idnumber', 'ת.ז./ח.פ.', 'text', 'il_id', 'hide'),
      entry('fb-mobile', 'telephone1', 'טלפון ראשי', 'telephone', 'phone', 'hide'),
      entry('fb-email', 'emailaddress1', 'דואר אלקטרוני', 'emailAddress', 'email', 'hide'),
      entry('fb-street', 'billingstreet', 'רחוב', 'text', 'street', 'hide'),
      entry('fb-city', 'billingcity', 'עיר', 'text', 'city', 'hide'),
      entry('fb-zip', 'billingzipcode', 'מיקוד', 'text', 'zip', 'hide'),
      entry('fb-birthdate', 'birthdaydate', 'תאריך יום הולדת', 'date', 'birthdate', 'hide'),
      entry('fb-email-updates', 'isvalidforemailcode', 'שליחת דואר אלקטרוני', 'picklist', 'email_consent', 'hide', {
        required: false, transform: { kind: 'checkbox_to_option', when_true: 'כן' },
      }),
    ],
  },
  recommend: { rule: 'missing_any' },
}

export const agreement: Template = {
  id: 3, object_type: 4, starter_key: 'agreement', enabled: true, position: 0, title: 'הסכם התקשרות',
  form: {
    id: 3, slug: 'agreement', visibility: 'public', submit_button_text: 'חתימה על ההסכם', color: '#3B82F6',
    fields: [
      text('fb-intro', [{ kind: 'heading', text: 'הסכם התקשרות' }, { kind: 'text', text: 'אלה פרטי ההתקשרות שסיכמנו. בדקו, השלימו את מה שחסר וחתמו.' }]),
      field('fb-deal-name', 'נושא ההתקשרות', 'text', { required: true }),
      field('fb-deal-amount', 'סכום ההתקשרות בשקלים', 'number', { required: true }),
      text('fb-customer-title', [{ kind: 'heading', text: 'פרטי הלקוח' }]),
      field('fb-full-name', 'שם מלא או שם העסק', 'text', { required: true }),
      field('fb-id-number', 'תעודת זהות או ח.פ.', 'text', { width: '1/2', required: true }),
      field('fb-mobile', 'טלפון נייד', 'phone_number', { width: '1/2' }),
      field('fb-email', 'אימייל', 'email'),
      field('fb-street', 'כתובת', 'text'),
      field('fb-city', 'עיר', 'text', { width: '1/2' }),
      field('fb-terms-confirm', 'קראתי את תנאי ההתקשרות ואני מסכים/ה להם', 'checkbox', { required: true }),
      field('fb-signature', 'חתימת הלקוח', 'signature', { required: true }),
    ],
  },
  mapping: {
    version: 1,
    entries: [
      entry('fb-deal-name', 'name', 'שם עסקה', 'text', 'deal_name', 'lock', { write_back: 'never' }),
      entry('fb-deal-amount', 'pcfsystemfield101', 'סה״כ שווי עסקה', 'number', 'deal_amount', 'lock', { write_back: 'never' }),
      entry('fb-full-name', 'accountname', 'שם לקוח', 'text', 'full_name', 'confirm', { target: 'account' }),
      entry('fb-id-number', 'idnumber', 'ת.ז./ח.פ.', 'text', 'il_id', 'confirm', { target: 'account' }),
      entry('fb-mobile', 'telephone1', 'טלפון ראשי', 'telephone', 'phone', 'confirm', { target: 'account' }),
      entry('fb-email', 'emailaddress1', 'דואר אלקטרוני', 'emailAddress', 'email', 'confirm', { target: 'account' }),
      entry('fb-street', 'billingstreet', 'רחוב', 'text', 'street', 'confirm', { target: 'account' }),
      entry('fb-city', 'billingcity', 'עיר', 'text', 'city', 'confirm', { target: 'account' }),
    ],
  },
  mapping_health: 'ok',
  mapping_issues: [],
  recommend: { rule: 'always' },
  checked_at: ago(60),
  last_used_at: ago(60 * 24 * 3),
}

const accountFields = ['statuscode', 'accountname', 'idnumber', 'telephone1', 'emailaddress1', 'billingstreet', 'billingcity', 'billingzipcode', 'birthdaydate', 'needs', 'isvalidforemailcode']

export const shimrit: CardSnapshot = toSnapshot(1, '9b48a43f-1597-430e-a61d-f5a5921b376e', 'accountname', accountFields, {
  accountname: 'שמרית נרקיס (דוגמה)', telephone1: '054-6518740', emailaddress1: null, idnumber: '333333333',
  billingstreet: null, billingcity: 'חיפה', billingzipcode: null, birthdaydate: null, needs: null, statuscode: 6, status: 'חדש',
})

export const company: CardSnapshot = toSnapshot(1, '11111111-2222-4333-8444-555555555555', 'accountname', accountFields, {
  accountname: 'חברת השקעות ונכסים בע״מ (ישראל) שותפות מוגבלת (דוגמה)', telephone1: '03-6123456', emailaddress1: null,
  idnumber: null, billingstreet: null, billingcity: null, billingzipcode: null, birthdaydate: null, needs: null, statuscode: 9, status: 'בתהליך',
})

export const deal: CardSnapshot = toSnapshot(4, '217f13f8-fc64-4a5f-b0c9-9847a7c0d371', 'name',
  ['statuscode', 'name', 'pcfsystemfield101', 'accountid', 'accountid_accountname', 'accountid_idnumber', 'accountid_telephone1', 'accountid_emailaddress1', 'accountid_billingstreet', 'accountid_billingcity'], {
    name: 'ציוד היקפי - אבי (דוגמה)', statuscode: 2, status: 'מגע ראשוני', pcfsystemfield101: 1410,
    accountid: '48456DBE-EADE-46A7-BE6C-9F38167517BB', accountid_accountname: 'אבי מרקוביץ (דוגמה)', accountid_idnumber: '123456782',
    accountid_telephone1: '0522222222', accountid_emailaddress1: 'avim@example.com', accountid_billingstreet: 'הרצל 12', accountid_billingcity: 'תל אביב',
  })

export const identity: Identity = { id: 1, name: 'תומר גל', email: 'tomer@formy.co.il', role: 'owner', status: 'active', can_manage: true, is_owner: true }

export const entitlement: Entitlement = {
  state: 'pre_trial', reason: null, trial: null, sms_available: false, tests: { used: 0, cap: 5 },
  plan: { tier: 'free', name: 'Free', signed_used: 0, signed_limit: 150 },
  price: { plan: 'Basic', currency: 'ILS', monthly: 89, yearly_monthly: 74 },
}

export const boot: Bootstrap = {
  available: true, reason: null, message: null,
  plan: { name: 'Basic', currency: 'ILS', monthly: 89, yearly_monthly: 74, signed_documents: 150 },
  trial: { days: 14, sms: 20, test_completions: 5 },
  starters: [detailsConsent, onboarding, agreement].map((t) => ({ ...t, id: 0 })),
}

const base: Omit<RequestItem, 'status' | 'opened_at' | 'completed_at' | 'return'> = {
  id: '01JQ0000000000000000000001', template_id: 2, title: 'קליטת לקוח', channel: 'whatsapp_me', is_test: false,
  recipient_name: 'שמרית נרקיס', sent_by: 'תומר גל', created_at: ago(2), sent_at: ago(2), expires_at: null,
  reminder_count: 0, record: { object_type: 1, record_id: shimrit.recordId, label: 'שמרית נרקיס (דוגמה)' },
}

export const waiting: RequestItem = { ...base, status: 'sent', opened_at: null, completed_at: null, return: null }

const field13 = (fb: string, label: string, type: string, value: string, action: 'filled' | 'same' | 'conflict', old: string | null = null) => ({
  target: 'self' as const, object_type: 1, record_id: shimrit.recordId, fb_field: fb, fb_type: type, label, value, display: value, old, action, decision: null,
})

export const returned: ReturnSummary = {
  id: 7, status: 'needs_approval', mode: 'in_app', file_status: 'pending', note_status: 'created', filled: 3, open_conflicts: 1,
  applied_at: ago(1), last_error: null,
  fields: [
    field13('emailaddress1', 'דואר אלקטרוני', 'emailAddress', 'shimrit@example.com', 'filled'),
    field13('billingstreet', 'רחוב', 'text', 'הרצל 12', 'filled'),
    field13('billingzipcode', 'מיקוד', 'text', '3303111', 'filled'),
    field13('billingcity', 'עיר', 'text', 'תל אביב', 'conflict', 'חיפה'),
    field13('accountname', 'שם לקוח', 'text', 'שמרית נרקיס', 'same', 'שמרית נרקיס (דוגמה)'),
    field13('idnumber', 'ת.ז./ח.פ.', 'text', '333333333', 'same', '333333333'),
    field13('telephone1', 'טלפון ראשי', 'telephone', '0546518740', 'same', '054-6518740'),
  ],
}

export const completed: RequestItem = { ...base, sent_at: ago(14), created_at: ago(14), status: 'completed', opened_at: ago(9), completed_at: ago(1), return: returned }

/** The card as it reads after the in-app write: the three empty fields filled. */
export const shimritAfter: CardSnapshot = toSnapshot(1, shimrit.recordId, 'accountname', accountFields, {
  accountname: 'שמרית נרקיס (דוגמה)', telephone1: '054-6518740', emailaddress1: 'shimrit@example.com', idnumber: '333333333',
  billingstreet: 'הרצל 12', billingcity: 'חיפה', billingzipcode: '3303111', birthdaydate: null, needs: null, statuscode: 6, status: 'חדש',
})

export const earlier: RequestItem = {
  ...base, id: '01JQ0000000000000000000000', title: 'השלמת פרטים והסכמה', template_id: 1, channel: 'self', is_test: true,
  recipient_name: 'תומר גל', created_at: ago(60 * 26), sent_at: ago(60 * 26), status: 'sent', opened_at: null, completed_at: null, return: null,
}

/** The Formy page's state for the same organization, after its first send. */
export const pageState: State = {
  identity,
  connection: {
    id: 1, status: 'verified', org_id: '6faa241f-590b-47d8-bff9-9f61076c8ee2',
    workspace: { id: 1, name: 'סביבת העבודה של תומר' }, owner_name: 'תומר גל', verified_at: ago(60 * 24 * 2),
  },
  entitlement: {
    ...entitlement,
    state: 'trial',
    trial: { started_at: ago(60 * 24 * 3), ends_at: new Date(now + 11 * 24 * 3600_000).toISOString(), days_left: 11, day: 4, sms_allowance: 20, sms_used: 3 },
    plan: { tier: 'basic', name: 'Basic', signed_used: 4, signed_limit: 150, signed_resets_at: new Date(now + 20 * 24 * 3600_000).toISOString() },
  },
  usage: { since: ago(60 * 24 * 3), sent: 6, completed: 4, written: 3 },
  background_sync: { connected: false, status: 'none', owner_name: null, verified_at: null, last_used_at: null, last_error_code: null },
  templates: [detailsConsent, onboarding, agreement].map((t) => ({
    id: t.id, object_type: t.object_type, starter_key: t.starter_key, title: t.title, enabled: t.enabled,
    mapping_health: t.mapping_health, last_used_at: t.last_used_at,
  })),
  counts: { open_returns: 1, pending_members: 1 },
  checklist: { account: true, templates: 3, first_send: true, first_write_back: true, background_sync: false },
}
