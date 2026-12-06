import FireberryClientSDK from '@fireberry/sdk/client'
import { appOrigin, isHostOrigin, SAMPLE_MARK, SAMPLE_ONLY } from './env'
import { objectInfo, parseRecordPath } from './objects'

/*
 * Formy's only door into Fireberry.
 *
 * Fireberry frames each component and answers its SDK over postMessage. The
 * SDK neither checks who it is talking to nor signs anything, so:
 *  - nothing it says is trusted server-side (Formy proves people itself);
 *  - before using it at all, the page checks it is really framed by
 *    app.fireberry.com;
 *  - every call spends the organization's API quota (as little as 500 a day
 *    on Fireberry's Free plan), so reads are batched and metadata is cached.
 */

export interface FireberryUser {
  id: string
  fullName: string
  organizationId: string
  permissions: {
    objects: Record<number, { create: boolean; read: boolean; update: boolean; delete: boolean } | undefined>
    features: Record<string, { allowed: boolean } | undefined>
  }
}

export interface FieldMeta {
  name: string
  label: string
  type: string
  readonly?: boolean
  required?: boolean
  options?: { value: number; textValue: string; order?: number }[]
}

export interface NavigationState {
  kind: 'record' | 'view' | 'other'
  objectType: number | null
  recordId: string | null
}

type Sdk = FireberryClientSDK<Record<string, unknown>>

let client: Sdk | null = null
let user: FireberryUser | null = null
let contextRecord: { id: string | null; type: number | null } = { id: null, type: null }

/** Whether this document is framed by Fireberry itself (or the dev stand-in). */
export function hostIsFireberry(): boolean {
  if (typeof window === 'undefined' || window.parent === window) return false
  const ancestors = Array.from(window.location.ancestorOrigins ?? [])
  if (ancestors.length > 0) return isHostOrigin(ancestors[ancestors.length - 1] ?? '')
  // Firefox has no ancestorOrigins: fall back to the referrer of the frame.
  try {
    return isHostOrigin(new URL(document.referrer).origin)
  } catch {
    return false
  }
}

/*
 * The SDK listens to every postMessage and checks no origin. This guard runs
 * first and drops messages from anyone but Fireberry's own page and Formy's
 * sign-in window, so nothing else can answer the SDK's questions for it.
 */
let guarded = false
function installMessageGuard(): void {
  if (guarded) return
  guarded = true
  const formy = appOrigin()
  window.addEventListener('message', (event) => {
    if (isHostOrigin(event.origin) || (formy !== null && event.origin === formy)) return
    event.stopImmediatePropagation()
  }, true)
}

export async function connectToHost(timeoutMs = 15000): Promise<FireberryUser> {
  if (client && user) return user
  if (!hostIsFireberry()) throw new HostError('not_framed')

  installMessageGuard()
  const sdk: Sdk = new FireberryClientSDK<Record<string, unknown>>()
  await withTimeout(sdk.initializeContext(), timeoutMs, 'host_timeout')
  const context = sdk.context
  const contextUser = context?.user

  if (!contextUser?.id || !contextUser.organizationId) throw new HostError('no_context')

  client = sdk
  user = {
    id: String(contextUser.id).toLowerCase(),
    fullName: String(contextUser.fullName ?? ''),
    organizationId: String(contextUser.organizationId).toLowerCase(),
    permissions: (contextUser.permissions as unknown as FireberryUser['permissions']) ?? { objects: {}, features: {} },
  }
  contextRecord = {
    id: context?.record?.id ? String(context.record.id).toLowerCase() : null,
    type: typeof context?.record?.type === 'number' ? context.record.type : null,
  }
  dropUnscopedMetaCache()

  return user
}

export class HostError extends Error {
  constructor(public readonly code: 'not_framed' | 'no_context' | 'host_timeout' | 'request_failed' | 'sample_only') {
    super(code)
  }
}

function sdk(): Sdk {
  if (!client) throw new HostError('no_context')
  return client
}

export function currentUser(): FireberryUser | null {
  return user
}

/** The record a record component sits on (the side panel has none). */
export function contextRecordRef(): { id: string | null; type: number | null } {
  return contextRecord
}

export function canUpdate(objectType: number): boolean {
  return Boolean(user?.permissions.objects?.[objectType]?.update)
}

export async function navigation(): Promise<NavigationState> {
  const nav = await sdk().system.navigation.get()
  return toNavigation(nav)
}

export function toNavigation(nav: { type?: string; path?: string; objectType?: number | null } | null | undefined): NavigationState {
  const record = parseRecordPath(nav?.path)
  if (nav?.type === 'RECORD' && record) return { kind: 'record', objectType: record.type, recordId: record.id }
  if (nav?.type === 'VIEW') return { kind: 'view', objectType: nav.objectType ?? null, recordId: null }
  return { kind: 'other', objectType: null, recordId: null }
}

export function onNavigation(listener: (state: NavigationState) => void): () => void {
  const handler = (data: unknown) => listener(toNavigation(data as Parameters<typeof toNavigation>[0]))
  sdk().system.on('navigation', handler)
  return () => sdk().system.off('navigation', handler)
}

export function onSideMenuState(listener: (open: boolean) => void): () => void {
  const handler = (data: { isOpen: boolean }) => listener(Boolean(data?.isOpen))
  sdk().system.on('side-menu-state', handler)
  return () => sdk().system.off('side-menu-state', handler)
}

/** Rows from a v3 query; the SDK has answered both `data: […]` and `data: { data: […] }`. */
async function queryV3(payload: Record<string, unknown>): Promise<Record<string, unknown>[]> {
  const response = await sdk().api.v3.query(payload as never)
  if (!response?.success) throw new HostError('request_failed')
  const data = (response as unknown as { data: unknown }).data
  if (Array.isArray(data)) return data as Record<string, unknown>[]
  const nested = (data as { data?: unknown } | null)?.data
  return Array.isArray(nested) ? (nested as Record<string, unknown>[]) : []
}

/** The signed-in Fireberry user's own email (the SDK context has none). */
export async function currentUserProfile(): Promise<{ email: string | null; fullName: string; mobile: string | null }> {
  const me = user
  if (!me) throw new HostError('no_context')
  const rows = await queryV3({
    objectType: 9,
    fields: [{ name: 'fullname' }, { name: 'emailaddress1' }, { name: 'username' }, { name: 'telephone2' }],
    filter: [{ type: 'AND', conditions: [{ fieldName: 'crmuserid', operator: 'eq', value: me.id }] }],
    pageSize: 1,
  })
  const row = rows[0] ?? {}
  const email = [row.emailaddress1, row.username].find((value) => typeof value === 'string' && /.+@.+\..+/.test(value))

  return {
    email: typeof email === 'string' ? email.trim().toLowerCase() : null,
    fullName: typeof row.fullname === 'string' && row.fullname.trim() ? row.fullname.trim() : me.fullName,
    mobile: typeof row.telephone2 === 'string' ? row.telephone2 : null,
  }
}

/** One record, the requested fields only; lookup traversal allowed ("accountid_telephone1"). */
export async function readRecord(objectType: number, recordId: string, fields: string[]): Promise<Record<string, unknown> | null> {
  const info = objectInfo(objectType)
  if (!info) return null
  const names = Array.from(new Set([info.nameField, ...fields]))
  const rows = await queryV3({
    objectType,
    fields: names.map((name) => ({ name })),
    filter: [{ type: 'AND', conditions: [{ fieldName: info.primaryKey, operator: 'eq', value: recordId }] }],
    pageSize: 1,
  })
  return rows[0] ?? null
}

/** Search records by name. User input is escaped: "[" is a LIKE wildcard in Fireberry queries. */
export async function searchRecords(objectType: number, text: string, limit = 8): Promise<{ id: string; name: string }[]> {
  const info = objectInfo(objectType)
  if (!info || text.trim() === '') return []
  const rows = await queryV3({
    objectType,
    fields: [{ name: info.nameField }, { name: info.primaryKey }],
    filter: [{ type: 'AND', conditions: [{ fieldName: info.nameField, operator: 'start-with', value: escapeLike(text.trim()) }] }],
    pageSize: limit,
  })
  return rows
    .map((row) => ({ id: String(row[info.primaryKey] ?? row._id ?? '').toLowerCase(), name: String(row[info.nameField] ?? '') }))
    .filter((row) => row.id !== '')
}

/** "[", "%" and "_" match literally in a Fireberry LIKE. */
export function escapeLike(text: string): string {
  return text.replace(/[[%_]/g, (char) => `[${char}]`)
}

const META_TTL_MS = 24 * 60 * 60 * 1000

/** Every field name an object has, free (Fireberry answers from its own cache). */
export async function fieldNames(objectType: number): Promise<string[]> {
  return ((await sdk().api.metadata.getFields(objectType)) as unknown[]).map((name) => String(name))
}

/**
 * Field metadata for an object, from cache when fresh. Field names come from
 * the SDK at no cost (`getFields` is answered from Fireberry's own cache);
 * types, labels and options cost one call per field, so only the fields a
 * template needs are asked for, and the answer is kept for a day in this
 * component's storage and the organization's app storage.
 */
export async function fieldsMeta(objectType: number, names: string[]): Promise<FieldMeta[]> {
  const wanted = Array.from(new Set(names))
  // Per organization and person: another organization's fields (or what
  // another user may see) never answer for this one.
  const me = user
  if (!me) throw new HostError('no_context')
  const cacheKey = `formy:meta:${me.organizationId}:${me.id}:${objectType}`
  const cached = readCache<Record<string, FieldMeta>>(cacheKey)
  const known: Record<string, FieldMeta> = cached ?? {}
  const existing = new Set(((await sdk().api.metadata.getFields(objectType)) as unknown[]).map((name) => String(name)))
  const missing = wanted.filter((name) => existing.has(name) && !known[name])

  // Six at a time: each answer is a separate trip through Fireberry.
  const fetched: (FieldMeta | null)[] = []
  for (let start = 0; start < missing.length; start += 6) {
    const batch = await Promise.all(missing.slice(start, start + 6).map(async (name) => {
      try {
        const field = await sdk().api.metadata.getField(objectType, name) as unknown as FieldMeta
        return field?.name ? field : null
      } catch {
        return null
      }
    }))
    fetched.push(...batch)
  }
  for (const field of fetched) if (field) known[field.name] = field
  if (missing.length > 0) writeCache(cacheKey, known)

  return wanted.filter((name) => existing.has(name) && known[name]).map((name) => known[name] as FieldMeta)
}

/** Older builds kept field metadata as "formy:meta:<objectType>", for whoever came next. */
function dropUnscopedMetaCache(): void {
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index)
      if (key && /^formy:meta:\d+$/.test(key)) localStorage.removeItem(key)
    }
  } catch {
    // Storage blocked: nothing was kept.
  }
}

function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { at: number; value: T }
    return Date.now() - parsed.at < META_TTL_MS ? parsed.value : null
  } catch {
    return null
  }
}

function writeCache(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), value }))
  } catch {
    // Storage full or blocked: the next read just asks Fireberry again.
  }
}

/**
 * Development builds write only to records whose name ends with "(דוגמה)"
 * (see SAMPLE_ONLY). The name is read from Fireberry at the moment of
 * writing, for the record actually written, never taken from the caller:
 * the row read back must be that very record, and a record that cannot be
 * read, or of a kind Formy does not know, is refused.
 */
async function assertSampleRecord(objectType: number | null | undefined, recordId: string | null | undefined): Promise<void> {
  if (!SAMPLE_ONLY) return
  const info = objectInfo(objectType)
  if (!info || !recordId) throw new HostError('sample_only')
  let row: Record<string, unknown> | null = null
  try {
    row = await readRecord(info.type, recordId, [info.primaryKey])
  } catch {
    row = null
  }
  const id = String(row?.[info.primaryKey] ?? '').toLowerCase()
  const name = String(row?.[info.nameField] ?? '').trim()
  if (id !== recordId.toLowerCase() || !name.endsWith(SAMPLE_MARK)) throw new HostError('sample_only')
}

/**
 * Write to a card as the signed-in user, with their Fireberry permissions.
 * In development builds only records marked "(דוגמה)" may change.
 */
export async function updateRecord(objectType: number, recordId: string, payload: Record<string, unknown>): Promise<void> {
  await assertSampleRecord(objectType, recordId)
  const response = await sdk().api.update(objectType, recordId, payload)
  if (!response?.success) throw new HostError('request_failed')
}

/** Attach a file to the card this record component sits on (record components only). */
export async function uploadToRecord(file: File): Promise<string | null> {
  const storage = sdk().context?.record?.storage
  if (!storage) throw new HostError('no_context')
  await assertSampleRecord(contextRecord.type, contextRecord.id)
  const result = await storage.uploadFile(file)
  return result?.id ? String(result.id) : null
}

/**
 * Whether a development build may write to this record at all. Formy adds
 * the timeline note over REST (Fireberry's SDK refuses to create one), so a
 * component asks this before letting it: the same "(דוגמה)" guard as every
 * write here. Production builds always may.
 */
export async function mayWriteTo(objectType: number | null | undefined, recordId: string | null | undefined): Promise<boolean> {
  try {
    await assertSampleRecord(objectType, recordId)
    return true
  } catch {
    return false
  }
}

export async function goToRecord(objectType: number, recordId: string): Promise<void> {
  await sdk().system.navigation.goToRecord(objectType, recordId)
}

/** Only ever in answer to something the person just did — never on load. */
export async function toast(content: string, type: 'success' | 'info' | 'warning' | 'error' = 'success'): Promise<void> {
  try {
    await sdk().system.toast.show({ content, toastType: type, placement: 'bottom-start', autoDismissTimeout: 4000 })
  } catch {
    // A toast is a courtesy; the panel already shows the outcome.
  }
}

export async function badge(count: number): Promise<void> {
  try {
    if (count > 0) await sdk().system.badge.show({ number: count, badgeType: 'info' })
    else await sdk().system.badge.hide()
  } catch {
    // Not every host version has badges.
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, code: 'host_timeout'): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new HostError(code)), ms)
    promise.then((value) => {
      window.clearTimeout(timer)
      resolve(value)
    }, (error: unknown) => {
      window.clearTimeout(timer)
      reject(error)
    })
  })
}
