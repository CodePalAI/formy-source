/** The Fireberry objects Formy works with in Milestone 1. */
export interface ObjectInfo {
  type: number
  key: 'account' | 'opportunity'
  primaryKey: string
  /** "לקוח", "עסקה" */
  label: string
  /** For a sentence: "כרטיס הלקוח", "כרטיס העסקה" */
  card: string
  nameField: string
}

export const OBJECTS: Record<number, ObjectInfo> = {
  1: { type: 1, key: 'account', primaryKey: 'accountid', label: 'לקוח', card: 'כרטיס הלקוח', nameField: 'accountname' },
  4: { type: 4, key: 'opportunity', primaryKey: 'opportunityid', label: 'עסקה', card: 'כרטיס העסקה', nameField: 'name' },
}

export const SUPPORTED_OBJECTS = [1, 4] as const

export function objectInfo(type: number | null | undefined): ObjectInfo | null {
  return type != null ? (OBJECTS[type] ?? null) : null
}

/** "/app/record/1/9b48…" → { type: 1, id: "9b48…" } */
export function parseRecordPath(path: string | null | undefined): { type: number; id: string } | null {
  const match = /\/app\/record\/(\d+)\/([0-9a-fA-F-]{36})/.exec(path ?? '')
  if (!match) return null
  return { type: Number(match[1]), id: (match[2] ?? '').toLowerCase() }
}

export const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
