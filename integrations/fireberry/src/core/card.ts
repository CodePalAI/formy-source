import type { MappingEntry, Template } from './types'

/*
 * What a Fireberry card knows, for the templates on its object.
 *
 * One read per card: the templates' fields plus, for a deal, its customer's
 * fields through the lookup ("accountid_telephone1"). Fireberry answers a
 * picklist twice — the stored number under its own name and the label under
 * the name without "code" ("statuscode" → "status") — and a lookup's label
 * under "<field>name". The label prefills; the stored value is what a
 * write-back compares against.
 */

export interface CardSnapshot {
  objectType: number
  recordId: string
  label: string
  /** Display values for prefill, by Fireberry field name. */
  self: Record<string, string>
  account: Record<string, string>
  /** Stored values for comparing (a picklist holds its number here). */
  raw: { self: Record<string, unknown>; account: Record<string, unknown> }
  accountId: string | null
  /** The record's status label ("חדש"), when the object has one. */
  status: string | null
}

export function usableEntries(template: Template): MappingEntry[] {
  return (template.mapping?.entries ?? []).filter((entry) =>
    entry.fb_field && entry.status !== 'fireberry_field_missing' && entry.status !== 'form_field_missing')
}

/** The field names to ask Fireberry for, for these templates. */
export function fieldsToRead(objectType: number, templates: Template[]): string[] {
  const names = new Set<string>(['statuscode'])
  for (const template of templates) {
    for (const entry of usableEntries(template)) {
      names.add(entry.target === 'account' && objectType !== 1 ? `accountid_${entry.fb_field}` : entry.fb_field)
    }
  }
  if (objectType !== 1) names.add('accountid')
  return [...names]
}

export function toSnapshot(
  objectType: number,
  recordId: string,
  nameField: string,
  fields: string[],
  row: Record<string, unknown> | null,
): CardSnapshot {
  const snapshot: CardSnapshot = {
    objectType, recordId, label: text(row?.[nameField]), self: {}, account: {},
    raw: { self: {}, account: {} }, accountId: null, status: null,
  }
  if (!row) return snapshot

  for (const key of fields) {
    if (!(key in row) && !(key.toLowerCase() in row)) continue
    const value = row[key] ?? row[key.toLowerCase()]
    if (key.startsWith('accountid_')) {
      const field = key.slice('accountid_'.length)
      snapshot.raw.account[field] = value
      snapshot.account[field] = displayValue(row, key)
    } else {
      snapshot.raw.self[key] = value
      snapshot.self[key] = displayValue(row, key)
    }
  }

  const accountId = row.accountid
  snapshot.accountId = typeof accountId === 'string' && accountId ? accountId.toLowerCase() : null
  const status = displayValue(row, 'statuscode')
  snapshot.status = status !== '' && !/^\d+$/.test(status) ? status : null
  return snapshot
}

/** A picklist's or lookup's label rather than its stored value, when Fireberry sent one. */
export function displayValue(row: Record<string, unknown>, key: string): string {
  for (const labelKey of labelKeys(key)) {
    const label = row[labelKey]
    if (typeof label === 'string' && label.trim() !== '') return label.trim()
  }
  return text(row[key])
}

export function labelKeys(key: string): string[] {
  const keys = [`${key}name`]
  if (key.endsWith('code')) keys.unshift(key.slice(0, -4))
  return keys
}

function text(value: unknown): string {
  if (value === null || value === undefined || typeof value === 'object') return ''
  return String(value).trim()
}

function valueFor(entry: MappingEntry, snapshot: CardSnapshot): string {
  return (entry.target === 'account' ? snapshot.account[entry.fb_field] : snapshot.self[entry.fb_field]) ?? ''
}

/** The card values a send carries: only the template's mapped fields. */
export function cardPayload(template: Template, snapshot: CardSnapshot): { self: Record<string, string>; account: Record<string, string>; account_id: string | null } {
  const self: Record<string, string> = {}
  const account: Record<string, string> = {}
  for (const entry of usableEntries(template)) {
    const value = valueFor(entry, snapshot)
    if (value === '') continue
    if (entry.target === 'account') account[entry.fb_field] = value
    else self[entry.fb_field] = value
  }
  return { self, account, account_id: snapshot.accountId }
}

/**
 * Fireberry's own labels for standard fields, used before Formy has read the
 * organization's (a signed-out first open has only the starter templates).
 * The form may ask "מה חשוב לך שנדע?"; the card calls the field "צרכים".
 */
const CARD_WORDS: Record<string, string> = {
  needs: 'צרכים',
  description: 'תיאור',
}

export interface MissingField {
  field: string
  label: string
  /** The Fireberry field's own label, for "where it will land". */
  cardLabel: string
  target: 'self' | 'account'
}

/** Mapped card fields that are empty: what this customer will be asked, and where it will land. */
export function missingFields(template: Template, snapshot: CardSnapshot): MissingField[] {
  const formFields = new Map((template.form?.fields ?? []).map((field) => [field.id, field]))
  return usableEntries(template)
    .filter((entry) => entry.write_back !== 'never' && entry.transform?.kind !== 'checkbox_to_option')
    .filter((entry) => valueFor(entry, snapshot) === '')
    .map((entry) => ({
      field: entry.field,
      label: shortLabel(formFields.get(entry.field)?.name ?? entry.fb_label ?? entry.fb_field),
      cardLabel: entry.fb_label ?? CARD_WORDS[entry.fb_field] ?? formFields.get(entry.field)?.name ?? entry.fb_field,
      target: entry.target,
    }))
}

/** "אימייל, כתובת ומיקוד": a Hebrew list, the way a person says it. */
export function hebrewList(items: string[]): string {
  try {
    return new Intl.ListFormat('he', { style: 'long', type: 'conjunction' }).format(items)
  } catch {
    return items.join(', ')
  }
}

/** The word for a missing field: the form's short word, or the card's label when the form asks a question. */
export function missingWord(field: MissingField): string {
  return /[?؟]\s*$/.test(field.label) ? field.cardLabel : field.label
}

/** One plain sentence of what the card is missing. */
export function missingSentence(missing: MissingField[]): string {
  if (missing.length === 0) return 'כל הפרטים כבר בכרטיס, אז נשאר רק לאשר ולחתום.'
  const words = Array.from(new Set(missing.map(missingWord)))
  return `${words.length === 1 ? 'חסר בכרטיס' : 'חסרים בכרטיס'}: ${hebrewList(words)}`
}

/** "טלפון נייד", "רחוב ומספר" → "טלפון", "כתובת": the words a person says. */
export function shortLabel(label: string): string {
  const map: Record<string, string> = {
    'טלפון נייד': 'טלפון', 'רחוב ומספר': 'כתובת', 'תעודת זהות או ח.פ.': 'ת.ז.', 'שם מלא או שם העסק': 'שם',
    'סכום ההתקשרות בשקלים': 'סכום', 'נושא ההתקשרות': 'נושא',
  }
  return map[label] ?? label
}

export interface KnownValue {
  value: string
  mode: MappingEntry['when_known']
}

/** Form field ids the customer will find already answered, and how they are shown. */
export function knownValues(template: Template, snapshot: CardSnapshot): Record<string, KnownValue> {
  const known: Record<string, KnownValue> = {}
  for (const entry of usableEntries(template)) {
    const value = valueFor(entry, snapshot)
    if (value === '') continue
    if (entry.transform?.kind === 'checkbox_to_option') {
      if (value === entry.transform.when_true) known[entry.field] = { value: 'true', mode: entry.when_known }
      continue
    }
    known[entry.field] = { value, mode: entry.when_known }
  }
  return known
}

/** The customer's phone and email as the card holds them, for choosing a channel. */
export function contactOf(template: Template | null, snapshot: CardSnapshot): { phone: string | null; email: string | null; name: string } {
  const entries = template ? usableEntries(template) : []
  const byRole = (role: string) => entries.find((entry) => entry.role === role)
  const phoneEntry = byRole('phone')
  const emailEntry = byRole('email')
  const nameEntry = byRole('full_name')
  const phone = phoneEntry ? valueFor(phoneEntry, snapshot) : (snapshot.self.telephone1 ?? snapshot.account.telephone1 ?? '')
  const email = emailEntry ? valueFor(emailEntry, snapshot) : (snapshot.self.emailaddress1 ?? snapshot.account.emailaddress1 ?? '')
  const name = (nameEntry ? valueFor(nameEntry, snapshot) : '') || snapshot.label
  return { phone: phone || null, email: email || null, name: cleanName(name) }
}

/** "שמרית נרקיס (דוגמה)" → "שמרית נרקיס": a name to address a person by. */
export function cleanName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/u, '').trim() || name.trim()
}

/** The first word of a person's name, for "שליחה לשמרית". Company names stay whole. */
export function addressName(name: string): string {
  const clean = cleanName(name)
  if (/(בע["״]?מ|חברת|עמותת|קבוצת|שותפות|ltd|inc)/iu.test(clean)) return clean
  return clean.split(/\s+/u)[0] ?? clean
}

/** The last stop, ahead: the card fields the answers will fill, in the card's own words. */
export function aheadCardLine(template: Template, snapshot: CardSnapshot): string {
  const labels = Array.from(new Set(missingFields(template, snapshot).map((field) => field.cardLabel)))
  if (labels.length === 0) return 'התשובות ייבדקו מול הכרטיס, עם PDF חתום והערה'
  const shown = labels.length > 3 ? [...labels.slice(0, 3), `עוד ${labels.length - 3}`] : labels
  return `${hebrewList(shown)} ייכנסו לכרטיס, עם PDF חתום והערה`
}
