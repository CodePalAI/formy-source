import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { expect as standaloneExpect, test as standaloneTest } from '@playwright/test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { startOwnedNativeBackend } from '../../../../scripts/mcp-native/backend.mjs'
import { createNativeSourceActions } from '../../../../scripts/mcp-native/source-actions.mjs'
import { createPinnedHttp, createSdk, privateFailure, validateStructured } from '../../../../scripts/mcp-consumer/support.mjs'
import { LiveFailure } from '../../../../scripts/mcp-live/support.mjs'
import {
  beginBrowserAuthorization, completeBrowserAuthorization, closeBrowserAuthorization,
} from '../../../../scripts/mcp-consumer/oauth-flow.mjs'
import {
  assertNativeQuarantine, claimNativeIsolate, containsPrivateValue, guardCaseId, guardFailureMarker,
  nativeCaptureBoundary, nativeCaptureContextOptions, nativeCaptureLaunchOptions, nativeCaptureProfile,
  nativeCasePlan, nativeRequirements, nativeRunnerLimits, nativeRuntimeDeadline, nativeSourcePins,
  readBrowserRuntime, requireNativeArtifactObservation, requireNativeExecution, scanBrowserOutputs, validateNativeCaseEvidence, writeNativeCompletion,
} from '../../../../scripts/mcp-native/browser.mjs'
import { closedEnvironment, NativeHarnessFailure, scanFrontendOutputs } from '../../../../scripts/mcp-native/frontend.mjs'
import { readMcpOperationReceipt } from '../../../lib/mcp/approval-contracts.js'
import { isMcpUuid } from '../../../lib/mcp/privacy.js'
import { createNativeUi, type NativeUiActor, type NativeUiProfile } from './mcp-native-ui.ts'
import { assertNativeUi, observeNativeBlankContext, observeNativeCaptureEvents, observeNativeUi } from './mcp-native-observer.ts'

export { nativeRequirements, nativeRuntimeDeadline, requireNativeExecution }

export function requireNativeStandaloneTestContext() {
  let absent = false
  try { standaloneTest.info() } catch (error) {
    assertNativeUi(error instanceof Error && error.message === 'test.info() can only be called while test is running')
    absent = true
  }
  assertNativeUi(absent)
}

export function witnessNativeNeutralFailure(actual: string, mobile: boolean) {
  requireNativeStandaloneTestContext()
  assertNativeUi(typeof actual === 'string' && /^\d{6}:[A-Za-z0-9]{8}$/.test(actual) && typeof mobile === 'boolean')
  let intended = false
  if (mobile) {
    try { assert.equal(actual, 'deliberately-different-neutral-value', guardFailureMarker) } catch (error) {
      assertNativeUi(error instanceof assert.AssertionError && error.code === 'ERR_ASSERTION'
        && error.actual === actual && error.expected === 'deliberately-different-neutral-value'
        && error.message.includes(guardFailureMarker))
      intended = true
    }
  } else {
    const expected = `${guardFailureMarker}deliberately-different-neutral-value`
    try { standaloneExpect(actual).toBe(expected) } catch (error) {
      assertNativeUi(error instanceof Error && 'matcherResult' in error && isNativeRecord(error.matcherResult)
        && error.matcherResult.name === 'toBe' && error.matcherResult.pass === false
        && error.matcherResult.actual === actual && error.matcherResult.expected === expected
        && error.message.includes(guardFailureMarker))
      intended = true
    }
  }
  assertNativeUi(intended)
  requireNativeStandaloneTestContext()
}

async function createNativeCaptureContext(browser: Browser, mobile: boolean) {
  requireNativeStandaloneTestContext()
  const context = await browser.newContext(nativeCaptureContextOptions(mobile))
  observeNativeCaptureEvents(context).healthy()
  return context
}

type NativeBackend = Awaited<ReturnType<typeof startOwnedNativeBackend>>
type NativeHttp = ReturnType<typeof createPinnedHttp>
type NativeSdk = ReturnType<typeof createSdk>
type NativeTool = Awaited<ReturnType<NativeSdk['client']['listTools']>>['tools'][number]
type NativeToolReply = Awaited<ReturnType<NativeSdk['client']['callTool']>>
type NativeProvider = NonNullable<Awaited<ReturnType<typeof completeBrowserAuthorization>>['provider']>
type NativeRequirement = typeof nativeRequirements[number]
type NativeRecord = Record<string, unknown>
const sdkOptions = Object.freeze({ timeout: 10000 })
const nativeToolNames = Object.freeze({
  export: 'formy_prepare_submission_export', status: 'formy_get_operation', result: 'formy_get_operation_result',
  cancel: 'formy_cancel_operation', artifact: 'formy_get_artifact',
})

function isNativeRecord(value: unknown): value is NativeRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value))
}

function nativeRecord(value: unknown): NativeRecord {
  assertNativeUi(isNativeRecord(value))
  return value
}

function nativeUuid(value: unknown) {
  assertNativeUi(typeof value === 'string' && isMcpUuid(value))
  return value
}

function exactNativeKeys(value: NativeRecord, keys: readonly string[]) {
  assertNativeUi(isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort()))
}

type NativeAdmission = Readonly<{
  id: string; operation: 'submissions.export' | 'operations.cancel'
  approvalId: string; url: URL; expiresAt: number
}>

async function nativeSdkSession({ backend, http, provider, revision, profile, privateValues }: {
  backend: NativeBackend; http: NativeHttp; provider: NativeProvider; revision: string
  profile: NativeUiProfile; privateValues: Set<string>
}) {
  const tokens = provider.tokens()
  assertNativeUi(tokens && typeof tokens.access_token === 'string')
  const offset = http.observations.length
  const sdk = createSdk({ origin: backend.origin, http, token: () => tokens.access_token, revision,
    partition: `native-ui:${randomUUID()}:${revision}` })
  const asynchronousErrors: unknown[] = []
  const expectedErrors = new Set<unknown>()
  sdk.client.onerror = (error: unknown) => { asynchronousErrors.push(error) }
  let transferred = false
  try {
    await sdk.client.connect(sdk.transport, sdkOptions)
    assertNativeUi(sdk.transport.protocolVersion === revision
      && sdk.client.getProtocolEra() === (revision === '2026-07-28' ? 'modern' : 'legacy'))
    const catalog = await sdk.client.listTools(undefined, sdkOptions)
    const names = catalog.tools.map(tool => tool.name)
    const required = [
      nativeToolNames.export, nativeToolNames.status, nativeToolNames.result, nativeToolNames.artifact,
      'formy_get_submission', 'formy_query_submissions',
      ...(profile === 'submission-export-cancel' ? [nativeToolNames.cancel] : []),
    ].sort()
    assertNativeUi(isDeepStrictEqual(names, required) && catalog.nextCursor === undefined
      && http.observations.slice(offset).filter(item => item.rpc === 'tools/list').length >= Math.ceil(required.length / 2))
    const tools = new Map(catalog.tools.map(tool => [tool.name, tool]))
    for (const tool of catalog.tools) {
      assertNativeUi(tool.inputSchema.$schema === 'https://json-schema.org/draft/2020-12/schema'
        && tool.outputSchema?.$schema === 'https://json-schema.org/draft/2020-12/schema'
        && tool.annotations?.readOnlyHint === ![nativeToolNames.export, nativeToolNames.cancel].some(name => name === tool.name))
    }
    for (const name of [nativeToolNames.export, nativeToolNames.status, nativeToolNames.result,
      ...(profile === 'submission-export-cancel' ? [nativeToolNames.cancel] : [])]) {
      const registered = backend.descriptors.filter((descriptor: NativeTool) => descriptor.name === name)
      assertNativeUi(registered.length === 1 && isDeepStrictEqual(tools.get(name), registered[0]))
    }
    assertNativeUi(!containsPrivateValue(JSON.stringify(catalog), privateValues))
    const calls: string[] = []
    function toolFor(name: string) {
      const tool = tools.get(name)
      assertNativeUi(tool)
      return tool
    }
    async function call(name: string, argumentsValue: NativeRecord) {
      const tool = toolFor(name)
      // Reuse the maintained validator with the original input schema object, without rewriting its dialect.
      validateStructured({ outputSchema: tool.inputSchema }, argumentsValue)
      const before = http.observations.length
      const reply = await sdk.client.callTool({ name, arguments: argumentsValue }, sdkOptions)
      assertNativeUi(http.observations.length > before
        && http.observations.at(-1)?.rpc === 'tools/call' && http.observations.at(-1)?.status === 200)
      validateStructured(tool, reply.structuredContent)
      assertNativeUi(reply.content.length === 1 && reply.content[0].type === 'text'
        && isDeepStrictEqual(JSON.parse(reply.content[0].text), reply.structuredContent))
      calls.push(name)
      return reply
    }
    function successful(reply: NativeToolReply, operation: string) {
      const value = nativeRecord(reply.structuredContent)
      assertNativeUi(reply.isError === false && value.kind === 'result' && value.operation === operation && value.version === 1)
      return value
    }
    function receipt(value: unknown, admitted: NativeAdmission, state: string, total: number) {
      const parsed = readMcpOperationReceipt(value, {
        operation_id: admitted.id, operation_type: admitted.operation, operation_version: 1,
      })
      assertNativeUi(parsed.state === state && parsed.total === total)
      if (total === 0) assertNativeUi(parsed.completed === 0 && parsed.failed === 0 && parsed.accepted === 0
        && parsed.uncertain === 0 && parsed.artifact_ids.length === 0 && parsed.outcomes.length === 0)
      return parsed
    }
    async function status(admitted: NativeAdmission, state: string, total: number) {
      const output = successful(await call(nativeToolNames.status, { operation_id: admitted.id }), 'operations.status')
      assertNativeUi(output.state === 'read' && !containsPrivateValue(JSON.stringify(output), privateValues))
      return receipt(output.data, admitted, state, total)
    }
    async function admit(operation: NativeAdmission['operation'], argumentsValue: NativeRecord) {
      const output = successful(await call(operation === 'operations.cancel' ? nativeToolNames.cancel : nativeToolNames.export,
        { operation, ...argumentsValue }), operation)
      assertNativeUi(output.state === 'awaiting_approval')
      const data = nativeRecord(output.data)
      const approved = nativeRecord(data.approval)
      const pending = nativeRecord(data.receipt)
      const id = nativeUuid(pending.operation_id)
      const approvalId = nativeUuid(approved.approval_id)
      assertNativeUi(data.result === null && typeof approved.url === 'string' && typeof approved.expires_at === 'string')
      const url = new URL(approved.url)
      assertNativeUi(url.origin === backend.origin && url.pathname === `/settings/mcp/approvals/${approvalId}`
        && !url.search && /^#handoff=[a-f0-9]{64}$/.test(url.hash))
      privateValues.add(url.hash.slice('#handoff='.length))
      const admitted = Object.freeze({ id, operation, approvalId, url, expiresAt: Date.parse(approved.expires_at) })
      assertNativeUi(Number.isFinite(admitted.expiresAt) && admitted.expiresAt > Date.now())
      receipt(pending, admitted, 'awaiting_approval', 0)
      const redacted = { ...output, data: { ...data, approval: { ...approved, url: `${url.origin}${url.pathname}` } } }
      assertNativeUi(!containsPrivateValue(JSON.stringify(redacted), privateValues))
      return admitted
    }
    async function invalidResult(admitted: NativeAdmission) {
      const reply = await call(nativeToolNames.result, { operation_id: admitted.id })
      const error = nativeRecord(reply.structuredContent)
      assertNativeUi(reply.isError === true && error.kind === 'error' && error.code === 'invalid_state'
        && error.retryable === false && !containsPrivateValue(JSON.stringify(error), privateValues))
    }
    async function result(admitted: NativeAdmission, state: string, total: number) {
      const output = successful(await call(nativeToolNames.result, { operation_id: admitted.id }), admitted.operation)
      const data = nativeRecord(output.data)
      assertNativeUi(output.state === state && data.approval === null
        && !containsPrivateValue(JSON.stringify(output), privateValues))
      receipt(data.receipt, admitted, state, total)
      return nativeRecord(data.result)
    }
    async function oldAuthorityRefused(admitted: NativeAdmission) {
      const before = http.observations.length
      let refused = false
      try {
        await sdk.client.callTool({ name: nativeToolNames.status, arguments: { operation_id: admitted.id } }, sdkOptions)
      } catch (error) {
        const failure = nativeRecord(privateFailure(error, 'old-access'))
        assertNativeUi(failure.failure === 'HTTP' && failure.status === 401)
        expectedErrors.add(error)
        refused = true
      }
      assertNativeUi(refused && http.observations.length > before
        && http.observations.at(-1)?.rpc === 'tools/call' && http.observations.at(-1)?.status === 401)
    }
    transferred = true
    return {
      admit, status, invalidResult, result, oldAuthorityRefused, calls,
      async artifact(id: string) {
        const value = successful(await call(nativeToolNames.artifact, { artifact_id: id }), 'artifacts.redeem')
        assertNativeUi(value.state === 'read' && !containsPrivateValue(JSON.stringify(value), privateValues))
        return nativeRecord(value.data)
      },
      accessToken: () => tokens.access_token,
      async close() {
        await sdk.client.close()
        const observations = http.observations.slice(offset)
        assertNativeUi(observations.length > 0 && observations.every(item => item.no_store && !item.session)
          && sdk.transport.sessionId === undefined && asynchronousErrors.every(error => expectedErrors.has(error)))
        if (revision === '2026-07-28') {
          assertNativeUi(observations.some(item => item.rpc === 'server/discover')
            && !observations.some(item => item.rpc === 'initialize')
            && observations.filter(item => item.method === 'POST').every(item => item.envelope_matches_header
              && item.method_matches_header && (item.rpc !== 'tools/call' || item.tool_name_matches_header)))
        } else assertNativeUi(observations.filter(item => item.rpc === 'initialize').length === 1
          && !observations.some(item => item.rpc === 'server/discover'))
      },
    }
  } finally {
    if (!transferred) await sdk.client.close()
  }
}

export type NativeSourceForm = Readonly<{ id: number; workspace_id: number; title: string; revision: number }>
export type NativeSourceRow = Readonly<{
  id: number; form_id: number; form_revision: number; submission_revision: number; etag: string
  created_at: string; status: string; answers: Readonly<{ name: string; lines: readonly Readonly<{ amount: number | null }>[] }>
}>
type ExportJson = null | boolean | number | string | readonly ExportJson[] | { readonly [key: string]: ExportJson }
export const nativeExportFields = Object.freeze(['name', 'lines::amount'])

function canonicalExportJson(value: ExportJson): string {
  if (Array.isArray(value)) return `[${value.map(canonicalExportJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries<ExportJson>(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([key, child]) => `${JSON.stringify(key)}:${canonicalExportJson(child)}`).join(',')}}`
  }
  assertNativeUi(typeof value !== 'number' || Number.isSafeInteger(value))
  return JSON.stringify(value)
}

export function nativeSourceTimestamp(value: string) {
  assertNativeUi(typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.0{1,6})?Z$/.test(value))
  const parsed = Date.parse(value)
  assertNativeUi(Number.isFinite(parsed))
  const canonical = new Date(parsed).toISOString().replace(/\.000Z$/, 'Z')
  assertNativeUi(canonical === value.replace(/\.0{1,6}Z$/, 'Z'))
  return canonical
}

export function encodeNativeExportSnapshot({ form, rows, capturedAt, format }: {
  form: NativeSourceForm; rows: readonly NativeSourceRow[]; capturedAt: string; format: 'json' | 'csv'
}) {
  assertNativeUi([form.id, form.workspace_id, form.revision].every(value => Number.isSafeInteger(value) && value > 0)
    && rows.length === 4 && new Set(rows.map(row => row.id)).size === rows.length
    && (format === 'json' || format === 'csv'))
  const projected = rows.map(row => {
    assertNativeUi(Number.isSafeInteger(row.id) && row.id > 0 && row.form_id === form.id
      && row.form_revision === form.revision && row.status === 'completed'
      && typeof row.answers.name === 'string' && row.answers.lines.length === 1)
    const amount = row.answers.lines[0].amount
    assertNativeUi(amount === null || (typeof amount === 'number' && Number.isFinite(amount)
      && /^-?(?:0|[1-9]\d{0,17})(?:\.\d{1,6})?$/.test(String(amount))))
    const amountValue: ExportJson = amount === null ? { kind: 'null' } : { kind: 'decimal', value: String(amount) }
    const fields: ExportJson[] = [
      {
        field_id: 'name', name: 'Allowed name', field_type: 'text', provenance: 'current_definition',
        value: { kind: 'text', value: row.answers.name },
      },
      {
        field_id: 'lines', name: 'Allowed group', field_type: 'repeater', provenance: 'submission_snapshot',
        value: {
          kind: 'repeater',
          rows: [{ index: 0, fields: [{
            field_id: 'lines::amount', name: 'Allowed amount', field_type: 'number',
            provenance: 'submission_snapshot', value: amountValue,
          }] }],
        },
      },
    ]
    return {
      workspace_id: form.workspace_id, form_id: form.id, submission_id: row.id, status: row.status,
      created_at: nativeSourceTimestamp(row.created_at), selected_field_ids: nativeExportFields, fields,
    }
  })
  const document = {
    version: 1, workspace_id: form.workspace_id, form_id: form.id, revision: form.revision,
    captured_at: nativeSourceTimestamp(capturedAt), fields: nativeExportFields, rows: projected,
  }
  let bytes
  if (format === 'json') bytes = Buffer.from(canonicalExportJson(document), 'utf8')
  else {
    const csvCell = (value: string) => /[,"\r\n\t ]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
    const lines = [
      ['submission_id', 'created_at', 'status', 'name', 'lines'],
      ...projected.map(row => [
        String(row.submission_id).length > 15 ? `'${row.submission_id}` : String(row.submission_id),
        row.created_at, row.status, ...row.fields.map(canonicalExportJson),
      ]),
    ]
    bytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from(lines.map(line => line.map(csvCell).join(',') + '\r\n').join(''), 'utf8'),
    ])
  }
  assertNativeUi(bytes.length > 0 && bytes.length <= 262144)
  return bytes
}

export function requireNativeArtifactBytes(actual: Buffer, expected: Buffer) {
  // Authorized answers stay in this private comparison, never in harness output.
  assertNativeUi(Buffer.isBuffer(actual) && Buffer.isBuffer(expected)
    && expected.length > 0 && expected.length <= 262144 && actual.equals(expected))
  return actual.length
}

type UiAuthorizationInput = {
  backend: { origin: string }; http: NativeHttp; privateValues: Set<string>
  context: BrowserContext; page: Page; actor: NativeUiActor; fieldIds: string[]
  profile: NativeUiProfile; decision: 'approve' | 'deny'; interaction?: 'pointer' | 'keyboard'
}

export async function authorizeThroughNativeUi(input: UiAuthorizationInput) {
  requireNativeArtifactObservation()
  assertNativeUi(input.profile === 'submission-export' || input.profile === 'submission-export-cancel')
  const phases = new Set(['oauth-discovery', 'oauth-callback', 'oauth-exchange'])
  const attempt = await beginBrowserAuthorization({
    backend: input.backend, http: input.http, privateValues: input.privateValues, profile: input.profile,
    phase: (value: string) => assertNativeUi(phases.has(value)),
  })
  let observer: Awaited<ReturnType<typeof observeNativeUi>> | undefined
  let authorization: Awaited<ReturnType<typeof completeBrowserAuthorization>> | undefined
  let transferred = false
  try {
    observer = await observeNativeUi({
      context: input.context, origin: input.backend.origin, callbackOrigin: attempt.callbackOrigin,
      privateValues: input.privateValues,
    })
    const ui = createNativeUi({ page: input.page, observer, actor: input.actor, profile: input.profile,
      fieldIds: input.fieldIds, interaction: input.interaction })
    await ui.navigateConsent(attempt)
    await ui.reviewConsent()
    if (input.decision === 'approve') await ui.selectClosedAuthority()
    await ui.assertLayout()
    await ui.decideConsent(input.decision)
    authorization = await completeBrowserAuthorization(attempt.handle)
    assertNativeUi(authorization.outcome === (input.decision === 'approve' ? 'authorized' : 'denied'))
    await observer.drain()
    await observer.assertPrivateSurfacesClean(input.page)
    await closeBrowserAuthorization(attempt.handle)
    transferred = true
    const completedObserver = observer
    return { authorization, ui, observer, close: async () => {
      try {
        try { await input.context.close() } finally { await completedObserver.close() }
      } finally {
        if (authorization?.outcome === 'authorized') await authorization.provider.invalidateCredentials('all')
      }
    } }
  } finally {
    if (!transferred) {
      try { await closeBrowserAuthorization(attempt.handle) } finally {
        try {
          try { await input.context.close() } finally { if (observer) await observer.close() }
        } finally {
          if (authorization?.outcome === 'authorized') await authorization.provider.invalidateCredentials('all')
        }
      }
    }
  }
}

function nativeActor(value: unknown): NativeUiActor {
  const actor = nativeRecord(value)
  const totp = nativeRecord(actor.totp)
  const integer = (value: unknown) => {
    assertNativeUi(typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
    return value
  }
  const text = (value: unknown) => {
    assertNativeUi(typeof value === 'string' && value.length > 0 && Buffer.byteLength(value) <= 4096)
    return value
  }
  return {
    id: integer(actor.id), workspace_id: integer(actor.workspace_id), form_id: integer(actor.form_id),
    email: text(actor.email), password: text(actor.password), workspace_name: text(actor.workspace_name),
    form_title: text(actor.form_title),
    totp: { secret: text(totp.secret), digits: integer(totp.digits), seconds: integer(totp.seconds), algorithm: text(totp.algorithm) },
  }
}

export type NativeCaseEvidence = Readonly<{
  id: string; outcome: string; worker_invocations: number; source_mutations: number
  artifact_format: 'json' | 'csv' | null; artifact_bytes: number
  timing_mode: string; native_session_seconds: number; privacy_observed: true
  physical_authority_cleanup: 'not_claimed'
}>

type NativeCaseState = { quiescent: boolean; primaryFailure?: Error }

export async function closeNativeCaseResources(cleanups: ReadonlyArray<() => Promise<void>>) {
  let failed = false
  for (const close of [...cleanups].reverse()) {
    try { await close() } catch { failed = true }
  }
  if (failed) throw new NativeHarnessFailure('native-case-cleanup-failed')
}

export function nativeOwnedCleanupClock(error: unknown, currentUntil: number) {
  const now = performance.now()
  assertNativeUi(Number.isFinite(currentUntil) && currentUntil > 0 && currentUntil <= now + nativeRunnerLimits.processMs)
  const descriptor = error instanceof Error ? Object.getOwnPropertyDescriptor(error, 'cleanupUntil') : undefined
  const value: unknown = descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined
  const known = descriptor?.enumerable === false && typeof value === 'number' && Number.isFinite(value)
    && value > 0 && value <= now + nativeRunnerLimits.cleanupMs
  const until = Math.min(currentUntil, known ? value : now)
  return Object.freeze({ until, uncertain: !known || until <= now })
}

export async function requireNativeQuiescence(pending: Promise<void>, deadline: number) {
  await new Promise<void>((resolveQuiescence, rejectQuiescence) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    pending.then(() => {
      clearTimeout(timer)
      if (performance.now() >= deadline) rejectQuiescence(new NativeHarnessFailure('native-quiescence-deadline'))
      else resolveQuiescence()
    }, () => {
      clearTimeout(timer)
      rejectQuiescence(new NativeHarnessFailure('native-quiescence-failed'))
    })
    if (!Number.isFinite(deadline) || deadline <= performance.now() || deadline > performance.now() + 90000) {
      rejectQuiescence(new NativeHarnessFailure('native-quiescence-deadline'))
    } else {
      timer = setTimeout(() => rejectQuiescence(new NativeHarnessFailure('native-quiescence-deadline')),
        Math.max(1, deadline - performance.now()))
    }
  })
}

type NativeRetainedOwner = Readonly<{
  stopAndRetain(cleanupUntil: number): Promise<void>
  retainedCleanupUntil(): number
}>

function assertNativeRetainedOwner(owner: NativeBackend): asserts owner is NativeBackend & NativeRetainedOwner {
  for (const name of ['stopAndRetain', 'retainedCleanupUntil']) {
    const method = Object.getOwnPropertyDescriptor(owner, name)
    if (!method || !Object.hasOwn(method, 'value') || typeof method.value !== 'function') {
      throw new NativeHarnessFailure('native-retained-owner-unqualified')
    }
  }
}

export function beginRetainedNativeOwnerShutdown(owner: NativeRetainedOwner, pending: Promise<void>,
  cleanupUntil: number, primaryFailure: Error, adoptClock: (until: number, uncertain: boolean) => void) {
  let until = cleanupUntil
  let clockFailed = false
  const observeClock = () => {
    try {
      const method = Object.getOwnPropertyDescriptor(owner, 'retainedCleanupUntil')
      assertNativeUi(method && Object.hasOwn(method, 'value') && typeof method.value === 'function')
      const observed: unknown = owner.retainedCleanupUntil()
      assertNativeUi(typeof observed === 'number' && Number.isFinite(observed)
        && observed > 0 && observed <= performance.now() + nativeRunnerLimits.cleanupMs)
      until = Math.min(until, observed)
      clockFailed ||= until <= performance.now()
    } catch {
      clockFailed = true
      until = Math.min(until, performance.now())
    }
    adoptClock(until, clockFailed)
  }
  const sourceResult = pending.then(() => true, () => false)
  let stopping: Promise<void>
  try { stopping = owner.stopAndRetain(cleanupUntil) } catch (error) { stopping = Promise.reject(error) }
  observeClock()
  const settled = (async () => {
    const [stopped] = await Promise.allSettled([requireNativeQuiescence(stopping, until)])
    observeClock()
    const [quiescence] = await Promise.allSettled([requireNativeQuiescence(sourceResult.then(known => {
      if (!known) throw new NativeHarnessFailure('native-case-cleanup-failed')
    }), until)])
    return Object.freeze({
      primaryFailure, quiescent: !clockFailed && quiescence.status === 'fulfilled',
      stopped: !clockFailed && stopped.status === 'fulfilled',
    })
  })()
  return Object.freeze({ stopping, settled })
}

async function executeNativeCase(requirement: NativeRequirement, backend: NativeBackend, browser: Browser,
  privateValues: Set<string>, state: NativeCaseState, observeProducerFailure: (error: unknown) => void): Promise<NativeCaseEvidence> {
  const backendCall = async <Result>(call: () => Result | Promise<Result>) => {
    try { return await call() } catch (error) {
      observeProducerFailure(error)
      throw error
    }
  }
  requireNativeExecution(requirement.id)
  await backendCall(() => backend.healthy())
  assertNativeUi(requirement.profile === 'submission-export' || requirement.profile === 'submission-export-cancel')
  const profile = requirement.profile
  const primary = nativeActor(backend.actors.primary)
  const secondary = nativeActor(backend.actors.secondary)
  assertNativeUi(isDeepStrictEqual(backend.field_ids, ['name', 'lines', 'lines::amount']))
  const fieldIds = [...backend.field_ids]
  const cleanups: Array<() => Promise<void>> = []
  let failure: Error | undefined
  let phase = 'authorization'
  let evidence: NativeCaseEvidence | undefined
  let workerInvocations = 0
  let sourceMutations = 0
  let artifactBytes = 0
  let artifactFormat: 'json' | 'csv' | null = null
  let outcome = ''
  let nativeSessionSeconds = 0
  const makeContext = async (mobile = false) => {
    const context = await createNativeCaptureContext(browser, mobile)
    cleanups.push(async () => { await context.close(); observeNativeCaptureEvents(context).close() })
    return context
  }
  try {
    const http = createPinnedHttp({ origin: backend.origin, ca: backend.ca })
    cleanups.push(() => http.close())
    const context = await makeContext(requirement.id === 'native-export-2025-06-18-csv')
    const page = await context.newPage()
    const authorization = await authorizeThroughNativeUi({
      backend, http, privateValues, context, page, actor: primary, fieldIds, profile,
      decision: requirement.id === 'sdk-consent-denied' ? 'deny' : 'approve',
      interaction: requirement.id === 'approval-fresh-password-and-mfa' ? 'keyboard' : 'pointer',
    })
    cleanups.push(() => authorization.close())
    const { ui, observer } = authorization
    const timing = observer.sessionTiming(observer.nativeSessionWitness())
    nativeSessionSeconds = (timing.expiresAt - timing.issuedAt) / 1000
    assertNativeUi(nativeSessionSeconds === (requirement.timingMode === 'short-session' ? 240 : 604800))
    if (requirement.id === 'sdk-consent-denied') {
      assertNativeUi(authorization.authorization.outcome === 'denied'
        && !authorization.authorization.provider && authorization.authorization.receipt.callback_landing_served === true)
      outcome = 'consent_denied_without_provider'
    } else {
      assertNativeUi(authorization.authorization.outcome === 'authorized' && authorization.authorization.provider)
      phase = 'source-reads'
      const sourceHttp = createPinnedHttp({ origin: backend.origin, ca: backend.ca })
      cleanups.push(() => sourceHttp.close())
      const source = await createNativeSourceActions({ backend, http: sourceHttp, actorName: 'primary', privateValues })
      cleanups.push(async () => { await source.close() })
      const form: NativeSourceForm = await source.readSelectedForm()
      const rows: readonly NativeSourceRow[] = await source.readSelectedRows()
      assertNativeUi(form.id === primary.form_id && form.workspace_id === primary.workspace_id
        && isDeepStrictEqual(rows.map(row => row.id), backend.source_rows.forms.primary.submission_ids))
      phase = 'sdk-discovery'
      const revision = 'revision' in requirement ? requirement.revision : '2026-07-28'
      assertNativeUi(typeof revision === 'string')
      const sdk = await nativeSdkSession({
        backend, http, provider: authorization.authorization.provider,
        revision, profile, privateValues
      })
      cleanups.push(() => sdk.close())
      const format = 'format' in requirement ? requirement.format : 'json'
      assertNativeUi(format === 'json' || format === 'csv')
      phase = 'admission'
      const original = await sdk.admit('submissions.export', {
        workspace_id: form.workspace_id, form_id: form.id, expected_revision: form.revision,
        idempotency_key: randomUUID(), status: 'completed', fields: [...nativeExportFields], format,
        selection: { kind: 'ids', submission_ids: rows.map(row => row.id), order: [] },
      })
      await sdk.status(original, 'awaiting_approval', 0)
      await sdk.invalidResult(original)
      const isCancellation = profile === 'submission-export-cancel'
      const admitted = isCancellation
        ? await sdk.admit('operations.cancel', { operation_id: original.id, idempotency_key: randomUUID() })
        : original
      assertNativeUi(!isCancellation || admitted.id !== original.id)
      phase = 'review'
      if (requirement.id === 'approval-wrong-native-actor') {
        const foreignContext = await makeContext()
        const foreignPage = await foreignContext.newPage()
        const foreignObserver = await observeNativeUi({ context: foreignContext, origin: backend.origin, privateValues })
        cleanups.push(async () => {
          try { await foreignContext.close() } finally { await foreignObserver.close() }
        })
        const foreignUi = createNativeUi({ page: foreignPage, observer: foreignObserver, actor: secondary, profile, fieldIds })
        await foreignUi.loginAtManagement(backend.origin)
        const refusal = await foreignUi.reviewRefusal(original.url)
        assertNativeUi(refusal.status === 404 && refusal.code === 'not_found' && refusal.retryable === false)
        await sdk.status(original, 'awaiting_approval', 0)
        outcome = 'wrong_actor_concealed_404'
      } else {
        const review = await ui.reviewOperation(admitted.url)
        const approval = observer.approval(review.handle).safe
        assertNativeUi(approval.operation_id === admitted.id && approval.operation_type === admitted.operation
          && approval.client.id === authorization.authorization.provider.clientInformation().client_id)
        const preview = nativeRecord(approval.preview)
        await ui.assertLayout()
        const exportPreview = (value: unknown) => {
          const item = nativeRecord(value)
          assertNativeUi(item.kind === 'submission_export_snapshot' && item.workspace_id === form.workspace_id
            && item.form_id === form.id && item.revision === form.revision && item.format === format
            && item.row_count === 4 && item.redacted_cells === 0 && typeof item.captured_at === 'string'
            && isDeepStrictEqual(item.field_ids, nativeExportFields)
            && isDeepStrictEqual(item.selection, { kind: 'ids', submission_ids: rows.map(row => row.id), order: [] }))
          const expected = encodeNativeExportSnapshot({ form, rows, capturedAt: item.captured_at, format })
          assertNativeUi(item.bytes === expected.length)
          return { expected, capturedAt: item.captured_at }
        }
        let expected = isCancellation ? undefined : exportPreview(preview)
        if (isCancellation) {
          assertNativeUi(preview.kind === 'operation_cancellation' && preview.target_operation_id === original.id
            && preview.target_operation_type === 'submissions.export' && preview.target_operation_version === 1
            && preview.source_proof_mode === 'pending' && preview.observed_state === 'awaiting_approval'
            && preview.pending_approval_included === true && preview.planned_items === 1 && preview.max_unstarted_items === 0)
          await sdk.status(admitted, 'awaiting_approval', 0)
          await sdk.invalidResult(admitted)
        }
        const exactRefusal = (decision: ReturnType<typeof observer.decision>, status: number, code: string) => {
          assertNativeUi(decision.status === status && decision.code === code && decision.ownReceipt === null)
        }
        const decidedReceipt = (decision: ReturnType<typeof observer.decision>, target: NativeAdmission,
          state: string, total: number) => {
          assertNativeUi(decision.status === 200 && decision.code === null)
          const receipt = readMcpOperationReceipt(decision.ownReceipt, {
            operation_id: target.id, operation_type: target.operation, operation_version: 1,
          })
          assertNativeUi(receipt.state === state && receipt.total === total)
          return receipt
        }
        const runExportWorker = async () => {
          assertNativeUi(expected && workerInvocations === 0)
          phase = 'artifact'
          const queued = await sdk.status(original, 'queued', 1)
          assertNativeUi(queued.completed === 0 && queued.cancel_requested === false)
          const pending = await sdk.result(original, 'queued', 1)
          assertNativeUi(pending.state === 'pending' && pending.kind === 'submission_export'
            && pending.row_count === 4 && pending.format === format && pending.captured_at === expected.capturedAt)
          workerInvocations++
          const worked = await backendCall(() => backend.workOne(original.id))
          assertNativeUi(worked.processed_jobs === 1 && worked.operation_state === 'succeeded'
            && worked.effect_state === 'succeeded' && worked.queued_jobs === 0
            && worked.resource_route === false && worked.artifact_route === false && worked.admission_enabled === false)
          const completed = await sdk.status(original, 'succeeded', 1)
          assertNativeUi(completed.completed === 1 && completed.cancel_requested === false && completed.artifact_ids.length === 1)
          const result = await sdk.result(original, 'succeeded', 1)
          assertNativeUi(result.kind === 'submission_export' && result.state === 'available' && result.format === format
            && result.row_count === 4 && result.captured_at === expected.capturedAt
            && isDeepStrictEqual(result.field_ids, nativeExportFields))
          const artifact = nativeRecord(result.artifact)
          const id = nativeUuid(artifact.artifact_id)
          assertNativeUi(completed.artifact_ids[0] === id && artifact.status === 'available'
            && artifact.bytes === expected.expected.length && artifact.workspace_id === form.workspace_id
            && artifact.form_id === form.id && artifact.media_type === (format === 'json' ? 'application/json' : 'text/csv'))
          assertNativeUi(isDeepStrictEqual(await sdk.artifact(id), artifact))
          const response = await http.fetch(new URL(`/mcp/artifacts/${id}/content`, backend.origin), {
            headers: { Authorization: `Bearer ${sdk.accessToken()}`, Accept: artifact.media_type },
          })
          assertNativeUi(response.status === 200 && response.headers.get('cache-control')?.includes('no-store')
            && response.headers.get('content-type')?.split(';')[0] === artifact.media_type)
          const bytes = Buffer.from(await response.arrayBuffer())
          artifactBytes = requireNativeArtifactBytes(bytes, expected.expected)
          artifactFormat = format
        }
        phase = 'decision'
        if (requirement.id.startsWith('native-export-') || requirement.id === 'approval-fresh-password-and-mfa') {
          if (requirement.id === 'approval-fresh-password-and-mfa') {
            exactRefusal(await ui.decideOperation(review.handle, 'approve', 'incorrect-password'), 403, 'reauthentication_required')
            await sdk.status(original, 'awaiting_approval', 0)
          }
          const decision = await ui.decideOperation(review.handle, 'approve')
          decidedReceipt(decision, original, 'queued', 1)
          await runExportWorker()
          outcome = requirement.id === 'approval-fresh-password-and-mfa' ? 'fresh_reauthentication_then_exact_artifact' : 'exact_artifact'
        } else if (requirement.id === 'approval-denied') {
          const decision = await ui.decideOperation(review.handle, 'deny')
          decidedReceipt(decision, original, 'denied', 0)
          await sdk.status(original, 'denied', 0)
          outcome = 'approval_denied_zero_effects'
        } else if (requirement.id === 'approval-real-decision-deadline') {
          const remaining = Date.parse(approval.decision_expires_at) - Date.now()
          assertNativeUi(remaining > 280000 && remaining <= 300000
            && Date.parse(approval.expires_at) > Date.parse(approval.decision_expires_at))
          await ui.waitForRealDecisionDeadline(review.handle)
          await sdk.status(original, 'awaiting_approval', 0)
          outcome = 'source_default_decision_deadline_without_late_post'
        } else if (requirement.id === 'approval-same-document-native-session-rotation') {
          await ui.requireSameDocumentHalfLifeInvalidation(review.handle, review.witness)
          await sdk.status(original, 'awaiting_approval', 0)
          outcome = 'real_half_life_same_document_session_changed'
        } else if (requirement.id === 'approval-form-revision-stale' || requirement.id === 'approval-row-revision-stale') {
          sourceMutations++
          if (requirement.id === 'approval-form-revision-stale') {
            const changed = await source.renameSelectedForm()
            assertNativeUi(changed.before.id === form.id && changed.before.revision === form.revision
              && changed.after.revision === changed.before.revision + 1 && changed.after.title !== changed.before.title)
          } else {
            const changed = await source.replaceFirstSelectedRow()
            assertNativeUi(changed.before.id === rows[0].id && changed.before.form_revision === form.revision
              && changed.after.form_revision === changed.before.form_revision
              && changed.after.submission_revision === changed.before.submission_revision + 1
              && changed.after.etag !== changed.before.etag)
          }
          exactRefusal(await ui.decideOperation(review.handle, 'approve'), 409, 'stale_proposal')
          await sdk.status(original, 'stale', 0)
          outcome = 'real_source_cas_then_stale_409'
        } else if (requirement.id === 'approval-connection-revoked' || requirement.id === 'approval-authority-narrowed') {
          const management = await context.newPage()
          const managementUi = ui.forPage(management)
          await managementUi.manageObservedConnection(requirement.id === 'approval-connection-revoked' ? 'revoke' : 'reduce',
            requirement.id === 'approval-authority-narrowed' ? ['lines::amount'] : [])
          await page.bringToFront()
          exactRefusal(await ui.decideOperation(review.handle, 'approve'), 409, 'approval_consumed')
          await sdk.oldAuthorityRefused(original)
          outcome = 'consumed_review_and_old_authority_401'
        } else if (requirement.id === 'cancel-pending-export') {
          const decision = await ui.decideOperation(review.handle, 'approve')
          decidedReceipt(decision, admitted, 'succeeded', 0)
          await sdk.status(admitted, 'succeeded', 0)
          const result = await sdk.result(admitted, 'succeeded', 0)
          exactNativeKeys(result, ['target_operation_id', 'outcome', 'pending_approval_cancelled',
            'newly_cancelled_items', 'target_receipt_at_commit', 'rollback'])
          assertNativeUi(result.target_operation_id === original.id && result.target_operation_id !== admitted.id
            && result.outcome === 'cancellation_requested' && result.pending_approval_cancelled === true
            && result.newly_cancelled_items === 0 && result.rollback === 'not_performed')
          const target = await sdk.status(original, 'cancelled', 0)
          assertNativeUi(target.cancel_requested === true && isDeepStrictEqual(result.target_receipt_at_commit, target))
          outcome = 'pending_target_cancelled_zero_effect_command'
        } else if (requirement.id === 'cancel-pending-export-denied') {
          const decision = await ui.decideOperation(review.handle, 'deny')
          decidedReceipt(decision, admitted, 'denied', 0)
          await sdk.status(admitted, 'denied', 0)
          await sdk.status(original, 'awaiting_approval', 0)
          outcome = 'control_denied_source_still_pending'
        } else if (requirement.id === 'cancel-pending-source-became-committed') {
          const sourcePage = await context.newPage()
          const sourceUi = ui.forPage(sourcePage)
          const sourceReview = await sourceUi.reviewOperation(original.url)
          expected = exportPreview(observer.approval(sourceReview.handle).safe.preview)
          const sourceDecision = await sourceUi.decideOperation(sourceReview.handle, 'approve')
          decidedReceipt(sourceDecision, original, 'queued', 1)
          await page.bringToFront()
          exactRefusal(await ui.decideOperation(review.handle, 'approve'), 409, 'stale_proposal')
          await sdk.status(admitted, 'stale', 0)
          await runExportWorker()
          outcome = 'pending_control_stale_original_source_completed'
        } else throw new NativeHarnessFailure('native-case-unimplemented')
      }
      assertNativeUi(outcome.length > 0 && sourceMutations <= 1 && workerInvocations <= 1)
      await observer.drain()
      for (const openPage of context.pages()) await observer.assertPrivateSurfacesClean(openPage)
      await backendCall(() => backend.healthy())
    }
    evidence = Object.freeze({
      id: requirement.id, outcome, worker_invocations: workerInvocations, source_mutations: sourceMutations,
      artifact_format: artifactFormat, artifact_bytes: artifactBytes, timing_mode: requirement.timingMode,
      native_session_seconds: nativeSessionSeconds, privacy_observed: true, physical_authority_cleanup: 'not_claimed',
    })
  } catch (error) {
    state.primaryFailure = error instanceof Error ? error : new NativeHarnessFailure('native-case-failed')
    if (error instanceof LiveFailure && Object.hasOwn(error, 'cleanupUntil')) observeProducerFailure(error)
    failure = Object.assign(new NativeHarnessFailure('native-case-failed'), { phase })
  } finally {
    try {
      await closeNativeCaseResources(cleanups)
      state.quiescent = true
    } catch (error) {
      state.primaryFailure ||= error instanceof Error ? error : new NativeHarnessFailure('native-case-cleanup-failed')
      failure ||= new NativeHarnessFailure('native-case-cleanup-failed')
    }
  }
  if (failure) throw failure
  assertNativeUi(evidence)
  return evidence
}

export async function executeNativeLibraryIsolate(mode: 'privacy-guard' | 'native-browser') {
  requireNativeStandaloneTestContext()
  const runtime = readBrowserRuntime()
  assertNativeUi(runtime.selection.mode === mode && process.argv.length === 2)
  const runtimePath = runtime.path
  assertNativeUi(typeof runtimePath === 'string')
  assertNativeQuarantine(runtime, 'isolate')
  await claimNativeIsolate(runtime)
  const root = resolve(fileURLToPath(new URL('../../../../', import.meta.url)))
  const privateValues = new Set<string>()
  const git = (args: string[]) => execFileSync('/usr/bin/git', args, {
    cwd: root, env: closedEnvironment(runtime.path), timeout: 10000, maxBuffer: 32768, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  git(['diff', '--quiet', 'HEAD', '--', 'client', 'scripts/mcp-native', 'scripts/mcp-consumer'])
  assertNativeUi(git(['ls-files', '--others', '--exclude-standard', '--', 'client', 'scripts/mcp-native', 'scripts/mcp-consumer']).length === 0)
  const identity = {
    execution: 'standalone-playwright-library',
    harness_sha: git(['rev-parse', 'HEAD']).toString().trim(),
    client_tree: git(['rev-parse', 'HEAD:client']).toString().trim(),
    client_lock_sha256: hash(readFileSync(join(root, 'client/package-lock.json'))),
    sdk_lock_sha256: hash(readFileSync(join(root, 'scripts/mcp-consumer/package-lock.json'))),
    node: process.versions.node,
  }
  let backend: NativeBackend | undefined
  let persistent: BrowserContext | undefined
  let blank: Awaited<ReturnType<typeof observeNativeBlankContext>> | undefined
  let neutral: BrowserContext | undefined
  let neutralObserver: Awaited<ReturnType<typeof observeNativeBlankContext>> | undefined
  let interrupted = false
  let failed = false
  let primaryFailure: Error | undefined
  let retaining = false
  let stopped = false
  let stopping: Promise<void> | undefined
  let buildStarted: number | undefined
  let nitroStarted: number | undefined
  let backendStarted = 0
  let caseTimer: ReturnType<typeof setTimeout> | undefined
  const runtimeUntil = nativeRuntimeDeadline(runtime.owner.deadline, performance.now(), Date.now())
  const workUntil = runtimeUntil - (mode === 'privacy-guard' ? 45000 : nativeRunnerLimits.cleanupMs)
  let cleanupUntil: number | undefined
  let producerCleanupUntil: number | undefined
  let cleanupTimer: ReturnType<typeof setTimeout> | undefined
  let activeCaseCleanup = Promise.resolve()
  let activeCaseQuiescent = true
  let samples = 0
  const high = { bytes: 0, entries: 0 }
  const caseReceipts: Array<Record<string, unknown>> = []
  let frontendBuild: Record<string, unknown> | null = null
  const noteFailure = (error: unknown, fallback: string) => {
    failed = true
    primaryFailure ||= error instanceof Error ? error : new NativeHarnessFailure(fallback)
  }
  const armCleanupDeadline = () => {
    if (cleanupUntil === undefined) return
    clearTimeout(cleanupTimer)
    // Exit2 cannot be mistaken for the neutral assertion's expected exit1.
    cleanupTimer = setTimeout(() => process.exit(2), Math.max(1, cleanupUntil - performance.now()))
    cleanupTimer.unref()
  }
  const observeProducerCleanupClock = (error: unknown): void => {
    noteFailure(error, 'native-producer-failed')
    const clock = nativeOwnedCleanupClock(error, Math.min(runtimeUntil, producerCleanupUntil ?? Infinity, cleanupUntil ?? Infinity))
    producerCleanupUntil = clock.until
    retaining = true
    if (cleanupUntil !== undefined) {
      cleanupUntil = Math.min(cleanupUntil, clock.until)
      armCleanupDeadline()
    }
    if (backend && !stopping) void stop().catch(error => { noteFailure(error, 'native-producer-stop-unknown') })
  }
  const check = () => {
    assertNativeQuarantine(runtime, 'isolate')
    assertNativeUi(!interrupted && performance.now() < workUntil
      && (nitroStarted === undefined || performance.now() < nitroStarted + 900000 - nativeRunnerLimits.cleanupMs))
    blank?.healthy()
  }
  const sample = async () => {
    check()
    assertNativeUi(backend)
    let observation: unknown
    try { observation = await backend.healthy() } catch (error) {
      observeProducerCleanupClock(error)
      throw error
    }
    const measured = nativeRecord(observation)
    exactNativeKeys(measured, ['bytes', 'entries'])
    assertNativeUi(Object.isFrozen(measured) && typeof measured.bytes === 'number' && typeof measured.entries === 'number'
      && Number.isSafeInteger(measured.bytes) && measured.bytes >= 0 && measured.bytes <= 268435456
      && Number.isSafeInteger(measured.entries) && measured.entries > 0 && measured.entries <= 12000 && ++samples <= 64)
    high.bytes = Math.max(high.bytes, measured.bytes)
    high.entries = Math.max(high.entries, measured.entries)
    check()
  }
  const stop = (): Promise<void> => {
    stopping ||= (async () => {
      cleanupUntil = Math.min(runtimeUntil, performance.now() + nativeRunnerLimits.cleanupMs,
        producerCleanupUntil ?? Infinity, nitroStarted === undefined ? Infinity : nitroStarted + 900000)
      armCleanupDeadline()
      retaining ||= failed || interrupted || !activeCaseQuiescent
      let cleanupFailed = false
      let retainedWork: ReturnType<typeof beginRetainedNativeOwnerShutdown> | undefined
      const retain = () => {
        retaining = true
        primaryFailure ||= new NativeHarnessFailure('native-owner-quiescence-unknown')
        if (!backend || retainedWork) return
        try {
          assertNativeRetainedOwner(backend)
          assertNativeUi(cleanupUntil !== undefined)
          retainedWork = beginRetainedNativeOwnerShutdown(backend, activeCaseCleanup, cleanupUntil, primaryFailure,
            (until, uncertain) => {
              cleanupUntil = Math.min(cleanupUntil ?? runtimeUntil, until)
              cleanupFailed ||= uncertain
              armCleanupDeadline()
            })
          void retainedWork.stopping.catch(error => {
            noteFailure(error, 'native-retained-stop-unknown')
            observeProducerCleanupClock(error)
          }).catch(error => { noteFailure(error, 'native-owner-cleanup-clock-unknown') })
        } catch (error) {
          cleanupFailed = true
          noteFailure(error, 'native-retained-stop-unavailable')
        }
      }
      if (retaining) retain()
      const close = async (action: () => Promise<void> | void) => {
        try {
          assertNativeUi(cleanupUntil !== undefined && performance.now() < cleanupUntil)
          const pending = Promise.resolve(action()).catch(error => {
            noteFailure(error, 'native-owned-close-unknown')
            retain()
            throw error
          })
          await requireNativeQuiescence(pending, cleanupUntil)
        } catch (error) {
          cleanupFailed = true
          noteFailure(error, 'native-owned-close-unknown')
          retain()
        }
      }
      const products = new Set<BrowserContext>()
      if (neutral) products.add(neutral)
      const ownedBrowser = persistent?.browser()
      if (ownedBrowser) {
        for (const context of ownedBrowser.contexts()) if (context !== persistent) products.add(context)
      }
      const productStops = Promise.all([...products].map(context => close(async () => {
        await context.close()
        observeNativeCaptureEvents(context).close()
      })))
      const browserStop = (async () => {
        if (!persistent) return
        await close(() => scanBrowserOutputs(runtime, retaining ? undefined : privateValues).then(() => undefined))
        await close(() => persistent!.close())
        await close(() => blank?.close())
      })()
      const caseQuiescence = requireNativeQuiescence(activeCaseCleanup, cleanupUntil).catch(error => {
        cleanupFailed = true
        noteFailure(error, 'native-case-quiescence-unknown')
        retain()
      })
      await Promise.all([productStops, browserStop, caseQuiescence])
      if (neutralObserver) await close(() => neutralObserver!.close())
      if (!retaining && backend) await close(async () => {
        try { await backend!.close() } catch (error) {
          noteFailure(error, 'native-backend-close-unknown')
          observeProducerCleanupClock(error)
          throw error
        }
      })
      if (retainedWork) {
        const outcome = await retainedWork.settled
        cleanupFailed ||= !outcome.quiescent || !outcome.stopped
        primaryFailure ||= outcome.primaryFailure
      }
      if (retaining) throw primaryFailure || new NativeHarnessFailure('native-containment-retained')
      await close(() => scanBrowserOutputs(runtime, privateValues).then(() => undefined))
      if (backend) await close(() => scanFrontendOutputs(privateValues).then(() => undefined))
      try { assertNativeQuarantine(runtime, 'isolate') } catch (error) {
        cleanupFailed = true
        noteFailure(error, 'native-isolate-stream-unknown')
        retain()
      }
      if (retainedWork) await retainedWork.settled
      if (cleanupFailed || retaining) throw primaryFailure || new NativeHarnessFailure('native-cleanup-unknown')
      stopped = true
    })()
    return stopping
  }
  const interrupt = () => {
    interrupted = true
    noteFailure(new NativeHarnessFailure('native-isolate-interrupted'), 'native-isolate-interrupted')
    if (persistent || backend) void stop().catch(() => { failed = true })
  }
  process.once('SIGTERM', interrupt)
  process.once('SIGINT', interrupt)
  const deadline = setTimeout(interrupt, Math.max(1, workUntil - performance.now()))
  try {
    check()
    if ('qualifiedWiringSha' in runtime.selection) {
      await scanFrontendOutputs(privateValues)
      for (const path of ['scripts/mcp-native/backend.mjs', 'scripts/mcp-native/test/backend.test.mjs']) {
        assertNativeUi(git(['rev-parse', `HEAD:${path}`]).equals(
          git(['rev-parse', `a5072c0541fff4b94f73c51be19581671bf6f78e:${path}`])))
      }
      backendStarted = performance.now()
      backend = await startOwnedNativeBackend({
        qualifiedWiringSha: runtime.selection.qualifiedWiringSha, ingressSourceSha: nativeSourcePins.ingress,
        actorNames: ['primary', 'secondary'], cataloguePageSize: 2, frontendProfile: 'approval-browser',
        timingMode: runtime.selection.timingMode,
        onPhase(name: string) {
          check()
          if (name === 'frontend-build') { assertNativeUi(buildStarted === undefined); buildStarted = performance.now() }
          if (name === 'frontend-nitro') {
            assertNativeUi(buildStarted !== undefined && nitroStarted === undefined)
            nitroStarted = performance.now()
            assertNativeUi(nitroStarted - buildStarted <= 600000)
          }
        },
      }).catch(error => {
        observeProducerCleanupClock(error)
        throw error
      })
      assertNativeRetainedOwner(backend)
      assertNativeUi(buildStarted !== undefined && nitroStarted !== undefined
        && performance.now() - backendStarted - (nitroStarted - buildStarted) <= 180000)
      const metadata = nativeRecord(backend.metadata)
      const built = nativeRecord(metadata.build_receipt)
      assertNativeUi(metadata.source_commit === identity.harness_sha
        && metadata.wiring_commit === runtime.selection.qualifiedWiringSha
        && metadata.ingress_source_sha256 === nativeSourcePins.ingress_sha256 && metadata.native_generation === 0
        && metadata.frontend_profile === 'approval-browser' && metadata.timing_mode === runtime.selection.timingMode
        && built.harness_sha === identity.harness_sha && built.client_tree === identity.client_tree
        && built.lock_sha256 === identity.client_lock_sha256 && built.node_version === process.version
        && built.qualified_wiring_sha === runtime.selection.qualifiedWiringSha)
      frontendBuild = {
        config_sha256: built.config_sha256, fresh: built.fresh, completed_stages: built.completed_stages,
        nuxt_version: built.nuxt_version, playwright_version: built.playwright_version,
      }
      await sample()
      assertNativeUi(workUntil - performance.now() >= runtime.selection.caseIds.reduce(
        (remaining: number, id: string) => remaining + nativeCasePlan(id).minimumMs, 0))
    }
    check()
    requireNativeStandaloneTestContext()
    assertNativeUi(chromium.executablePath() === runtime.browser.executable)
    persistent = await chromium.launchPersistentContext(join(runtimePath, 'profile'),
      nativeCaptureLaunchOptions(runtime, workUntil, backend
        ? { kind: 'native-ca', certificate: backend.ca } : { kind: 'neutral' }))
    const browser = persistent.browser()
    assertNativeUi(browser && browser.version() === runtime.browser.version)
    blank = await observeNativeBlankContext(persistent)
    await scanBrowserOutputs(runtime, privateValues)
    check()
    if ('caseIds' in runtime.selection) {
      assertNativeUi(backend)
      const caseBackend = backend
      for (const id of runtime.selection.caseIds) {
        const requirement = nativeRequirements.find(item => item.id === id)
        assertNativeUi(requirement)
        const plan = nativeCasePlan(id)
        await sample()
        assertNativeUi(workUntil - performance.now() >= plan.minimumMs)
        caseTimer = setTimeout(interrupt, Math.min(plan.maxMs, workUntil - performance.now()))
        activeCaseQuiescent = false
        const caseState: NativeCaseState = { quiescent: false }
        const execution = Promise.resolve().then(() => executeNativeCase(
          requirement, caseBackend, browser, privateValues, caseState, observeProducerCleanupClock))
        activeCaseCleanup = execution.then(() => { activeCaseQuiescent = caseState.quiescent }, (error: unknown) => {
          noteFailure(caseState.primaryFailure || error, 'native-case-failed')
          activeCaseQuiescent = caseState.quiescent
          if (!activeCaseQuiescent) throw new NativeHarnessFailure('native-case-cleanup-failed')
        })
        void activeCaseCleanup.catch(error => { noteFailure(error, 'native-case-cleanup-unknown') })
        const evidence = await execution
        clearTimeout(caseTimer)
        caseTimer = undefined
        check()
        validateNativeCaseEvidence(evidence, id)
        caseReceipts.push({ id, status: 'passed', expected_failure: false, guard_armed: false, attachments: 0, retries: 0, evidence })
        await sample()
        await scanBrowserOutputs(runtime, privateValues)
      }
    } else {
      const canaries: unknown = JSON.parse(process.env.MCP_NATIVE_CANARIES || 'null')
      delete process.env.MCP_NATIVE_CANARIES
      assertNativeUi(Array.isArray(canaries) && canaries.length === 2
        && typeof canaries[0] === 'string' && /^\d{6}$/.test(canaries[0])
        && typeof canaries[1] === 'string' && /^[A-Za-z0-9]{8}$/.test(canaries[1]))
      for (const value of canaries) privateValues.add(value)
      for (const mobile of [false, true]) {
        check()
        neutral = await createNativeCaptureContext(browser, mobile)
        neutralObserver = await observeNativeBlankContext(neutral)
        const page = await neutral.newPage()
        await page.setContent('<!doctype html><html lang="en"><body><main><label>Neutral short input<input name="short"></label><label>Neutral recovery input<input name="recovery"></label></main></body></html>')
        await page.locator('[name=short]').fill(canaries[0])
        await page.locator('[name=recovery]').fill(canaries[1])
        const actual = `${await page.locator('[name=short]').inputValue()}:${await page.locator('[name=recovery]').inputValue()}`
        assertNativeUi(actual === `${canaries[0]}:${canaries[1]}`)
        neutralObserver.healthy()
        witnessNativeNeutralFailure(actual, mobile)
        if (!mobile) {
          await neutral.close()
          neutralObserver.close()
          neutral = undefined
          neutralObserver = undefined
        }
      }
      caseReceipts.push({ id: guardCaseId, status: 'failed', expected_failure: true, guard_armed: true, attachments: 0, retries: 0 })
      check()
      await scanBrowserOutputs(runtime, privateValues)
    }
  } catch (error) {
    noteFailure(error, 'native-isolate-failed')
  } finally {
    clearTimeout(deadline)
    if (caseTimer) clearTimeout(caseTimer)
    try { await stop() } catch (error) { noteFailure(error, 'native-isolate-cleanup-unknown') }
    process.off('SIGTERM', interrupt)
    process.off('SIGINT', interrupt)
  }
  if (failed || interrupted || retaining || !stopped) return 1
  assertNativeUi(cleanupUntil !== undefined && performance.now() < cleanupUntil)
  assertNativeQuarantine(runtime, 'isolate')
  requireNativeStandaloneTestContext()
  const measured = await scanBrowserOutputs(runtime, privateValues)
  const selection = runtime.selection
  await writeNativeCompletion(runtime, {
    kind: 'mcp-native-library-completion-v3', ok: true, writers_stopped: true, private_scan_complete: true,
    capture_profile: nativeCaptureProfile,
    case_ids: 'caseIds' in selection ? selection.caseIds : [guardCaseId],
    report: {
      kind: 'formy-mcp-native-private-report', status: mode === 'privacy-guard' ? 'failed' : 'passed',
      fatal: false, unexpected_output: false, cases: caseReceipts,
    },
    source: {
      ...identity, qualified_wiring_sha: 'qualifiedWiringSha' in selection ? selection.qualifiedWiringSha : null,
      ingress_sha256: backend ? nativeSourcePins.ingress_sha256 : null, frontend_build: frontendBuild,
    },
    audit_boundary: 'frontend-first-party-defaults-backend-audit-disabled',
    runner_boundary: {
      bytes: measured.bytes, entries: measured.entries, limit_bytes: nativeRunnerLimits.bytes, limit_entries: nativeRunnerLimits.entries,
      measurement: 'quiescent-private-census-before-publication',
    },
    backend_boundary: backend ? {
      limit_bytes: 268435456, limit_entries: 12000, authority: 'native-owner-plus-four-frontend-roots',
      combined_runner_fit: 'not_claimed', observed_successful_samples: samples,
      observed_successful_high_water: high, true_peak: 'not_claimed',
    } : null,
    transient_artifact_boundary: nativeCaptureBoundary.transient_artifacts,
  }, privateValues)
  assertNativeQuarantine(runtime, 'isolate')
  assertNativeUi(performance.now() < cleanupUntil)
  return mode === 'privacy-guard' ? 1 : 0
}
