import { isDeepStrictEqual } from 'node:util'
import {
  currentTotp, LiveFailure, privateJson, privateStep, requireLive, sleep,
} from '../mcp-live/support.mjs'

const revisedTitle = 'MCP native revised selected primary'
const revisedName = 'MCP native changed selected row'
const names = Object.freeze(['comma,value', 'quote"value', 'line one\r\nline two\ncaf\u00e9', ''])
const amounts = Object.freeze([0, 12.5, -2, null])
const answerKeys = Object.freeze(['name', 'private', 'secret', 'password', 'lines', 'other'])
const entryIndex = '__formy_entry_index'
const id = value => Number.isSafeInteger(value) && value > 0
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value))

function closed(value, keys) {
  return plain(value) && Reflect.ownKeys(value).length === keys.length
    && Reflect.ownKeys(value).every(key => typeof key === 'string' && keys.includes(key)
      && Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value'))
}

function sourceSelection(input) {
  requireLive(closed(input, ['backend', 'http', 'actorName', 'privateValues'])
    && input.actorName === 'primary' && input.privateValues instanceof Set,
  'native-source-options-invalid')
  const { backend, http } = input
  requireLive(plain(backend) && typeof backend.healthy === 'function'
    && backend.metadata?.frontend === true && backend.metadata.frontend_profile === 'approval-browser'
    && ['source-default', 'short-session'].includes(backend.metadata.timing_mode)
    && plain(http) && typeof http.fetch === 'function' && typeof http.close === 'function',
  'native-source-backend-invalid')
  let origin
  try { origin = new URL(backend.origin) } catch { throw new LiveFailure('native-source-origin-invalid') }
  requireLive(origin.origin === backend.origin && origin.protocol === 'https:' && origin.hostname === 'localhost'
    && !origin.username && !origin.password && Number(origin.port) > 1024,
  'native-source-origin-invalid')
  const run = typeof backend.runtimePath === 'string'
    ? backend.runtimePath.match(/\/\.e2e\/mcp-live\/([a-f0-9]{20})$/)?.[1] : undefined
  const actor = backend.actors?.primary
  const rows = backend.source_rows?.forms?.primary
  requireLive(typeof run === 'string' && plain(actor)
    && [actor.id, actor.workspace_id, actor.form_id, actor.revision].every(id)
    && actor.email === `primary-${run}@example.test`
    && typeof actor.password === 'string' && actor.password.length >= 32 && actor.password.length <= 100
    && actor.form_title === 'MCP live selected primary'
    && closed(actor.totp, ['secret', 'digits', 'seconds', 'algorithm'])
    && backend.source_rows.recipe === 'exact-byte-v1' && rows?.form_id === actor.form_id
    && Array.isArray(rows.submission_ids) && rows.submission_ids.length === 4
    && Reflect.ownKeys(rows.submission_ids).join(',') === '0,1,2,3,length'
    && rows.submission_ids.every(id) && new Set(rows.submission_ids).size === 4,
  'native-source-selection-invalid')
  const totp = Object.freeze({ ...actor.totp })
  currentTotp(totp)
  return Object.freeze({
    origin: origin.origin, run, userId: actor.id, workspaceId: actor.workspace_id, formId: actor.form_id,
    initialRevision: actor.revision, initialTitle: actor.form_title, email: actor.email,
    password: actor.password, totp, rowIds: Object.freeze([...rows.submission_ids]),
  })
}

function formShape(value, selection, schemaRequired) {
  requireLive(plain(value) && value.id === selection.formId && value.workspace_id === selection.workspaceId
    && id(value.definition_revision) && value.definition_revision >= selection.initialRevision
    && [selection.initialTitle, revisedTitle].includes(value.title),
  'native-source-form-invalid')
  if (schemaRequired) {
    const fields = value.properties
    requireLive(Array.isArray(fields) && fields.length === 6
      && fields.every(plain)
      && fields.map(field => field.id).join(',') === 'name,private,secret,password,lines,other'
      && fields.map(field => field.type).join(',') === 'text,text,text,password,repeater,repeater'
      && fields[2].secret_input === true
      && fields[4].repeater?.version === 2 && Array.isArray(fields[4].repeater.fields)
      && fields[4].repeater.fields.length === 2
      && fields[4].repeater.fields.every(plain)
      && fields[4].repeater.fields.map(field => field.id).join(',') === 'amount,hidden'
      && fields[4].repeater.fields[0].type === 'number'
      && fields[4].repeater.fields[1].type === 'text'
      && Array.isArray(fields[4].repeater.removed_fields) && fields[4].repeater.removed_fields.length === 1
      && fields[4].repeater.removed_fields[0]?.id === 'old'
      && fields[4].repeater.removed_fields[0]?.type === 'text'
      && fields[4].repeater.removed_fields[0]?.archived === true
      && fields[5].repeater?.version === 2 && Array.isArray(fields[5].repeater.fields)
      && fields[5].repeater.fields.length === 1 && fields[5].repeater.fields[0]?.id === 'amount'
      && fields[5].repeater.fields[0]?.type === 'number'
      && (fields[5].repeater.removed_fields === undefined
        || Array.isArray(fields[5].repeater.removed_fields) && fields[5].repeater.removed_fields.length === 0),
    'native-source-field-schema-invalid')
  }
  return Object.freeze({
    id: value.id, workspace_id: value.workspace_id, title: value.title, revision: value.definition_revision,
  })
}

function rowShape(value, etag, selection, index) {
  requireLive(plain(value) && value.id === selection.rowIds[index] && value.form_id === selection.formId
    && id(value.form_revision) && value.form_revision >= selection.initialRevision && id(value.submission_revision)
    && typeof etag === 'string' && etag.length <= 128 && etag === value.etag
    && etag === `"submission-${selection.formId}-${value.id}-v${value.submission_revision}"`
    && value.is_signed === false && value.signing === null && plain(value.data)
    && value.data.id === value.id && value.data.status === 'completed'
    && typeof value.data.created_at === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value.data.created_at)
    && Number.isFinite(Date.parse(value.data.created_at))
    && new Date(value.data.created_at).toISOString().slice(0, 19) === value.data.created_at.slice(0, 19)
    && (value.data.name === names[index] || (index === 0 && value.data.name === revisedName))
    && Array.isArray(value.data.lines) && value.data.lines.length === 1
    && plain(value.data.lines[0]) && Object.hasOwn(value.data.lines[0], 'amount')
    && Object.is(value.data.lines[0].amount, amounts[index]),
  'native-source-row-invalid')
  return Object.freeze({
    id: value.id, form_id: value.form_id, form_revision: value.form_revision,
    submission_revision: value.submission_revision, etag,
    created_at: value.data.created_at, status: value.data.status,
    answers: Object.freeze({
      name: value.data.name,
      lines: Object.freeze([Object.freeze({ amount: value.data.lines[0].amount })]),
    }),
  })
}

function rememberRowAnswers(value, privateValues) {
  const data = value?.data?.data
  if (plain(data)) {
    const remember = value => {
      if (typeof value === 'string' && value.length > 0) {
        privateValues.add(value)
        privateValues.add(JSON.stringify(value))
      }
    }
    for (const key of ['private', 'secret', 'password']) {
      if (Object.hasOwn(data, key)) {
        remember(data[key])
        remember(JSON.stringify({ [key]: data[key] }))
      }
    }
    if (Array.isArray(data.lines)) {
      for (const entry of data.lines) if (plain(entry)) {
        for (const key of ['hidden', 'old']) {
          if (Object.hasOwn(entry, key)) {
            remember(entry[key])
            remember(JSON.stringify({ [key]: entry[key] }))
          }
        }
      }
    }
    if (Object.hasOwn(data, 'other')) remember(JSON.stringify({ other: data.other }))
  }
}

function answerWitness(data) {
  requireLive(plain(data) && Object.keys(data).every(key =>
    [...answerKeys, 'id', 'status', 'created_at', 'submission_id'].includes(key)), 'native-source-answer-witness-invalid')
  const text = value => value === null || typeof value === 'string' && Buffer.byteLength(value) <= 4096
  const witness = { name: data.name }
  for (const key of ['private', 'secret', 'password']) if (Object.hasOwn(data, key)) {
    requireLive(text(data[key]), 'native-source-answer-witness-invalid')
    witness[key] = data[key]
  }
  const line = data.lines[0]
  requireLive(Object.keys(line).every(key => ['amount', 'hidden', 'old'].includes(key)),
    'native-source-answer-witness-invalid')
  const savedLine = { amount: line.amount }
  for (const key of ['hidden', 'old']) if (Object.hasOwn(line, key)) {
    requireLive(text(line[key]), 'native-source-answer-witness-invalid')
    savedLine[key] = line[key]
  }
  witness.lines = Object.freeze([Object.freeze(savedLine)])
  if (Object.hasOwn(data, 'other')) {
    requireLive(data.other === null || Array.isArray(data.other) && data.other.length <= 4
      && data.other.every(entry => closed(entry, ['amount'])
        && (entry.amount === null || typeof entry.amount === 'number' && Number.isFinite(entry.amount)
          && !Object.is(entry.amount, -0))), 'native-source-answer-witness-invalid')
    witness.other = data.other === null ? null : Object.freeze(data.other.map(entry => Object.freeze({ amount: entry.amount })))
  }
  return Object.freeze(witness)
}

function replacementAnswers(witness) {
  const unchangedText = value => value === null || value.length > 0 && value === value.trim()
    && !/^[\p{White_Space}\p{Cf}\p{Cc}]|[\p{White_Space}\p{Cf}\p{Cc}]$/u.test(value)
  for (const key of ['private', 'secret']) if (Object.hasOwn(witness, key)) {
    requireLive(unchangedText(witness[key]), 'native-source-answer-roundtrip-unavailable')
  }
  if (Object.hasOwn(witness, 'password')) requireLive(witness.password === null || witness.password.length > 0,
    'native-source-answer-roundtrip-unavailable')
  const line = witness.lines[0]
  if (Object.hasOwn(line, 'hidden')) requireLive(unchangedText(line.hidden), 'native-source-answer-roundtrip-unavailable')
  if (Array.isArray(witness.other)) requireLive(witness.other.every(entry => entry.amount !== null),
    'native-source-answer-roundtrip-unavailable')
  // Native row identity restores locked archived values; never echo an archived answer or owner metadata.
  return {
    ...witness, name: revisedName,
    lines: [{ amount: line.amount, ...(Object.hasOwn(line, 'hidden') ? { hidden: line.hidden } : {}), [entryIndex]: 0 }],
  }
}

async function freshSourceTotp(totp, privateValues) {
  let code = currentTotp(totp)
  if (privateValues.has(code) || privateValues.has(JSON.stringify(code))) {
    await sleep(30000 - (Date.now() % 30000))
    code = currentTotp(totp)
  }
  requireLive(!privateValues.has(code) && !privateValues.has(JSON.stringify(code)), 'native-source-mfa-step-reused')
  privateValues.add(code)
  privateValues.add(JSON.stringify(code))
  return code
}

/**
 * Private owner-HTTP observations and two fixed CAS writes, not MCP authority or UI decisions.
 * The caller supplies its maintained CA-pinned HTTP handle; this adapter owns a separate native login.
 * Private answer witnesses preserve full owner replacement semantics without entering the safe DTO.
 * Returned DTOs and all credentials remain in case memory. No method accepts source coordinates or values.
 */
export async function createNativeSourceActions(input) {
  const selection = sourceSelection(input)
  const { backend, http, privateValues } = input
  for (const value of [selection.email, selection.password, selection.totp.secret]) privateValues.add(value)
  let token
  let closed = false
  let active
  let closing
  const attempted = new Set()
  const formPath = `/api/open/forms/${selection.formId}`

  async function request(path, { method = 'GET', body, expected = 200, etag, captureAnswers = false } = {}) {
    return privateStep('native-source-http-failed', async () => {
      await backend.healthy()
      const response = await http.fetch(new URL(path, selection.origin), {
        method,
        headers: {
          Accept: 'application/json', Origin: selection.origin, 'Cache-Control': 'no-store',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
          ...(etag === undefined ? {} : { 'If-Match': etag }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      if (response.status !== expected) {
        await response.body?.cancel()
        const error = new LiveFailure('native-source-http-status')
        if (Number.isInteger(response.status) && response.status >= 100 && response.status <= 599) {
          error.httpStatus = response.status
        }
        throw error
      }
      if (response.headers.get('x-formy-mcp-native-run') !== selection.run
        || response.headers.get('content-type')?.split(';')[0] !== 'application/json') {
        await response.body?.cancel()
        throw new LiveFailure('native-source-response-invalid')
      }
      const bytes = Buffer.from(await response.arrayBuffer())
      requireLive(bytes.length <= 262144, 'native-source-response-size')
      new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      const json = privateJson(bytes)
      if (captureAnswers) rememberRowAnswers(json, privateValues)
      requireLive(plain(json), 'native-source-response-invalid')
      await backend.healthy()
      return { json, etag: response.headers.get('etag') }
    })
  }

  const pending = (await request('/api/login', {
    method: 'POST', expected: 422,
    body: { email: selection.email, password: selection.password, remember: false },
  })).json
  requireLive(pending.requires_2fa === true && typeof pending.pending_auth_token === 'string'
    && pending.pending_auth_token.length > 0 && pending.pending_auth_token.length <= 16384,
  'native-source-login-invalid')
  privateValues.add(pending.pending_auth_token)
  const code = await freshSourceTotp(selection.totp, privateValues)
  const login = (await request('/api/auth/two-factor/verify', {
    method: 'POST', body: { pending_auth_token: pending.pending_auth_token, code },
  })).json
  requireLive(typeof login.token === 'string' && login.token.length > 0 && login.token.length <= 16384,
    'native-source-mfa-invalid')
  token = login.token
  privateValues.add(token)

  const readForm = async () => formShape((await request(formPath)).json, selection, true)
  const rowObservation = (result, index) => {
    const dto = rowShape(result.json.data, result.etag, selection, index)
    return Object.freeze({ dto, witness: answerWitness(result.json.data.data) })
  }
  const observeRow = async index => rowObservation(await request(`${formPath}/submissions/${selection.rowIds[index]}`, {
    captureAnswers: true,
  }), index)
  const readRow = async index => (await observeRow(index)).dto
  function action(args, run) {
    requireLive(args.length === 0 && !closed && !active, 'native-source-action-unavailable')
    const pending = Promise.resolve().then(() => privateStep('native-source-action-failed', run))
    active = pending
    return pending.finally(() => { active = undefined })
  }

  return Object.freeze({
    readSelectedForm: (...args) => action(args, readForm),
    readSelectedRows: (...args) => action(args, async () => {
      const rows = []
      for (let index = 0; index < selection.rowIds.length; index++) rows.push(await readRow(index))
      requireLive(rows.every(row => row.form_revision === rows[0].form_revision), 'native-source-form-changed-during-read')
      return Object.freeze(rows)
    }),
    readFirstSelectedRow: (...args) => action(args, () => readRow(0)),
    renameSelectedForm: (...args) => action(args, async () => {
      requireLive(!attempted.has('form'), 'native-source-mutation-already-attempted')
      const before = await readForm()
      requireLive(before.title === selection.initialTitle && before.revision < Number.MAX_SAFE_INTEGER,
        'native-source-form-not-original')
      attempted.add('form')
      const updated = formShape((await request(`/api/open/dashboard/forms/${selection.formId}/rename`, {
        method: 'PATCH', body: { title: revisedTitle, expected_revision: before.revision },
      })).json, selection, false)
      const after = await readForm()
      requireLive(updated.title === revisedTitle && updated.revision === before.revision + 1
        && JSON.stringify(updated) === JSON.stringify(after), 'native-source-form-cas-unproven')
      return Object.freeze({ before, after })
    }),
    replaceFirstSelectedRow: (...args) => action(args, async () => {
      requireLive(!attempted.has('row'), 'native-source-mutation-already-attempted')
      const form = await readForm()
      const original = await observeRow(0)
      const before = original.dto
      requireLive(before.answers.name === names[0] && before.submission_revision < Number.MAX_SAFE_INTEGER,
        'native-source-row-not-original')
      requireLive(form.revision === before.form_revision, 'native-source-form-changed-during-read')
      const answers = replacementAnswers(original.witness)
      attempted.add('row')
      const response = await request(`${formPath}/submissions/${selection.rowIds[0]}`, {
        method: 'PUT', etag: before.etag, captureAnswers: true,
        body: {
          ...answers,
          expected_form_revision: before.form_revision, expected_submission_revision: before.submission_revision,
        },
      })
      const replacement = rowObservation(response, 0)
      const observed = await observeRow(0)
      const updated = replacement.dto
      const after = observed.dto
      const expected = { ...original.witness, name: revisedName }
      requireLive(updated.answers.name === revisedName && updated.submission_revision === before.submission_revision + 1
        && updated.form_revision === before.form_revision && updated.etag !== before.etag
        && updated.created_at === before.created_at && JSON.stringify(updated) === JSON.stringify(after)
        && isDeepStrictEqual(replacement.witness, expected) && isDeepStrictEqual(observed.witness, expected),
      'native-source-row-cas-unproven')
      return Object.freeze({ before, after })
    }),
    close: (...args) => {
      requireLive(args.length === 0, 'native-source-options-invalid')
      if (closing) return closing
      closed = true
      closing = (active ?? Promise.resolve()).then(() => undefined).finally(() => { token = undefined })
      return closing
    },
  })
}
