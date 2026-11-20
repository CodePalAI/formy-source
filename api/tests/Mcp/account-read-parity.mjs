import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../../scripts/mcp-consumer/package.json', import.meta.url))
const { AjvJsonSchemaValidator, addFormats } = require('@modelcontextprotocol/client/validators/ajv')
const { CallToolResultSchema, JSONRPCErrorResponseSchema, JSONRPCResultResponseSchema, ListToolsResultSchema, ToolSchema } = require('@modelcontextprotocol/core')
const { Ajv2020 } = require('ajv/dist/2020.js')
const lockBytes = fs.readFileSync(new URL('../../../scripts/mcp-consumer/package-lock.json', import.meta.url))
const lock = JSON.parse(lockBytes)
const prefix = process.argv[2]
const reportPath = process.argv[3]
assert.ok(prefix && reportPath, 'Usage: node api/tests/Mcp/account-read-parity.mjs WIRE_PREFIX NEW_REPORT_PATH')
assert.match(process.versions.node, /^22\./)
assert.equal(lock.packages['node_modules/@modelcontextprotocol/client'].version, '2.0.0')

const sha256 = value => createHash('sha256').update(value).digest('hex')
const fields = ['user_id', 'name', 'email', 'email_verified', 'two_factor_enabled', 'can_change_email']
const report = {
  operation: 'account.profile.read', version: 1, node: process.versions.node,
  sdk: lock.packages['node_modules/@modelcontextprotocol/client'].version,
  ajv: lock.packages['node_modules/ajv'].version,
  package_lock_sha256: sha256(lockBytes),
  validation: 'Unmodified decoded wire; SDK2 Tool/List/Call/JSON-RPC validators and SDK2 schema provider; independent strict Ajv2020 and explicit metaschema validation.',
  limitations: [
    'Wire captured from genuine managed first-provider PHP HTTP/SDK tests, not an external JS-client HTTP/TLS enrollment.',
    'JSON Schema does not authorize a canonical user ID; real credential/source/projector tests establish that binding separately.',
  ],
  eras: [],
}

for (const era of ['2026-07-28', '2025-11-25', '2025-06-18']) {
  const bytes = fs.readFileSync(`${prefix}.${era}.json`)
  const wire = JSON.parse(bytes)
  assert.equal(wire.protocol, era)
  assert.equal(wire.operation, 'account.profile.read')
  assert.equal(wire.response_limit, 65536)
  const sdk = new AjvJsonSchemaValidator()
  const ajv = new Ajv2020({
    strict: true, allErrors: true, validateSchema: true,
    coerceTypes: false, useDefaults: false, removeAdditional: false,
  })
  addFormats(ajv)
  const tools = new Map()
  const validators = new Map()
  const pages = []
  let metaschemas = 0
  let controls = 0

  const frame = (raw, schema) => {
    assert.ok(Buffer.byteLength(raw) <= 65536, `${era}: complete message budget`)
    const decoded = JSON.parse(raw)
    assert.equal(JSONRPCResultResponseSchema.safeParse(decoded).success, true, `${era}: SDK2 JSON-RPC result`)
    assert.equal(schema.safeParse(decoded.result).success, true, `${era}: SDK2 result`)
    return decoded
  }
  const compile = schema => {
    const unchanged = JSON.stringify(schema)
    assert.equal(ajv.validateSchema(schema), true, `${era}: published metaschema`)
    metaschemas++
    const compiled = { sdk: sdk.getValidator(schema), ajv: ajv.compile(schema) }
    assert.equal(JSON.stringify(schema), unchanged, `${era}: no schema repair or normalization`)
    return compiled
  }
  const check = (compiled, value, expected, label) => {
    const unchanged = JSON.stringify(value)
    assert.equal(compiled.sdk(value).valid, expected, `${era}: SDK2 ${label}`)
    assert.equal(compiled.ajv(value), expected, `${era}: Ajv2020 ${label}`)
    assert.equal(JSON.stringify(value), unchanged, `${era}: unchanged ${label}`)
    controls++
  }

  for (const page of wire.pages) {
    assert.equal(Buffer.byteLength(page.json), page.bytes)
    assert.equal(sha256(page.json), page.sha256)
    const decoded = frame(page.json, ListToolsResultSchema)
    pages.push(page.bytes)
    for (const tool of decoded.result.tools) {
      assert.equal(ToolSchema.safeParse(tool).success, true)
      assert.equal(tools.has(tool.name), false, 'No duplicate or skipped-page catalog entry')
      tools.set(tool.name, tool)
      validators.set(tool.name, {
        input: compile(tool.inputSchema),
        output: compile(tool.outputSchema),
      })
    }
  }
  assert.deepEqual([...tools.keys()], wire.catalog_names)
  assert.ok(tools.has('formy_apply_form_changes'), 'Largest real grouped draft descriptor must be present')
  const tool = tools.get('formy_get_account')
  assert.ok(tool)
  assert.deepEqual(tool.inputSchema, JSON.parse(wire.input_schema_json))
  assert.deepEqual(tool.outputSchema, JSON.parse(wire.output_schema_json))
  assert.deepEqual(tool.inputSchema.properties, {})
  assert.equal(tool.inputSchema.additionalProperties, false)
  const compiled = validators.get('formy_get_account')
  check(compiled.input, {}, true, 'empty closed account input')
  for (const [label, value] of Object.entries({
    null: null, array: [], user: { user_id: 999 }, workspace: { workspace_id: 999 },
    form: { form_id: 999 }, role: { role: 'admin' }, fields: { fields: ['password'] },
    filter: { filter: {} }, variant: { variant: 'profile' }, approval: { approved: true },
    constructor: JSON.parse('{"constructor":{"prototype":{"admin":true}}}'),
    prototype: JSON.parse('{"__proto__":{"admin":true}}'),
  })) {
    check(compiled.input, value, false, `reject ${label} selector`)
  }

  const response = frame(wire.result_json, CallToolResultSchema)
  const error = frame(wire.invalid_input_json, CallToolResultSchema)
  assert.equal(response.result.isError, false)
  assert.equal(error.result.isError, true)
  assert.deepEqual(JSON.parse(response.result.content[0].text), response.result.structuredContent)
  assert.deepEqual(JSON.parse(error.result.content[0].text), error.result.structuredContent)
  assert.equal(error.result.structuredContent.code, 'invalid_input')
  const result = response.result.structuredContent
  assert.deepEqual(Object.keys(result.data).sort(), [...fields].sort())
  check(compiled.output, result, true, 'actual registered account result')
  check(compiled.output, error.result.structuredContent, true, 'actual closed invalid-input result')
  const ambiguousMfa = JSON.parse(wire.ambiguous_mfa_json)
  assert.equal(JSONRPCErrorResponseSchema.safeParse(ambiguousMfa).success, true)
  assert.equal(ambiguousMfa.error.code, -32603)
  assert.equal('result' in ambiguousMfa, false)
  assert.equal(wire.ambiguous_mfa_json.includes(result.data.email), false)
  assert.equal(wire.ambiguous_mfa_json.includes('ACCOUNT_MFA_SECRET_CANARY'), false)
  assert.ok(Buffer.byteLength(wire.ambiguous_mfa_json) <= 65536)
  controls++
  for (const field of fields) {
    const missing = structuredClone(result)
    delete missing.data[field]
    check(compiled.output, missing, false, `missing ${field}`)
  }
  const output = data => ({ ...result, data: { ...result.data, ...data } })
  for (const [label, value] of Object.entries({
    password: output({ password: 'ACCOUNT_NEGATIVE_CANARY' }),
    credentials: output({ providers: [{ access_token: 'ACCOUNT_NEGATIVE_CANARY' }] }),
    workspaces: output({ workspaces: [] }),
    timestamp: output({ email_verified_at: '2025-01-01T00:00:00Z' }),
    stringId: output({ user_id: '1' }), zeroId: output({ user_id: 0 }),
    fractionId: output({ user_id: 1.5 }), unsafeId: output({ user_id: 9007199254740992 }),
    nullName: output({ name: null }), longName: output({ name: 'x'.repeat(256) }),
    emptyEmail: output({ email: '' }), longEmail: output({ email: 'x'.repeat(256) }),
    numericVerification: output({ email_verified: 1 }),
    stringMfa: output({ two_factor_enabled: 'false' }),
    nullCanChange: output({ can_change_email: null }),
    foreignOperation: { ...result, operation: 'workspaces.read' },
    wrongVersion: { ...result, version: 2 },
    wrongState: { ...result, state: 'saved' },
  })) {
    check(compiled.output, value, false, `reject ${label} output`)
  }
  check(compiled.output, output({ user_id: result.data.user_id + 1 }), true, 'schema alone is not current-user authority')

  assert.equal(ToolSchema.safeParse({ ...tool, inputSchema: { ...tool.inputSchema, properties: [] } }).success, false)
  assert.equal(ListToolsResultSchema.safeParse({ tools: {} }).success, false)
  assert.equal(CallToolResultSchema.safeParse({ content: 'invalid', isError: 'false' }).success, false)
  assert.equal(JSONRPCResultResponseSchema.safeParse({ ...response, jsonrpc: '1.0' }).success, false)
  assert.equal(ajv.validateSchema({ ...tool.inputSchema, additionalProperties: 'invalid' }), false)
  controls += 5

  const maximum = Math.max(...pages)
  assert.equal(maximum, wire.maximum_page_bytes)
  assert.equal(Buffer.byteLength(wire.result_json), wire.result_bytes)
  report.eras.push({
    protocol: era, artifact_sha256: sha256(bytes),
    schemas_validated_unchanged: metaschemas, independent_controls: controls,
    tools: tools.size, pages, maximum_full_enriched_page_bytes: maximum,
    complete_account_rpc_bytes: wire.result_bytes,
    complete_error_rpc_bytes: Buffer.byteLength(wire.invalid_input_json),
    complete_ambiguous_mfa_rpc_bytes: Buffer.byteLength(wire.ambiguous_mfa_json),
    ambiguous_mfa_sha256: sha256(wire.ambiguous_mfa_json),
    response_sha256: sha256(wire.result_json), error_sha256: sha256(wire.invalid_input_json),
  })
}

report.maximum_full_enriched_page_bytes = Math.max(...report.eras.map(era => era.maximum_full_enriched_page_bytes))
assert.ok(report.maximum_full_enriched_page_bytes <= 65536)
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
console.log(JSON.stringify(report, null, 2))
