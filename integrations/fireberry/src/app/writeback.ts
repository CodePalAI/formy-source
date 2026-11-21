import { api, ApiError } from '../core/api'
import { decide } from '../core/diff'
import { HostError, mayWriteTo, readRecord, updateRecord, uploadToRecord } from '../core/sdk'
import type { RequestItem, ReturnField, ReturnSummary } from '../core/types'

/*
 * Writing a returned form into the card, from the browser, as the person
 * looking at it — with their own Fireberry permissions, never the
 * organization's token:
 *  1. claim the return for a minute, so a second open panel, the record
 *     component or a colleague never writes the same answers twice;
 *  2. read the card fresh, once per record;
 *  3. fill only fields that are empty; a field that already says something
 *     else waits for a person (a conflict), and one that says the same is
 *     left alone;
 *  4. in the record component only, attach the signed PDF;
 *  5. report what happened, so Formy is the record of it. Formy adds the
 *     timeline note itself, over REST (Fireberry's SDK refuses to create
 *     one), and answers whether it did.
 */

export interface ApplyContext {
  canUpdate: (objectType: number) => boolean
  /** Only the record component can attach files to the card it sits on. */
  canAttachFiles: boolean
}

export type ApplyOutcome =
  | { kind: 'applied'; summary: ReturnSummary }
  | { kind: 'no_permission' }
  | { kind: 'busy' }
  | { kind: 'failed'; message: string }

export function pendingFields(summary: ReturnSummary): ReturnField[] {
  return summary.fields.filter((field) => field.action === 'pending')
}

export function needsPermission(summary: ReturnSummary, canUpdate: (objectType: number) => boolean): boolean {
  return pendingFields(summary).some((field) => !canUpdate(field.object_type))
}

export async function applyInApp(item: RequestItem, ctx: ApplyContext): Promise<ApplyOutcome> {
  const summary = item.return
  if (!summary || summary.status !== 'pending') return { kind: 'busy' }
  if (needsPermission(summary, ctx.canUpdate)) return { kind: 'no_permission' }

  let claim
  try {
    claim = await api.claim(summary.id)
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return { kind: 'busy' }
    return { kind: 'failed', message: error instanceof ApiError ? error.message : 'לא הצלחנו להתחיל לעדכן את הכרטיס.' }
  }

  const fields = pendingFields(claim.return)
  const reports: { target: string; fb_field: string; action: string; old: string | null }[] = []
  const groups = new Map<string, ReturnField[]>()
  for (const field of fields) {
    if (!field.record_id) {
      reports.push({ target: field.target, fb_field: field.fb_field, action: 'failed', old: null })
      continue
    }
    const key = `${field.object_type}:${field.record_id}`
    groups.set(key, [...(groups.get(key) ?? []), field])
  }

  // The customer's card behind a deal is written only if the deal still
  // points to it, whatever the send said it was.
  let dealAccount: string | null | undefined
  const accountOfDeal = async (): Promise<string | null> => {
    if (dealAccount !== undefined) return dealAccount
    const self = item.record
    if (!self.object_type || !self.record_id) return (dealAccount = null)
    try {
      const row = await readRecord(self.object_type, self.record_id, ['accountid'])
      dealAccount = typeof row?.accountid === 'string' ? row.accountid.toLowerCase() : null
    } catch {
      dealAccount = null
    }
    return dealAccount
  }

  for (const [, group] of groups) {
    const first = group[0]
    if (!first?.record_id) continue
    const objectType = first.object_type
    const recordId = first.record_id

    if (first.target === 'account' && (await accountOfDeal()) !== recordId.toLowerCase()) {
      for (const field of group) reports.push({ target: field.target, fb_field: field.fb_field, action: 'failed', old: null })
      continue
    }

    let row: Record<string, unknown> | null = null
    try {
      row = await readRecord(objectType, recordId, group.map((field) => field.fb_field))
    } catch {
      row = null
    }
    if (!row) {
      for (const field of group) reports.push({ target: field.target, fb_field: field.fb_field, action: 'failed', old: null })
      continue
    }

    const updates: Record<string, unknown> = {}
    const decided: { field: ReturnField; action: 'filled' | 'same' | 'conflict'; old: string | null }[] = []
    for (const field of group) {
      const current = row[field.fb_field]
      const action = decide(field.fb_type, current, field.value)
      decided.push({ field, action, old: current === null || current === undefined ? null : String(current) })
      if (action === 'filled') updates[field.fb_field] = field.value
    }

    let writeFailed = false
    if (Object.keys(updates).length > 0) {
      try {
        await updateRecord(objectType, recordId, updates)
      } catch {
        writeFailed = true
      }
    }

    for (const { field, action, old } of decided) {
      reports.push({
        target: field.target,
        fb_field: field.fb_field,
        action: action === 'filled' && writeFailed ? 'failed' : action,
        old,
      })
    }
  }

  const body: Record<string, unknown> = { claim: claim.claim, fields: reports }
  const self = claim.return.fields.find((field) => field.target === 'self') ?? item.record
  const selfType = 'object_type' in self ? self.object_type : null
  const selfId = 'record_id' in self ? self.record_id : null

  // A development build lets Formy add the note only to a card it may
  // write to itself; otherwise Formy decides, and says whether it added one.
  if (summary.note_status === 'pending' && !(await mayWriteTo(selfType, selfId))) {
    body.note = { status: 'skipped' }
  }

  if (ctx.canAttachFiles && summary.file_status === 'pending' && claim.file_name) {
    try {
      const blob = await api.returnFile(summary.id)
      const file = new File([blob], claim.file_name, { type: 'application/pdf' })
      const id = await uploadToRecord(file)
      body.file = { status: 'attached', id }
    } catch (error) {
      body.file = { status: error instanceof HostError && error.code === 'sample_only' ? 'skipped' : 'failed' }
    }
  }

  try {
    const result = await api.applied(summary.id, body)
    return { kind: 'applied', summary: result.return }
  } catch (error) {
    return { kind: 'failed', message: error instanceof ApiError ? error.message : 'העדכון נכתב, אבל לא הצלחנו לרשום אותו ב-Formy.' }
  }
}

/** A person's decision on one conflict. "עדכון" writes with their own permissions, then tells Formy. */
export async function decideConflict(summary: ReturnSummary, field: ReturnField, decision: 'update' | 'keep', ctx: ApplyContext): Promise<ReturnSummary> {
  if (decision === 'update') {
    if (!field.record_id || !ctx.canUpdate(field.object_type)) throw new HostError('request_failed')
    await updateRecord(field.object_type, field.record_id, { [field.fb_field]: field.value })
    const result = await api.decisions(summary.id, [{ target: field.target, fb_field: field.fb_field, decision: 'update', applied: true }])
    return result.return
  }
  const result = await api.decisions(summary.id, [{ target: field.target, fb_field: field.fb_field, decision: 'keep' }])
  return result.return
}

/** The signed document for a record component that sits on the card: attach it if it is still waiting. */
export async function attachPendingFile(summary: ReturnSummary): Promise<ReturnSummary | null> {
  if (summary.file_status !== 'pending') return null
  let claim
  try {
    claim = await api.claim(summary.id)
  } catch {
    return null
  }
  if (!claim.file_name) return null
  let file: { status: string; id?: string | null }
  try {
    const blob = await api.returnFile(summary.id)
    const id = await uploadToRecord(new File([blob], claim.file_name, { type: 'application/pdf' }))
    file = { status: 'attached', id }
  } catch (error) {
    file = { status: error instanceof HostError && error.code === 'sample_only' ? 'skipped' : 'failed' }
  }
  const result = await api.applied(summary.id, { claim: claim.claim, fields: [], file })
  return result.return
}

/**
 * A test's answers against the card as it is now — what would be filled,
 * what is already there, what differs — without writing anything.
 */
export async function previewReturn(summary: ReturnSummary): Promise<ReturnField[]> {
  const groups = new Map<string, ReturnField[]>()
  for (const field of summary.fields) {
    if (!field.record_id) continue
    const key = `${field.object_type}:${field.record_id}`
    groups.set(key, [...(groups.get(key) ?? []), field])
  }
  const result: ReturnField[] = []
  for (const [, group] of groups) {
    const first = group[0]
    if (!first?.record_id) continue
    let row: Record<string, unknown> | null = null
    try {
      row = await readRecord(first.object_type, first.record_id, group.map((field) => field.fb_field))
    } catch {
      row = null
    }
    for (const field of group) {
      const current = row ? row[field.fb_field] : null
      result.push({
        ...field,
        action: row ? decide(field.fb_type, current, field.value) : 'pending',
        old: current === null || current === undefined ? null : String(current),
      })
    }
  }
  return result
}
