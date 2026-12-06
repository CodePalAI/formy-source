import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError } from '../core/api'
import { fieldsToRead, toSnapshot, type CardSnapshot } from '../core/card'
import { objectInfo } from '../core/objects'
import { fieldsMeta, HostError, readRecord, type FieldMeta } from '../core/sdk'
import type { Entitlement, RequestItem, Template } from '../core/types'

/*
 * One card: what Fireberry holds for it (read once per open, only the
 * fields the templates need) and what Formy holds (the requests sent from
 * it), refreshed while something is on its way back.
 */

export interface CardData {
  snapshot: CardSnapshot | null
  requests: RequestItem[]
  entitlement: Entitlement | null
  loading: boolean
  cardError: 'fireberry' | null
  requestsError: string | null
  reloadCard: () => Promise<CardSnapshot | null>
  reloadRequests: () => Promise<RequestItem[] | null>
  addRequest: (item: RequestItem) => void
  replaceRequest: (item: RequestItem) => void
  setEntitlement: (entitlement: Entitlement) => void
}

const IN_FLIGHT: RequestItem['status'][] = ['created', 'sent', 'opened']

export function isInFlight(item: RequestItem): boolean {
  if (IN_FLIGHT.includes(item.status)) return true
  const ret = item.return
  return item.status === 'completed' && ret !== null && ['pending', 'claimed'].includes(ret.status)
}

export function useCard({ objectType, recordId, templates, connected, active }: {
  objectType: number
  recordId: string
  templates: Template[]
  connected: boolean
  active: boolean
}): CardData {
  const info = objectInfo(objectType)
  // The templates array changes identity whenever one is re-checked; the
  // card is read again only when the set of fields it needs changes.
  const fieldsKey = useMemo(() => fieldsToRead(objectType, templates).join(','), [objectType, templates])
  const fields = useMemo(() => (fieldsKey ? fieldsKey.split(',') : []), [fieldsKey])
  const cardKey = `${objectType}:${recordId}`
  const [snapshot, setSnapshot] = useState<CardSnapshot | null>(null)
  const [requests, setRequests] = useState<RequestItem[]>([])
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null)
  const [cardLoaded, setCardLoaded] = useState(false)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [cardError, setCardError] = useState<'fireberry' | null>(null)
  const [requestsError, setRequestsError] = useState<string | null>(null)
  const lastChange = useRef(0)

  const reloadCard = useCallback(async () => {
    if (!info) return null
    try {
      const row = await readRecord(objectType, recordId, fields)
      const next = toSnapshot(objectType, recordId, info.nameField, fields, row)
      setSnapshot(next)
      setCardError(null)
      return next
    } catch (error) {
      setCardError('fireberry')
      if (!(error instanceof HostError)) throw error
      return null
    } finally {
      setCardLoaded(true)
    }
  }, [info, objectType, recordId, fields])

  const reloadRequests = useCallback(async () => {
    if (!connected) return null
    try {
      const result = await api.record(objectType, recordId)
      setRequests((previous) => {
        if (signature(previous) !== signature(result.requests)) lastChange.current = Date.now()
        return result.requests
      })
      setEntitlement(result.entitlement)
      setRequestsError(null)
      return result.requests
    } catch (error) {
      setRequestsError(error instanceof ApiError ? error.message : 'לא הצלחנו לטעון את הבקשות מ-Formy.')
      return null
    } finally {
      setLoadedKey(cardKey)
    }
  }, [connected, objectType, recordId, cardKey])

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(() => (cancelled ? null : reloadCard())).catch(() => undefined)
    return () => { cancelled = true }
  }, [reloadCard])

  useEffect(() => {
    if (!connected) return
    let cancelled = false
    void Promise.resolve().then(() => (cancelled ? null : reloadRequests()))
    return () => { cancelled = true }
  }, [connected, reloadRequests])

  // While something is on its way back: every 8 seconds for two minutes
  // after the last change, then every 20, and only while the panel is open.
  const inFlight = requests.some(isInFlight)
  useEffect(() => {
    if (!connected || !active || !inFlight) return
    let timer: number
    const tick = () => {
      const quiet = lastChange.current !== 0 && Date.now() - lastChange.current > 120_000
      timer = window.setTimeout(() => {
        if (document.visibilityState === 'visible') void reloadRequests().finally(tick)
        else tick()
      }, quiet ? 20_000 : 8_000)
    }
    tick()
    return () => window.clearTimeout(timer)
  }, [connected, active, inFlight, reloadRequests])

  // Back to the panel after a while: one fresh look.
  useEffect(() => {
    if (!connected || !active) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reloadRequests()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [connected, active, reloadRequests])

  const addRequest = useCallback((item: RequestItem) => {
    lastChange.current = Date.now()
    setRequests((list) => [item, ...list.filter((existing) => existing.id !== item.id)])
  }, [])

  const replaceRequest = useCallback((item: RequestItem) => {
    lastChange.current = Date.now()
    setRequests((list) => list.map((existing) => (existing.id === item.id ? item : existing)))
  }, [])

  return {
    snapshot,
    requests: connected ? requests : [],
    entitlement,
    loading: !cardLoaded || (connected && loadedKey !== cardKey),
    cardError,
    requestsError,
    reloadCard,
    reloadRequests,
    addRequest,
    replaceRequest,
    setEntitlement,
  }
}

function signature(list: RequestItem[]): string {
  return list.map((item) => `${item.id}:${item.status}:${item.return?.status ?? ''}:${item.return?.open_conflicts ?? ''}`).join('|')
}

/*
 * A template's mapping, checked against this organization's live field
 * list the first time it is used here (and weekly after): field names and
 * types come from Fireberry's metadata, and Formy keeps the resolved
 * mapping. Only the fields a template names are asked about.
 */
const checkedThisSession = new Set<number>()
const CHECK_EVERY_MS = 7 * 24 * 60 * 60 * 1000

export function needsCheck(template: Template): boolean {
  if (template.id <= 0 || checkedThisSession.has(template.id)) return false
  if (template.mapping_health === 'unknown' || !template.checked_at) return true
  return Date.now() - new Date(template.checked_at).getTime() > CHECK_EVERY_MS
}

export async function checkTemplate(template: Template): Promise<Template | null> {
  checkedThisSession.add(template.id)
  const byObject = new Map<number, Set<string>>()
  for (const entry of template.mapping?.entries ?? []) {
    const object = entry.target === 'account' ? 1 : template.object_type
    const names = byObject.get(object) ?? new Set<string>()
    for (const candidate of entry.candidates ?? [{ name: entry.fb_field }]) if (candidate?.name) names.add(candidate.name)
    if (entry.fb_field) names.add(entry.fb_field)
    byObject.set(object, names)
  }

  const metadata: Record<number, FieldMeta[]> = {}
  for (const [object, names] of byObject) {
    metadata[object] = await fieldsMeta(object, [...names])
  }

  try {
    const result = await api.checkTemplate(template.id, metadata)
    return result.template
  } catch {
    return null
  }
}
