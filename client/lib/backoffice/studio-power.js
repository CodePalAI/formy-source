/**
 * Document Studio's power switch, read for its admin page
 * (`GET /admin/studio-power`). Pure: the page and its tests share it.
 *
 * Sizes come in ECS units (1024 CPU units = 1 vCPU, memory in MiB); counts
 * are null until the controller has looked at the services once.
 */

/** The switch's positions, in the order the server lists them when it does not. */
export const STUDIO_POWER_MODES = ['fixed', 'off', 'auto', 'always_on']

/** The every-minute controller is late after three minutes without a beat. */
export const HEARTBEAT_STALE_MS = 3 * 60 * 1000

const REASONS = new Set(['fixed', 'fixed_holding', 'baseline', 'busy', 'load', 'cooling_down', 'sleeping', 'asleep'])
const ENGINE_STATES = new Set(['ready', 'starting', 'asleep'])

/** The modes to offer: the server's list when it sends one, known positions only. */
export function powerModes(status) {
  const listed = Array.isArray(status?.modes) ? status.modes.filter(mode => STUDIO_POWER_MODES.includes(mode)) : []
  return listed.length ? listed : STUDIO_POWER_MODES
}

function trimmed(value) {
  return Number(value.toFixed(2)).toString()
}

/** One task's size as `{ vcpu, gb }` strings ("0.5", "2"), or null when unknown. */
export function taskSize(group) {
  const cpu = Number(group?.cpu)
  const memory = Number(group?.memory)
  if (!(cpu > 0) || !(memory > 0)) return null
  return { vcpu: trimmed(cpu / 1024), gb: trimmed(memory / 1024) }
}

/** A task count for display: the number, or null when not observed yet. */
export function taskCount(value) {
  return value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value)
}

/** Whether the controller's heartbeat is missing or late while the switch manages anything. */
export function heartbeatStale(status, now = Date.now()) {
  if (!status?.configured) return false
  const at = status.heartbeat_at ? Date.parse(status.heartbeat_at) : Number.NaN
  return !Number.isFinite(at) || now - at > HEARTBEAT_STALE_MS
}

/** The i18n key for a decision's reason, or null for one this page does not know. */
export function reasonKey(reason) {
  return REASONS.has(reason) ? `admin.backoffice.studio_power.reasons.${reason}` : null
}

/** The i18n key for one of a mode's strings (`label`, `hint`), or null for a mode this page does not know. */
export function modeKey(mode, part) {
  return STUDIO_POWER_MODES.includes(mode) ? `admin.backoffice.studio_power.modes.${mode}.${part}` : null
}

/** The i18n key for the engine's state, `unmanaged` when the switch does not manage it. */
export function engineStateKey(state) {
  return `admin.backoffice.studio_power.engine_states.${ENGINE_STATES.has(state) ? state : 'unmanaged'}`
}

/** The badge colour for the engine's state. */
export function engineStateColor(state) {
  if (state === 'ready') return 'success'
  if (state === 'starting') return 'warning'
  return 'neutral'
}

/**
 * Who asked for a change: `{ key, detail }`, where `detail` is the job,
 * endpoint or command named after the colon (`queued:ApplyStudioRunItem`).
 * An unknown source keeps its raw text as the detail.
 */
export function changeSource(source) {
  if (typeof source !== 'string' || source === '') return null
  const [kind, ...rest] = source.split(':')
  const detail = rest.join(':') || null
  if (source === 'studio:open') return { key: 'admin.backoffice.studio_power.sources.studio_open', detail: null }
  if (['controller', 'admin', 'run'].includes(kind) && !detail) return { key: `admin.backoffice.studio_power.sources.${kind}`, detail: null }
  if (['queued', 'job', 'engine', 'cli'].includes(kind) && detail) return { key: `admin.backoffice.studio_power.sources.${kind}`, detail }
  return { key: 'admin.backoffice.studio_power.sources.other', detail: source }
}

/**
 * Business days as short weekday names in the reader's locale, from Carbon's
 * `dayOfWeek` (0 = Sunday), Sunday first as in Israel.
 */
export function businessDays(days, locale = 'he') {
  if (!Array.isArray(days)) return []
  const format = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
  return [...new Set(days.map(Number))]
    .filter(day => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((a, b) => a - b)
    // 2024-01-07 was a Sunday.
    .map(day => format.format(new Date(Date.UTC(2024, 0, 7 + day))))
}

/** A monthly estimate in US dollars, whole, or null when the server sent none. */
export function monthlyEstimate(status, mode, locale = 'he') {
  const raw = status?.estimates_usd_month?.[mode]
  const value = raw === null || raw === undefined || raw === '' ? Number.NaN : Number(raw)
  if (!Number.isFinite(value)) return null
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value)
}

/** A change's `from` or `to` as display counts, a dash for one not known. */
export function capacityPair(counts) {
  const engines = taskCount(counts?.engines)
  const workers = taskCount(counts?.workers)
  return { engines: engines ?? '—', workers: workers ?? '—' }
}
