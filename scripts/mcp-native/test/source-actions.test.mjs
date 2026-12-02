import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { currentTotp } from '../../mcp-live/support.mjs'
import { createNativeSourceActions } from '../source-actions.mjs'

const run = '11111111111111111111'
const token = 'synthetic-source-session-not-a-browser-token'
const pendingToken = 'synthetic-pending-native-login'
const changedTitle = 'MCP native revised selected primary'
const changedName = 'MCP native changed selected row'
const names = ['comma,value', 'quote"value', 'line one\r\nline two\ncaf\u00e9', '']
const amounts = [0, 12.5, -2, null]
const entryIndex = '__formy_entry_index'
const fixtureFields = [
  { id: 'name', type: 'text', prefill: 'synthetic-private-prefill' },
  { id: 'private', type: 'text' }, { id: 'secret', type: 'text', secret_input: true },
  { id: 'password', type: 'password' },
  { id: 'lines', type: 'repeater', repeater: {
    version: 2, fields: [{ id: 'amount', type: 'number' }, { id: 'hidden', type: 'text' }],
    removed_fields: [{ id: 'old', type: 'text', archived: true }],
  } },
  { id: 'other', type: 'repeater', repeater: { version: 2, fields: [{ id: 'amount', type: 'number' }] } },
]

function fixture() {
  const calls = []
  const privateValues = new Set()
  const backend = {
    origin: 'https://localhost:34567', runtimePath: `/synthetic/.e2e/mcp-live/${run}`,
    metadata: { frontend: true, frontend_profile: 'approval-browser', timing_mode: 'source-default' },
    healthy() {},
    actors: { primary: {
      id: 11, email: `primary-${run}@example.test`, password: 'synthetic-password-with-at-least-thirty-two-characters',
      workspace_id: 21, form_id: 31, revision: 3, form_title: 'MCP live selected primary',
      totp: { secret: 'JBSWY3DPEHPK3PXP', digits: 6, seconds: 30, algorithm: 'sha1' },
    } },
    source_rows: { recipe: 'exact-byte-v1', forms: { primary: { form_id: 31, submission_ids: [201, 202, 203, 204] } } },
    browserToken: 'synthetic-browser-token-must-never-be-used',
  }
  const state = {
    formRevision: 3, title: backend.actors.primary.form_title, rowRevision: 1, rowName: names[0],
    answers: names.map((name, index) => ({
      name, private: 'synthetic-private-answer', secret: 'synthetic-private-secret-input',
      password: 'synthetic-private-password-answer',
      lines: [{ amount: amounts[index], hidden: 'synthetic-private-child', old: 'synthetic-private-archived-child' }],
      other: [{ amount: 17 }],
    })),
  }
  const form = () => ({
    id: 31, workspace_id: 21, definition_revision: state.formRevision, title: state.title,
    properties: structuredClone(fixtureFields), password: 'synthetic-private-form-password',
    journey_context: 'synthetic-private-journey-proof',
  })
  const row = index => ({
    id: 201 + index, form_id: 31, form_revision: state.formRevision,
    submission_revision: index === 0 ? state.rowRevision : 1,
    etag: `"submission-31-${201 + index}-v${index === 0 ? state.rowRevision : 1}"`,
    is_signed: false, signing: null, submission_id: 'synthetic-private-public-identifier',
    data: {
      ...structuredClone(state.answers[index]),
      id: 201 + index, status: 'completed', created_at: `2026-01-0${index + 1}T00:00:00.123456Z`,
      submission_id: 'synthetic-private-public-identifier',
      name: index === 0 ? state.rowName : names[index],
    },
  })
  const response = (body, status = 200, etag) => new Response(JSON.stringify(body), {
    status, headers: {
      'Content-Type': 'application/json', 'X-Formy-Mcp-Native-Run': run,
      ...(etag ? { ETag: etag } : {}),
    },
  })
  let override
  let closed = 0
  const http = {
    async fetch(url, init) {
      assert.equal(url.origin, backend.origin)
      assert.equal(url.search, '')
      assert.equal(url.hash, '')
      const headers = new Headers(init.headers)
      const body = init.body === undefined ? undefined : JSON.parse(init.body)
      calls.push({ path: url.pathname, method: init.method, headers, body })
      if (override) {
        const result = await override(url, init)
        if (result) return result
      }
      if (url.pathname === '/api/login') {
        assert.equal(init.method, 'POST')
        assert.equal(headers.has('authorization'), false)
        assert.deepEqual(body, {
          email: backend.actors.primary.email, password: backend.actors.primary.password, remember: false,
        })
        return response({ requires_2fa: true, pending_auth_token: pendingToken }, 422)
      }
      if (url.pathname === '/api/auth/two-factor/verify') {
        assert.equal(init.method, 'POST')
        assert.equal(headers.has('authorization'), false)
        assert.deepEqual(Object.keys(body), ['pending_auth_token', 'code'])
        assert.equal(body.pending_auth_token, pendingToken)
        assert.match(body.code, /^\d{6}$/)
        return response({ token })
      }
      assert.equal(headers.get('authorization'), `Bearer ${token}`)
      assert.equal(headers.get('origin'), backend.origin)
      assert.equal(headers.get('cache-control'), 'no-store')
      assert.equal(headers.has('cookie'), false)
      assert.equal(headers.has('user-agent'), false)
      if (url.pathname === '/api/open/forms/31' && init.method === 'GET') return response(form())
      if (url.pathname === '/api/open/dashboard/forms/31/rename' && init.method === 'PATCH') {
        assert.deepEqual(body, { title: changedTitle, expected_revision: state.formRevision })
        state.title = changedTitle
        state.formRevision++
        return response(form())
      }
      const index = [201, 202, 203, 204].findIndex(value => url.pathname === `/api/open/forms/31/submissions/${value}`)
      assert.ok(index >= 0, 'The fixture permits no other owner endpoint')
      if (init.method === 'PUT') {
        assert.equal(index, 0)
        const { old: archived, ...activeLine } = state.answers[0].lines[0]
        assert.deepEqual(body, {
          ...state.answers[0], name: changedName, lines: [{ ...activeLine, [entryIndex]: 0 }],
          expected_form_revision: state.formRevision, expected_submission_revision: state.rowRevision,
        })
        assert.equal(headers.get('if-match'), row(0).etag)
        const replacement = Object.fromEntries(['name', 'private', 'secret', 'password', 'lines', 'other']
          .filter(key => Object.hasOwn(body, key)).map(key => [key, structuredClone(body[key])]))
        const sourceIndex = replacement.lines[0][entryIndex]
        delete replacement.lines[0][entryIndex]
        if (sourceIndex === 0 && Object.hasOwn(state.answers[0].lines[0], 'old')) replacement.lines[0].old = archived
        state.answers[0] = replacement
        state.rowName = changedName
        state.rowRevision++
      } else assert.equal(init.method, 'GET')
      const value = row(index)
      return response({ type: 'success', data: value }, 200, value.etag)
    },
    close() { closed++ },
  }
  return {
    backend, http, calls, state, row, form, response, privateValues,
    input: { backend, http, actorName: 'primary', privateValues },
    override(value) { override = value },
    closed: () => closed,
  }
}

test('source adapter uses a separate native login and emits only frozen selected DTOs', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  assert.deepEqual(Object.keys(actions), [
    'readSelectedForm', 'readSelectedRows', 'readFirstSelectedRow', 'renameSelectedForm', 'replaceFirstSelectedRow', 'close',
  ])
  assert.ok(Object.isFrozen(actions))
  assert.equal(unit.calls.length, 2)
  const form = await actions.readSelectedForm()
  assert.deepEqual(form, { id: 31, workspace_id: 21, title: 'MCP live selected primary', revision: 3 })
  const rows = await actions.readSelectedRows()
  assert.deepEqual(rows.map(row => row.id), [201, 202, 203, 204])
  assert.deepEqual(rows.map(row => row.answers.name), names)
  assert.deepEqual(rows.map(row => row.answers.lines[0].amount), amounts)
  assert.ok(Object.isFrozen(form) && Object.isFrozen(rows))
  for (const row of rows) {
    assert.deepEqual(Object.keys(row), [
      'id', 'form_id', 'form_revision', 'submission_revision', 'etag', 'created_at', 'status', 'answers',
    ])
    assert.ok(Object.isFrozen(row) && Object.isFrozen(row.answers)
      && Object.isFrozen(row.answers.lines) && Object.isFrozen(row.answers.lines[0]))
  }
  assert.equal(JSON.stringify({ form, rows }).includes('synthetic-private-'), false)
  assert.deepEqual(await actions.readFirstSelectedRow(), rows[0])
  assert.ok(unit.privateValues.has(token) && unit.privateValues.has(pendingToken))
  assert.ok(unit.privateValues.has(unit.calls[1].body.code))
  await actions.close()
  await actions.close()
  assert.equal(unit.closed(), 0, 'Caller-owned pinned HTTP must remain open')
  assert.throws(() => actions.readSelectedForm(), { message: 'native-source-action-unavailable' })
  assert.ok(unit.privateValues.has(token), 'Private comparisons must survive through final cleanup scans')
})

test('the exact two ordinary CAS writers prove one revision advance by fresh owner reads', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  try {
    const renamed = await actions.renameSelectedForm()
    assert.ok(Object.isFrozen(renamed))
    assert.equal(renamed.before.revision, 3)
    assert.equal(renamed.after.revision, 4)
    assert.equal(renamed.after.title, changedTitle)
    assert.deepEqual(unit.calls.slice(-3).map(call => [call.path, call.method]), [
      ['/api/open/forms/31', 'GET'], ['/api/open/dashboard/forms/31/rename', 'PATCH'], ['/api/open/forms/31', 'GET'],
    ])
    const replaced = await actions.replaceFirstSelectedRow()
    assert.ok(Object.isFrozen(replaced))
    assert.equal(replaced.before.submission_revision, 1)
    assert.equal(replaced.after.submission_revision, 2)
    assert.equal(replaced.before.form_revision, 4)
    assert.equal(replaced.after.form_revision, 4)
    assert.equal(replaced.after.answers.name, changedName)
    assert.notEqual(replaced.before.etag, replaced.after.etag)
    assert.deepEqual(unit.calls.slice(-4).map(call => [call.path, call.method]), [
      ['/api/open/forms/31', 'GET'], ['/api/open/forms/31/submissions/201', 'GET'],
      ['/api/open/forms/31/submissions/201', 'PUT'], ['/api/open/forms/31/submissions/201', 'GET'],
    ])
    await assert.rejects(actions.renameSelectedForm(), { message: 'native-source-mutation-already-attempted' })
    await assert.rejects(actions.replaceFirstSelectedRow(), { message: 'native-source-mutation-already-attempted' })
    assert.equal(unit.calls.filter(call => ['PUT', 'PATCH'].includes(call.method)).length, 2)
  } finally { await actions.close() }
})

test('name-only replacement privately preserves every active answer and server-owned archived child', async () => {
  const unit = fixture()
  const original = structuredClone(unit.state.answers[0])
  const actions = await createNativeSourceActions(unit.input)
  try {
    const result = await actions.replaceFirstSelectedRow()
    assert.deepEqual(unit.state.answers[0], { ...original, name: changedName })
    assert.equal(JSON.stringify(result).includes('synthetic-private-'), false)
    const sent = unit.calls.find(call => call.method === 'PUT').body
    assert.equal(sent.lines[0][entryIndex], 0)
    for (const key of ['old', 'id', 'created_at', 'status', 'submission_id', 'meta', 'is_signed', 'signing']) {
      assert.equal(Object.hasOwn(sent, key), false)
      assert.equal(Object.hasOwn(sent.lines[0], key), false)
    }
    for (const value of [original.private, original.secret, original.password, original.lines[0].hidden, original.lines[0].old]) {
      assert.ok(unit.privateValues.has(value), 'Private witnesses must be registered but never returned')
    }
  } finally { await actions.close() }
})

test('name-only replacement preserves genuine absent fields instead of inventing defaults', async () => {
  const unit = fixture()
  unit.state.answers[0] = { name: names[0], lines: [{ amount: 0 }] }
  const actions = await createNativeSourceActions(unit.input)
  try {
    await actions.replaceFirstSelectedRow()
    assert.deepEqual(unit.state.answers[0], { name: changedName, lines: [{ amount: 0 }] })
    const sent = unit.calls.find(call => call.method === 'PUT').body
    for (const key of ['private', 'secret', 'password', 'other']) assert.equal(Object.hasOwn(sent, key), false)
    assert.equal(Object.hasOwn(sent.lines[0], 'hidden'), false)
  } finally { await actions.close() }
})

for (const field of ['private', 'secret', 'password', 'other', 'hidden', 'old']) {
  test(`a fresh owner reread dropping ${field} cannot qualify a name-only replacement`, async () => {
    const unit = fixture()
    const actions = await createNativeSourceActions(unit.input)
    unit.override((url, init) => {
      if (init.method !== 'GET' || !url.pathname.endsWith('/submissions/201') || unit.state.rowRevision === 1) return
      const value = unit.row(0)
      if (['hidden', 'old'].includes(field)) delete value.data.lines[0][field]
      else delete value.data[field]
      return unit.response({ data: value }, 200, value.etag)
    })
    try {
      await assert.rejects(actions.replaceFirstSelectedRow(), { message: 'native-source-row-cas-unproven' })
      assert.equal(unit.calls.filter(call => call.method === 'PUT').length, 1)
    } finally { await actions.close() }
  })
}

test('private owner answers register before malformed-row or post-response-health failure observation', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  let badShape = true, afterResponse = false
  unit.override(url => {
    if (!url.pathname.endsWith('/submissions/201')) return
    const value = unit.row(0)
    value.data.secret = badShape ? 'synthetic-private-before-row-rejection' : 'synthetic-private-before-health-rejection'
    if (badShape) value.form_id = 32
    afterResponse = true
    return unit.response({ data: value }, 200, value.etag)
  })
  try {
    await assert.rejects(actions.readFirstSelectedRow(), { message: 'native-source-row-invalid' })
    assert.ok(unit.privateValues.has('synthetic-private-before-row-rejection'))
    badShape = false
    afterResponse = false
    unit.backend.healthy = () => {
      if (afterResponse) {
        assert.ok(unit.privateValues.has('synthetic-private-before-health-rejection'))
        throw new Error('Synthetic health rejection')
      }
    }
    await assert.rejects(actions.readFirstSelectedRow(), { message: 'native-source-http-failed' })
  } finally { await actions.close() }
})

test('name-only replacement keeps nullable answers password whitespace and archived whitespace exact', async () => {
  const unit = fixture()
  Object.assign(unit.state.answers[0], { private: null, secret: null, password: '  private password  ', other: null })
  Object.assign(unit.state.answers[0].lines[0], { hidden: null, old: '  preserved archive  ' })
  const original = structuredClone(unit.state.answers[0])
  const actions = await createNativeSourceActions(unit.input)
  try {
    await actions.replaceFirstSelectedRow()
    assert.deepEqual(unit.state.answers[0], { ...original, name: changedName })
  } finally { await actions.close() }
})

for (const change of [
  value => { value.private = '' },
  value => { value.secret = ' padded secret ' },
  value => { value.password = '' },
  value => { value.lines[0].hidden = '\u0085hidden' },
  value => { value.other = [{ amount: null }] },
]) {
  test('a known REST-normalized witness fails before PUT instead of changing another answer', async () => {
    const unit = fixture()
    change(unit.state.answers[0])
    const actions = await createNativeSourceActions(unit.input)
    try {
      await assert.rejects(actions.replaceFirstSelectedRow(), { message: 'native-source-answer-roundtrip-unavailable' })
      assert.equal(unit.calls.some(call => call.method === 'PUT'), false)
    } finally { await actions.close() }
  })
}

for (const change of [
  value => { value.unknown_answer = 'synthetic-private-unknown' },
  value => { value.private = { unsupported: 'synthetic-private-shape' } },
  value => { value.secret = 'x'.repeat(4097) },
  value => { value.lines[0][entryIndex] = 999 },
  value => { value.lines[0].unexpected = 'synthetic-private-unknown' },
  value => { value.other = [{ amount: 1, unexpected: true }] },
  value => { value.other = Array.from({ length: 5 }, () => ({ amount: 1 })) },
]) {
  test('expanded private witness shapes cannot create a generic answer or metadata write', async () => {
    const unit = fixture()
    change(unit.state.answers[0])
    const actions = await createNativeSourceActions(unit.input)
    try {
      await assert.rejects(actions.replaceFirstSelectedRow(), { message: 'native-source-answer-witness-invalid' })
      assert.equal(unit.calls.some(call => call.method === 'PUT'), false)
    } finally { await actions.close() }
  })
}

test('the fresh schema and observed row must share the same form revision before PUT', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  unit.override(url => {
    if (!url.pathname.endsWith('/submissions/201')) return
    const value = unit.row(0)
    value.form_revision++
    return unit.response({ data: value }, 200, value.etag)
  })
  try {
    await assert.rejects(actions.replaceFirstSelectedRow(), { message: 'native-source-form-changed-during-read' })
    assert.equal(unit.calls.some(call => call.method === 'PUT'), false)
  } finally { await actions.close() }
})

test('a changed nonprojected answer in either writer response or fresh reread cannot qualify', async () => {
  for (const location of ['response', 'reread']) {
    const unit = fixture()
    const actions = await createNativeSourceActions(unit.input)
    unit.override((url, init) => {
      if (!url.pathname.endsWith('/submissions/201')) return
      if (location === 'response' && init.method === 'PUT') {
        unit.state.rowName = changedName
        unit.state.rowRevision++
        const value = unit.row(0)
        value.data.secret = 'synthetic-private-response-change'
        return unit.response({ data: value }, 200, value.etag)
      }
      if (location === 'reread' && init.method === 'GET' && unit.state.rowRevision === 2) {
        const value = unit.row(0)
        value.data.other[0].amount++
        return unit.response({ data: value }, 200, value.etag)
      }
    })
    try {
      await assert.rejects(actions.replaceFirstSelectedRow(), { message: 'native-source-row-cas-unproven' })
      if (location === 'response') assert.ok(unit.privateValues.has('synthetic-private-response-change'))
    } finally { await actions.close() }
  }
})

test('the archived witness uses the maintained native index contract without echoing history or metadata', async () => {
  const schema = await readFile(new URL('../../../api/app/Service/Forms/RepeaterSchema.php', import.meta.url), 'utf8')
  assert.ok(schema.includes("public const ENTRY_INDEX_KEY = '__formy_entry_index';"))
  assert.ok(schema.includes('unset($entry[self::ENTRY_INDEX_KEY]);'))
  assert.ok(schema.includes('$original = $originalEntries[$sourceIndex];'))
})

test('source HTTP awaits the browser backend census instead of racing its health promise', async () => {
  const unit = fixture()
  let release, waiting = true
  const barrier = new Promise(resolve => { release = resolve })
  unit.backend.healthy = () => waiting ? barrier : Promise.resolve()
  const started = createNativeSourceActions(unit.input)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(unit.calls.length, 0)
  waiting = false
  release()
  const actions = await started
  assert.equal(unit.calls.length, 2)
  await actions.close()
})

test('early health or network failures never disclose a raw error or acquire an alternate session', async () => {
  for (const failed of ['health', 'network']) {
    const unit = fixture()
    const failure = async () => { throw new Error('synthetic-private-credential-in-error') }
    if (failed === 'health') unit.backend.healthy = failure
    else unit.http.fetch = failure
    await assert.rejects(createNativeSourceActions(unit.input), error =>
      error.message === 'native-source-http-failed' && !String(error.stack).includes('synthetic-private-credential'))
  }
})

test('wrong native identities malformed JSON and oversize responses fail without a source read fallback', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  for (const response of [
    new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
    new Response('not-json', { headers: { 'Content-Type': 'application/json', 'X-Formy-Mcp-Native-Run': run } }),
    new Response(Buffer.alloc(262145, 32), { headers: { 'Content-Type': 'application/json', 'X-Formy-Mcp-Native-Run': run } }),
    new Response(Buffer.from([0xff]), { headers: { 'Content-Type': 'application/json', 'X-Formy-Mcp-Native-Run': run } }),
  ]) {
    unit.override(() => response)
    await assert.rejects(actions.readSelectedForm(), { name: 'LiveFailure' })
  }
  assert.equal(unit.calls.filter(call => call.path === '/api/login').length, 1)
  await actions.close()
})

test('changed fixture fields are rejected without copying them into the safe source view', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  unit.override(() => {
    const form = unit.form()
    form.properties[4].repeater.fields[0].type = 'text'
    return unit.response(form)
  })
  await assert.rejects(actions.readSelectedForm(), { message: 'native-source-field-schema-invalid' })
  await actions.close()
})

for (const change of [
  input => { input.actorName = 'secondary' },
  input => { input.token = 'not-an-allowed-token-option' },
  input => { input.backend.metadata.frontend = false },
  input => { input.backend.origin = 'http://localhost:34567' },
  input => { input.backend.origin = 'https://external.invalid:34567' },
  input => { input.backend.actors.primary.totp.seconds = 60 },
  input => { input.backend.source_rows.recipe = 'caller-recipe' },
  input => { input.backend.source_rows.forms.primary.submission_ids[3] = 201 },
  input => { input.backend.source_rows.forms.primary.submission_ids.push(205) },
  input => { input.backend.source_rows.forms.primary.form_id = 32 },
  input => { Object.defineProperty(input, 'http', { get() { throw new Error('Do not evaluate an input accessor') } }) },
]) {
  test('expanded or malformed source input is refused before any HTTP operation', async () => {
    const unit = fixture()
    change(unit.input)
    await assert.rejects(createNativeSourceActions(unit.input), { name: 'LiveFailure' })
    assert.equal(unit.calls.length, 0)
  })
}

test('no method accepts coordinates values bodies or browser tokens', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  for (const method of Object.keys(actions)) assert.throws(() => actions[method]({ path: '/arbitrary' }), { name: 'LiveFailure' })
  assert.equal(unit.calls.length, 2)
  await actions.close()
})

for (const status of [401, 403, 412, 422, 428, 500]) {
  test(`a real source writer status ${status} cannot become an optimistic CAS success or retry`, async () => {
    const unit = fixture()
    const actions = await createNativeSourceActions(unit.input)
    unit.override((url, init) => init.method === 'PUT' ? unit.response({ private: 'not-for-diagnostics' }, status) : undefined)
    await assert.rejects(actions.replaceFirstSelectedRow(), error => error.message === 'native-source-http-status'
      && error.httpStatus === status && !JSON.stringify(error).includes('not-for-diagnostics'))
    await assert.rejects(actions.replaceFirstSelectedRow(), { message: 'native-source-mutation-already-attempted' })
    assert.equal(unit.calls.filter(call => call.method === 'PUT').length, 1)
    await actions.close()
  })
}

for (const change of [
  value => { value.form_id = 32 },
  value => { value.id = 202 },
  value => { value.submission_revision = '1' },
  value => { value.is_signed = true },
  value => { value.signing = {} },
  value => { value.data.status = 'partial' },
  value => { value.data.created_at = '2026-02-31T00:00:00.000000Z' },
  value => { value.data.name = 'arbitrary-source-content' },
  value => { value.data.lines[0].amount = '0' },
  value => { value.data.lines.push({ amount: 0 }) },
]) {
  test('unselected malformed or altered owner rows never reach the safe DTO', async () => {
    const unit = fixture()
    const actions = await createNativeSourceActions(unit.input)
    unit.override(url => {
      if (!url.pathname.endsWith('/submissions/201')) return
      const value = unit.row(0)
      change(value)
      return unit.response({ data: value }, 200, value.etag)
    })
    await assert.rejects(actions.readFirstSelectedRow(), { message: 'native-source-row-invalid' })
    await actions.close()
  })
}

test('owner row ETags must match the actual header and raw form resources must not be invented wrappers', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  unit.override(url => url.pathname.endsWith('/submissions/201')
    ? unit.response({ data: unit.row(0) }, 200, '"wrong-owner-etag"')
    : unit.response({ data: unit.form() }))
  await assert.rejects(actions.readFirstSelectedRow(), { message: 'native-source-row-invalid' })
  await assert.rejects(actions.readSelectedForm(), { message: 'native-source-form-invalid' })
  await actions.close()
})

test('CAS200 alone is insufficient without exact source reread and revision progression', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  unit.override((url, init) => init.method === 'PATCH' ? unit.response({ ...unit.form(), title: changedTitle }) : undefined)
  await assert.rejects(actions.renameSelectedForm(), { message: 'native-source-form-cas-unproven' })
  await actions.close()
})

test('row CAS200 cannot pass without an actual revision increment and identical fresh selected reread', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  unit.override((url, init) => {
    if (init.method !== 'PUT') return
    const row = unit.row(0)
    row.data.name = changedName
    return unit.response({ data: row }, 200, row.etag)
  })
  await assert.rejects(actions.replaceFirstSelectedRow(), { message: 'native-source-row-cas-unproven' })
  await actions.close()
})

test('concurrent owner operations fail and close waits without closing the shared dispatcher', async () => {
  const unit = fixture()
  const actions = await createNativeSourceActions(unit.input)
  let release
  unit.override(() => new Promise(resolve => { release = () => resolve(unit.response(unit.form())) }))
  const reading = actions.readSelectedForm()
  assert.throws(() => actions.readSelectedRows(), { message: 'native-source-action-unavailable' })
  await new Promise(resolve => setImmediate(resolve))
  const closing = actions.close()
  assert.throws(() => actions.renameSelectedForm(), { message: 'native-source-action-unavailable' })
  release()
  await reading
  assert.equal(await closing, undefined)
  assert.equal(unit.closed(), 0)
})

test('a reused private TOTP waits one actual step in the source contract without an MFA retry', async t => {
  let now = Date.UTC(2026, 0, 1, 0, 0, 1)
  const waits = []
  t.mock.method(Date, 'now', () => now)
  const supportUrl = new URL('../../mcp-live/support.mjs', import.meta.url).href
  const actionUrl = new URL('../source-actions.mjs?unit-step', import.meta.url).href
  const fakeUrl = 'native-source-unit:support'
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === actionUrl && specifier === '../mcp-live/support.mjs') return { url: fakeUrl, shortCircuit: true }
      return next(specifier, context)
    },
    load(url, context, next) {
      if (url === fakeUrl) return {
        format: 'module', shortCircuit: true,
        source: `export * from ${JSON.stringify(supportUrl)}; export const sleep = ms => globalThis.__nativeSourceUnitWait(ms);`,
      }
      return next(url, context)
    },
  })
  globalThis.__nativeSourceUnitWait = async ms => { waits.push(ms); now += ms }
  try {
    const unit = fixture()
    unit.privateValues.add(currentTotp(unit.backend.actors.primary.totp))
    const isolated = await import(actionUrl)
    const actions = await isolated.createNativeSourceActions(unit.input)
    assert.deepEqual(waits, [29000])
    assert.equal(unit.calls.filter(call => call.path === '/api/auth/two-factor/verify').length, 1)
    await actions.close()
  } finally {
    hook.deregister()
    delete globalThis.__nativeSourceUnitWait
  }
})

test('source actions have no alternate SDK browser-token SQL or command execution path', async () => {
  const source = await readFile(new URL('../source-actions.mjs', import.meta.url), 'utf8')
  for (const forbidden of ['authorizeActor', 'browserToken', 'child_process', 'process.env', 'fetch(', 'writeFile',
    'setConfig', 'createSdk', 'SELECT ', 'UPDATE ', '/mcp/approvals', '/mcp/oauth']) {
    if (forbidden === 'fetch(') assert.equal(source.match(/(?<!http\.)fetch\(/g), null)
    else assert.equal(source.includes(forbidden), false)
  }
  assert.ok(source.includes("privateValues.add(token)"))
  assert.ok(source.includes('currentTotp(totp)'))
})
