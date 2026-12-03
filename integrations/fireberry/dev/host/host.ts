import { FIELDS, freshRecords, USER } from './fixtures'

/*
 * Answers the Fireberry SDK's postMessage protocol for a framed component:
 * context, navigation, v3 queries, metadata, updates, record files, toasts
 * and badges. Mirrors what the live host was seen to answer
 * (docs/fireberry/platform-facts.md), including picklist labels under the
 * field name without "code" and lookup traversal ("accountid_telephone1"),
 * and refusing to create a timeline note (Formy adds notes over REST).
 */

const PORTS = { side: 5181, record: 5182, global: 5183 } as const
type Surface = keyof typeof PORTS

let records = freshRecords()
let current = (document.getElementById('record') as HTMLSelectElement).value
let surface: Surface = 'side'
let open = false
let frame: HTMLIFrameElement | null = null

const recordSelect = document.getElementById('record') as HTMLSelectElement
const surfaceSelect = document.getElementById('surface') as HTMLSelectElement
const permissionSelect = document.getElementById('permission') as HTMLSelectElement
const params = new URLSearchParams(location.search)

if (params.get('record')) recordSelect.value = params.get('record') ?? recordSelect.value
if (params.get('surface')) surfaceSelect.value = params.get('surface') ?? 'side'
if (params.get('permission')) permissionSelect.value = params.get('permission') ?? 'full'
current = recordSelect.value
surface = surfaceSelect.value as Surface
open = params.get('open') !== '0'

function permissions() {
  const update = permissionSelect.value === 'full'
  const crud = { create: update, read: true, update, delete: update }
  return { objects: { 1: crud, 4: crud, 2: crud, 9: { create: false, read: true, update: false, delete: false } }, features: {} }
}

function navigationState() {
  const [kind, key] = current.split(':')
  const record = records[current]
  if ((kind === 'account' || kind === 'opportunity') && record) {
    return { type: 'RECORD', path: `/app/record/${record.objectType}/${record.id}`, objectType: record.objectType }
  }
  if (kind === 'view') return { type: 'VIEW', path: '/app/views/1', objectType: 1 }
  return { type: 'SETTINGS', path: `/app/settings/${key}`, objectType: null }
}

function frameOrigin() {
  return `http://localhost:${PORTS[surface]}`
}

function send(message: Record<string, unknown>) {
  frame?.contentWindow?.postMessage(message, frameOrigin())
}

function respond(requestId: string, body: Record<string, unknown>) {
  send({ type: 'RESPONSE', requestId, success: true, ...body })
}

function emit(event: string, data: unknown) {
  send({ type: 'EVENT', event, data })
}

function findRecord(objectType: number, id: string) {
  return Object.values(records).find((r) => r.objectType === objectType && r.id === id.toLowerCase()) ?? null
}

function project(objectType: number, row: Record<string, unknown>, names: string[]) {
  const out: Record<string, unknown> = {}
  for (const name of names) {
    if (name.startsWith('accountid_')) {
      const account = findRecord(1, String(row.accountid ?? ''))
      out[name] = account ? account.row[name.slice('accountid_'.length)] ?? null : null
      continue
    }
    out[name] = row[name] ?? null
    if (name.endsWith('code') && `${name.slice(0, -4)}` in row) out[name.slice(0, -4)] = row[name.slice(0, -4)]
    if (name === 'accountid' && objectType === 4) {
      out.accountname = findRecord(1, String(row.accountid ?? ''))?.row.accountname ?? null
    }
  }
  return out
}

function queryV3(message: Record<string, unknown>) {
  const objectType = Number(message.objectType)
  const fields = ((message.fields as { name: string }[]) ?? []).map((f) => f.name)
  const conditions = ((message.filter as { conditions: { fieldName: string; operator: string; value: string }[] }[]) ?? [])
    .flatMap((group) => group.conditions)
  if (objectType === 9) {
    return [{ fullname: USER.fullName, emailaddress1: USER.email, username: USER.email, telephone2: null, _id: USER.id.toUpperCase() }]
  }
  const rows = Object.values(records).filter((r) => r.objectType === objectType).filter((r) => conditions.every((condition) => {
    const value = String(r.row[condition.fieldName] ?? '').toLowerCase()
    const wanted = String(condition.value ?? '').toLowerCase()
    if (condition.operator === 'eq') return value === wanted
    if (condition.operator === 'start-with') return value.startsWith(wanted.replace(/\[(.)\]/g, '$1'))
    return true
  }))
  return rows.map((r) => ({ ...project(objectType, r.row, fields), _id: r.id.toUpperCase() }))
}

function toast(content: string, kind: string) {
  const node = document.createElement('div')
  node.className = 'toast'
  node.textContent = content
  node.dataset.kind = kind
  document.getElementById('toasts')?.appendChild(node)
  window.setTimeout(() => node.remove(), 4000)
}

function log(line: string) {
  const node = document.getElementById('log')
  if (node) node.textContent = `${line}\n${node.textContent ?? ''}`.slice(0, 4000)
}

window.addEventListener('message', (event) => {
  if (!frame || event.source !== frame.contentWindow) return
  const message = event.data as Record<string, unknown>
  const requestId = String(message.requestId ?? '')

  if (message.type === 'REQUEST_CONTEXT') {
    const record = surface === 'record' && (current.startsWith('account') || current.startsWith('opportunity')) ? records[current] : null
    respond(requestId, {
      data: {
        recordId: record?.id.toUpperCase() ?? null,
        objectType: record?.objectType ?? null,
        userInfo: { fullName: USER.fullName, id: USER.id.toUpperCase(), organizationId: USER.organizationId.toUpperCase(), license: null },
        permissions: permissions(),
      },
    })
    return
  }
  if (message.type !== 'REQUEST') return

  const action = String(message.action)
  log(`${action} ${JSON.stringify(message).slice(0, 160)}`)
  switch (action) {
    case 'GET_NAVIGATION':
      respond(requestId, { data: { navigation: navigationState() } })
      break
    case 'QUERY_V3':
      window.setTimeout(() => respond(requestId, { data: { data: queryV3(message), success: true } }), 120)
      break
    case 'GET_METADATA_FIELDS':
      respond(requestId, { data: { fields: (FIELDS[Number(message.objectType)] ?? []).map((f) => f.name) } })
      break
    case 'GET_METADATA_FIELD':
      respond(requestId, { data: { field: (FIELDS[Number(message.objectType)] ?? []).find((f) => f.name === message.fieldName) ?? null } })
      break
    case 'UPDATE': {
      const record = findRecord(Number(message.objectType), String(message.recordId))
      if (!record || permissionSelect.value !== 'full') {
        send({ type: 'RESPONSE', requestId, success: false, error: { status: 403, data: { Message: 'אין הרשאה' } } })
        break
      }
      const { type: _t, action: _a, objectType: _o, recordId: _r, requestId: _q, ...fields } = message
      Object.assign(record.row, fields)
      if ('isvalidforemailcode' in fields) record.row.isvalidforemail = fields.isvalidforemailcode === 1 ? 'כן' : 'לא'
      respond(requestId, { data: record.row })
      renderPage()
      break
    }
    case 'CREATE':
      // The live CRM refused `api.create('note', …)` from the side panel (2026-10-29).
      send({ type: 'RESPONSE', requestId, success: false, error: { status: 400, data: { Message: 'לא נתמך' } } })
      break
    case 'UPLOAD_RECORD_FILE':
      respond(requestId, { data: { id: crypto.randomUUID(), name: (message.file as File | undefined)?.name ?? 'file.pdf' } })
      toast(`קובץ נוסף לכרטיס: ${(message.file as File | undefined)?.name ?? ''}`, 'info')
      break
    case 'SHOW_TOAST':
      toast(String(message.content ?? ''), String(message.toastType ?? 'info'))
      respond(requestId, {})
      break
    case 'SHOW_BADGE': {
      const badge = document.getElementById('badge') as HTMLElement
      badge.hidden = false
      badge.textContent = String(message.number ?? '')
      respond(requestId, {})
      break
    }
    case 'HIDE_BADGE':
      ;(document.getElementById('badge') as HTMLElement).hidden = true
      respond(requestId, {})
      break
    case 'GO_TO_RECORD': {
      const entry = Object.entries(records).find(([, r]) => r.objectType === Number(message.objectType) && r.id === String(message.recordId).toLowerCase())
      if (entry) {
        current = entry[0]
        recordSelect.value = current
        renderPage()
        emit('navigation', navigationState())
      }
      respond(requestId, {})
      break
    }
    default:
      respond(requestId, {})
  }
})

function renderPage() {
  const page = document.getElementById('page') as HTMLElement
  const record = records[current]
  if (surface === 'global') {
    page.innerHTML = ''
    const iframe = document.createElement('iframe')
    iframe.id = 'global-frame'
    iframe.src = `${frameOrigin()}/`
    iframe.title = 'Formy'
    page.appendChild(iframe)
    frame = iframe
    return
  }
  const rows = record ? Object.entries(record.row).filter(([k]) => !k.endsWith('id') || k === 'idnumber') : []
  page.innerHTML = record
    ? `<div class="card"><h2>${String(record.row.accountname ?? record.row.name)}</h2><dl class="fields">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v ?? '—'}</dd>`).join('')}</dl></div>`
    : '<div class="card"><h2>אין כרטיס פתוח</h2></div>'
  if (surface === 'record' && record) {
    const iframe = document.createElement('iframe')
    iframe.id = 'record-frame'
    iframe.src = `${frameOrigin()}/`
    iframe.title = 'Formy'
    page.prepend(iframe)
    frame = iframe
  }
  page.insertAdjacentHTML('beforeend', '<div class="card"><div class="log" id="log"></div></div>')
}

function mountSide() {
  const panel = document.getElementById('panel') as HTMLIFrameElement
  panel.src = `${frameOrigin()}/`
  panel.classList.toggle('open', open)
  frame = panel
}

function applySurface() {
  const panel = document.getElementById('panel') as HTMLIFrameElement
  if (surface === 'side') {
    mountSide()
  } else {
    panel.removeAttribute('src')
    panel.classList.remove('open')
  }
  renderPage()
}

document.getElementById('toggle')?.addEventListener('click', () => {
  if (surface !== 'side') return
  open = !open
  ;(document.getElementById('panel') as HTMLIFrameElement).classList.toggle('open', open)
  emit('side-menu-state', { isOpen: open })
})

recordSelect.addEventListener('change', () => {
  current = recordSelect.value
  if (surface === 'record') renderPage()
  else {
    renderPage()
    emit('navigation', navigationState())
  }
})

surfaceSelect.addEventListener('change', () => {
  surface = surfaceSelect.value as Surface
  applySurface()
})

permissionSelect.addEventListener('change', () => applySurface())

document.getElementById('reset')?.addEventListener('click', () => {
  records = freshRecords()
  applySurface()
})

applySurface()
