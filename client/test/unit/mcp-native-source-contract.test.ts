import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { test as standaloneTest } from '@playwright/test'
import { containsPrivateValue, nativeRequirements, requireNativeExecution } from '../../../scripts/mcp-native/browser.mjs'
import { NativeHarnessFailure } from '../../../scripts/mcp-native/frontend.mjs'
import { isNeutralIntentionalError } from '../e2e/helpers/mcp-native-reporter'
import {
  closeNativeCaseResources, encodeNativeExportSnapshot, nativeOwnedCleanupClock, nativeRuntimeDeadline,
  nativeSourceTimestamp, requireNativeArtifactBytes, requireNativeQuiescence,
  requireNativeStandaloneTestContext, witnessNativeNeutralFailure,
  beginRetainedNativeOwnerShutdown, type NativeSourceRow,
} from '../e2e/helpers/mcp-native-fixture'

const root = resolve(__dirname, '../../..')
const source = (path: string) => readFileSync(resolve(root, path), 'utf8')

describe('bounded native-browser source contract, not live evidence', () => {
  it('uses the genuine public no-TestInfo branch and both exact private neutral assertion signatures', () => {
    expect(() => requireNativeStandaloneTestContext()).not.toThrow()
    expect(() => standaloneTest.info()).toThrow('test.info() can only be called while test is running')
    expect(() => witnessNativeNeutralFailure('615093:G7ac329d', false)).not.toThrow()
    expect(() => witnessNativeNeutralFailure('615093:G7ac329d', true)).not.toThrow()
    expect(() => witnessNativeNeutralFailure('unexpected-private-value', false)).toThrow()
    expect(() => requireNativeStandaloneTestContext()).not.toThrow()
  })

  it('does not mistake a returned TestInfo or an unrelated error for standalone absence', () => {
    const info = vi.spyOn(standaloneTest, 'info')
    try {
      info.mockReturnValue({} as ReturnType<typeof standaloneTest.info>)
      expect(() => requireNativeStandaloneTestContext()).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
      info.mockImplementation(() => { throw new Error('different-error') })
      expect(() => requireNativeStandaloneTestContext()).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
    } finally { info.mockRestore() }
    expect(() => requireNativeStandaloneTestContext()).not.toThrow()
  })

  for (const requirement of nativeRequirements) {
    it(`${requirement.id} remains a distinct failing execution gate, never skipped success`, () => {
      expect(() => requireNativeExecution(requirement.id)).toThrow(NativeHarnessFailure)
      expect(requirement.gates).toContain('native-backend')
      expect(requirement.gates).toContain('browser-ingress')
    })
  }

  describe('real fixture quiescence barrier with deferred unit Promises, not live services', () => {
    function sourceClose() {
      let resolve!: () => void
      let reject!: (error: Error) => void
      const pending = new Promise<void>((fulfilled, rejected) => { resolve = fulfilled; reject = rejected })
      return { source: { close: () => pending }, resolve, reject }
    }

    it('converts one sampled wall deadline to this isolate once, without applying later wall changes', () => {
      const samples = { wall: 1800000000000, monotonicBeforeWall: 1250.5 }
      const until = nativeRuntimeDeadline(samples.wall + 900000, samples.monotonicBeforeWall, samples.wall)
      expect(until).toBe(901250.5)
      samples.wall += 3600000
      expect(until - 2250.5).toBe(899000)
      samples.wall -= 7200000
      expect(until - 3250.5).toBe(898000)
      expect(() => nativeRuntimeDeadline(samples.wall + 900001, samples.monotonicBeforeWall, samples.wall)).toThrow()
      expect(() => nativeRuntimeDeadline(samples.wall, samples.monotonicBeforeWall, samples.wall)).toThrow()
      expect(() => nativeRuntimeDeadline(samples.wall + 1000, NaN, samples.wall)).toThrow()
    })

    it('intersects only owned data clock metadata and treats missing, foreign, expired or accessor values as uncertain', () => {
      const current = performance.now() + 5000
      const earlier = performance.now() + 2000
      const primary = new Error('public unit owner failure')
      Object.defineProperty(primary, 'cleanupUntil', { value: earlier, enumerable: false })
      expect(nativeOwnedCleanupClock(primary, current)).toEqual({ until: earlier, uncertain: false })
      expect(nativeOwnedCleanupClock(primary, earlier - 100)).toEqual({ until: earlier - 100, uncertain: false })
      expect(JSON.stringify(primary)).not.toContain('cleanupUntil')
      for (const value of [undefined, NaN, Infinity, -1, Date.now() + 90000, performance.now() + 900000]) {
        const error = new Error('public unit unknown clock')
        if (value !== undefined) Object.defineProperty(error, 'cleanupUntil', { value, enumerable: false })
        const result = nativeOwnedCleanupClock(error, current)
        expect(result.uncertain).toBe(true)
        expect(result.until).toBeLessThanOrEqual(performance.now())
      }
      const expired = new Error('public unit spent clock')
      Object.defineProperty(expired, 'cleanupUntil', { value: 1, enumerable: false })
      expect(nativeOwnedCleanupClock(expired, current)).toEqual({ until: 1, uncertain: true })
      let reads = 0
      const getter = new Error('public unit untrusted accessor')
      Object.defineProperty(getter, 'cleanupUntil', { get() { reads++; return earlier } })
      expect(nativeOwnedCleanupClock(getter, current).uncertain).toBe(true)
      expect(reads).toBe(0)
      expect(nativeOwnedCleanupClock({ cleanupUntil: earlier }, current).uncertain).toBe(true)
      const enumerable = Object.assign(new Error('public unit enumerable timing'), { cleanupUntil: earlier })
      expect(nativeOwnedCleanupClock(enumerable, current).uncertain).toBe(true)
    })

    it('does not reach final private scans or publication while the actual source-close Promise is pending', async () => {
      const deferred = sourceClose()
      const events: string[] = []
      const cleanup = closeNativeCaseResources([
        async () => { events.push('other-resource-closed') },
        async () => { events.push('source-close-started'); await deferred.source.close(); events.push('source-quiescent') },
      ])
      let published = false
      const completion = requireNativeQuiescence(cleanup, performance.now() + 2000).then(() => {
        events.push('final-private-scan')
        published = true
        events.push('completion')
      })
      await Promise.resolve()
      await Promise.resolve()
      expect(events).toEqual(['source-close-started'])
      expect(published).toBe(false)
      deferred.resolve()
      await completion
      expect(events).toEqual(['source-close-started', 'source-quiescent', 'other-resource-closed', 'final-private-scan', 'completion'])
    })

    it('attempts remaining cleanup but never publishes after source quiescence rejects', async () => {
      const deferred = sourceClose()
      let remainingClosed = false
      let published = false
      const cleanup = closeNativeCaseResources([
        async () => { remainingClosed = true },
        async () => { await deferred.source.close() },
      ])
      const completion = requireNativeQuiescence(cleanup, performance.now() + 2000).then(() => { published = true })
      deferred.reject(new Error('public unit source close rejection'))
      await expect(completion).rejects.toMatchObject({ code: 'native-quiescence-failed' })
      expect(remainingClosed).toBe(true)
      expect(published).toBe(false)
    })

    it('never restarts the absolute deadline or publishes after a timed-out source later resolves', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000.25)
        const schedule = vi.spyOn(globalThis, 'setTimeout')
        const deferred = sourceClose()
        let published = false
        const cleanup = closeNativeCaseResources([async () => { await deferred.source.close() }])
        const deadline = performance.now() + 25
        now.mockReturnValue(1000.5)
        const completion = requireNativeQuiescence(cleanup, deadline).then(() => { published = true })
        const timedOut = expect(completion).rejects.toMatchObject({ code: 'native-quiescence-deadline' })
        expect(schedule).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 24.75)
        now.mockReturnValue(1024.5)
        await vi.advanceTimersByTimeAsync(24)
        await timedOut
        expect(performance.now()).toBeLessThan(deadline)
        expect(published).toBe(false)
        deferred.resolve()
        await cleanup
        await Promise.resolve()
        expect(published).toBe(false)
        await expect(completion).rejects.toMatchObject({ code: 'native-quiescence-deadline' })
        await expect(requireNativeQuiescence(Promise.resolve(), deadline)).resolves.toBeUndefined()
        expect(published).toBe(false)
        // A truncated timer can reject early; witness the original deadline before asserting expiry.
        now.mockReturnValue(deadline)
        expect(performance.now()).toBe(deadline)
        await expect(requireNativeQuiescence(Promise.resolve(), deadline)).rejects.toMatchObject({ code: 'native-quiescence-deadline' })
        now.mockReturnValue(deadline + 1)
        expect(performance.now()).toBeGreaterThan(deadline)
        await expect(requireNativeQuiescence(Promise.resolve(), deadline)).rejects.toMatchObject({ code: 'native-quiescence-deadline' })
        await expect(requireNativeQuiescence(Promise.resolve(), performance.now() + 900000)).rejects.toMatchObject({ code: 'native-quiescence-deadline' })
        await expect(requireNativeQuiescence(Promise.resolve(), Date.now() + 90000)).rejects.toMatchObject({ code: 'native-quiescence-deadline' })
        expect(schedule).toHaveBeenCalledTimes(2)
        expect(vi.getTimerCount()).toBe(0)
        expect(published).toBe(false)
      } finally {
        vi.restoreAllMocks()
        vi.useRealTimers()
      }
    })

    it('starts retained process stopping before waiting on source quiescence and preserves the primary failure', async () => {
      const deferred = sourceClose()
      const processStop = sourceClose()
      const events: string[] = []
      const primary = new Error('public unit primary failure')
      const deadline = performance.now() + 2000
      const owner = {
        stopAndRetain(until: number) {
          expect(until).toBe(deadline)
          events.push('retain-latched-and-stop-started')
          return processStop.source.close()
        },
        retainedCleanupUntil: () => deadline,
      }
      const cleanup = closeNativeCaseResources([async () => { events.push('source-close-started'); await deferred.source.close() }])
      let completed = false
      const clocks: number[] = []
      const finishing = beginRetainedNativeOwnerShutdown(owner, cleanup, deadline, primary, (until, uncertain) => {
        clocks.push(until)
        expect(uncertain).toBe(false)
      }).settled
      finishing.then(() => { completed = true })
      expect(events).toEqual(['source-close-started', 'retain-latched-and-stop-started'])
      expect(clocks).toEqual([deadline])
      processStop.resolve()
      await Promise.resolve()
      expect(completed).toBe(false)
      deferred.resolve()
      const outcome = await finishing
      expect(outcome.primaryFailure).toBe(primary)
      expect(outcome).toMatchObject({ quiescent: true, stopped: true })
      expect(clocks).toEqual([deadline, deadline])
    })

    it('still attempts and awaits owner shutdown after source close rejects, without replacing the primary error', async () => {
      const deferred = sourceClose()
      const processStop = sourceClose()
      const primary = new Error('public unit original error')
      let attempts = 0
      const deadline = performance.now() + 2000
      const cleanup = closeNativeCaseResources([async () => { await deferred.source.close() }])
      const finishing = beginRetainedNativeOwnerShutdown({
        stopAndRetain() { attempts++; return processStop.source.close() },
        retainedCleanupUntil: () => deadline,
      }, cleanup, deadline, primary, until => { expect(until).toBe(deadline) }).settled
      deferred.reject(new Error('public unit source close failed'))
      expect(attempts).toBe(1)
      let completed = false
      finishing.then(() => { completed = true })
      await Promise.resolve()
      await Promise.resolve()
      expect(completed).toBe(false)
      processStop.resolve()
      const outcome = await finishing
      expect(outcome.primaryFailure).toBe(primary)
      expect(outcome).toMatchObject({ quiescent: false, stopped: true })
    })

    it('retains an unknown result on expiry and observes stop rejection even when no clock time remains', async () => {
      const deferred = sourceClose()
      const primary = new Error('public unit retained primary error')
      let attempts = 0
      const cleanup = closeNativeCaseResources([async () => { await deferred.source.close() }])
      const deadline = performance.now() + 25
      const outcome = await beginRetainedNativeOwnerShutdown({
        stopAndRetain(until: number) { attempts++; expect(until).toBe(deadline); return Promise.resolve() },
        retainedCleanupUntil: () => deadline,
      }, cleanup, deadline, primary, until => { expect(until).toBe(deadline) }).settled
      expect(attempts).toBe(1)
      expect(outcome.primaryFailure).toBe(primary)
      expect(outcome).toMatchObject({ quiescent: false, stopped: true })
      deferred.resolve()
      await cleanup
      expect(outcome.quiescent).toBe(false)
      const expiredDeadline = performance.now() - 1
      const expired = await beginRetainedNativeOwnerShutdown({
        stopAndRetain() { attempts++; return Promise.reject(new Error('public unit stop uncertain')) },
        retainedCleanupUntil: () => expiredDeadline,
      }, Promise.resolve(), expiredDeadline, primary, until => { expect(until).toBe(expiredDeadline) }).settled
      expect(attempts).toBe(2)
      expect(expired.primaryFailure).toBe(primary)
      expect(expired).toMatchObject({ quiescent: false, stopped: false })
    })

    it('adopts a prior successful retained cleanup clock before any independent browser stop', async () => {
      const pending = sourceClose()
      const primary = new Error('public unit unrelated UI failure')
      const earlier = performance.now() + 25
      const later = performance.now() + 2000
      const stopped = Promise.resolve()
      const events: string[] = []
      const owner = {
        stopAndRetain(until: number) { expect(until).toBe(later); events.push('cached-native-stop'); return stopped },
        retainedCleanupUntil() { events.push('read-existing-clock'); return earlier },
      }
      await stopped
      let adopted = later
      const work = beginRetainedNativeOwnerShutdown(owner, pending.source.close(), later, primary, (until, uncertain) => {
        adopted = Math.min(adopted, until)
        events.push(uncertain ? 'clock-unknown' : 'clock-adopted')
      })
      events.push('independent-browser-stop')
      expect(adopted).toBe(earlier)
      expect(work.stopping).toBe(stopped)
      expect(events).toEqual(['cached-native-stop', 'read-existing-clock', 'clock-adopted', 'independent-browser-stop'])
      const result = await work.settled
      expect(result.primaryFailure).toBe(primary)
      expect(result).toMatchObject({ quiescent: false, stopped: true })
      expect(performance.now()).toBeLessThan(later)
      pending.resolve()
    })

    it('rereads a stricter owner horizon on native settlement before waiting for source quiescence', async () => {
      const pending = sourceClose()
      const stopping = sourceClose()
      const primary = new Error('public unit primary UI error')
      const initial = performance.now() + 2000
      let ownerUntil = initial
      const adopted: number[] = []
      const work = beginRetainedNativeOwnerShutdown({
        stopAndRetain: () => stopping.source.close(),
        retainedCleanupUntil: () => ownerUntil,
      }, pending.source.close(), initial, primary, until => { adopted.push(until) })
      expect(adopted).toEqual([initial])
      ownerUntil = performance.now() + 25
      stopping.resolve()
      const result = await work.settled
      expect(adopted).toEqual([initial, ownerUntil])
      expect(result.primaryFailure).toBe(primary)
      expect(result).toMatchObject({ quiescent: false, stopped: true })
      expect(performance.now()).toBeLessThan(initial)
      pending.resolve()
    })

    it('retains failed unknown provenance without calling an accessor or allocating a replacement allowance', async () => {
      for (const mode of ['missing', 'accessor', 'invalid', 'expired', 'unavailable']) {
        const primary = new Error('public unit original failure')
        let attempts = 0, getterReads = 0
        const owner = {
          stopAndRetain() { attempts++; return Promise.resolve() },
          retainedCleanupUntil() {
            if (mode === 'unavailable') throw new Error('native-retained-cleanup-clock-unavailable')
            return mode === 'expired' ? 1 : NaN
          },
        }
        if (mode === 'missing') Reflect.deleteProperty(owner, 'retainedCleanupUntil')
        if (mode === 'accessor') Object.defineProperty(owner, 'retainedCleanupUntil', {
          get() { getterReads++; throw new Error('must not evaluate an accessor') },
        })
        const clocks: Array<{ until: number; uncertain: boolean }> = []
        const work = beginRetainedNativeOwnerShutdown(owner, Promise.resolve(), performance.now() + 2000, primary,
          (until, uncertain) => { clocks.push({ until, uncertain }) })
        expect(attempts).toBe(1)
        expect(clocks[0].uncertain).toBe(true)
        expect(clocks[0].until).toBeLessThanOrEqual(performance.now())
        const result = await work.settled
        expect(result.primaryFailure).toBe(primary)
        expect(result).toMatchObject({ quiescent: false, stopped: false })
        expect(getterReads).toBe(0)
      }
    })
  })

    describe('independent native export byte oracle, pure source fixtures only', () => {
      const form = { id: 31, workspace_id: 7, title: 'Public unit form', revision: 4 }
      const capturedAt = '2026-01-02T03:04:05Z'
      const names = ['comma,value', 'quote"value', 'line one\r\nline two\ncaf\u00e9', '']
      const amounts = [0, 12.5, -2, null]
      const rows = (): NativeSourceRow[] => names.map((name, index) => ({
        id: 11 + index, form_id: 31, form_revision: 4, submission_revision: 1,
        etag: `"public-unit-${index}"`, created_at: '2026-01-01T02:03:04.000000Z', status: 'completed',
        answers: { name, lines: [{ amount: amounts[index] }] },
      }))
      const expectedRows = () => names.map((name, index) => ({
        created_at: '2026-01-01T02:03:04Z',
        fields: [
          {
            field_id: 'name', field_type: 'text', name: 'Allowed name', provenance: 'current_definition',
            value: { kind: 'text', value: name },
          },
          {
            field_id: 'lines', field_type: 'repeater', name: 'Allowed group', provenance: 'submission_snapshot',
            value: {
              kind: 'repeater',
              rows: [{
                fields: [{
                  field_id: 'lines::amount', field_type: 'number', name: 'Allowed amount',
                  provenance: 'submission_snapshot',
                  value: amounts[index] === null ? { kind: 'null' } : { kind: 'decimal', value: String(amounts[index]) },
                }],
                index: 0,
              }],
            },
          },
        ],
        form_id: 31, selected_field_ids: ['name', 'lines::amount'], status: 'completed',
        submission_id: 11 + index, workspace_id: 7,
      }))

      it('independently writes the complete canonical JSON document including all four typed rows', () => {
        const expected = {
          captured_at: capturedAt, fields: ['name', 'lines::amount'], form_id: 31, revision: 4,
          rows: expectedRows(), version: 1, workspace_id: 7,
        }
        expect(encodeNativeExportSnapshot({ form, rows: rows(), capturedAt, format: 'json' }))
          .toEqual(Buffer.from(JSON.stringify(expected), 'utf8'))
        expect(JSON.stringify(expected)).not.toMatch(/source_digest|lines::hidden|lines::old|password|prefill/)
      })

      it('writes the full BOM/CRLF CSV with quoted typed JSON cells, not selected substrings', () => {
        const records = expectedRows()
        const lines = records.map(row => [
          row.submission_id, row.created_at, row.status,
          ...row.fields.map(cell => `"${JSON.stringify(cell).replaceAll('"', '""')}"`),
        ].join(','))
        const expected = '\ufeffsubmission_id,created_at,status,name,lines\r\n' + lines.join('\r\n') + '\r\n'
        expect(encodeNativeExportSnapshot({ form, rows: rows(), capturedAt, format: 'csv' }))
          .toEqual(Buffer.from(expected, 'utf8'))
      })

      for (const format of ['json', 'csv'] as const) {
        it(`compares the complete authorized ${format} artifact while retaining its answer as private for output scans`, () => {
          const expected = encodeNativeExportSnapshot({ form, rows: rows(), capturedAt, format })
          const privateValues = new Set([names[0]])
          const actual = Buffer.from(expected)
          expect(requireNativeArtifactBytes(actual, expected)).toBe(expected.length)
          expect(containsPrivateValue(actual, privateValues)).toBe(true)
          expect(privateValues.has(names[0])).toBe(true)
          const fixture = source('client/test/e2e/helpers/mcp-native-fixture.ts')
          expect(fixture).toContain('artifactBytes = requireNativeArtifactBytes(bytes, expected.expected)')
          expect(fixture).toContain('scanBrowserOutputs(runtime, privateValues)')
          expect(fixture).toContain('scanFrontendOutputs(privateValues)')
        })
      }

      it('rejects truncated, extended or byte-different artifacts rather than parsing away discrepancies', () => {
        const expected = encodeNativeExportSnapshot({ form, rows: rows(), capturedAt, format: 'json' })
        const changed = Buffer.from(expected)
        changed[0] ^= 1
        for (const actual of [expected.subarray(0, -1), Buffer.concat([expected, Buffer.from('\n')]), changed]) {
          expect(() => requireNativeArtifactBytes(actual, expected)).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
        }
        expect(() => requireNativeArtifactBytes(Buffer.alloc(0), Buffer.alloc(0))).toThrow('MCP_NATIVE_UI_CHECK_FAILED')
      })

      it('refuses changed identities, incomplete selections, noncanonical dates and unsupported numbers', () => {
        for (const changed of [
          rows().slice(1),
          rows().map(row => ({ ...row, id: 11 })),
          rows().map(row => ({ ...row, form_id: 99 })),
          rows().map(row => ({ ...row, form_revision: 5 })),
          rows().map(row => ({ ...row, status: 'partial' })),
          rows().map(row => ({ ...row, created_at: '2026-02-30T02:03:04Z' })),
          rows().map(row => ({ ...row, created_at: '2026-01-01T02:03:04.001Z' })),
          rows().map(row => ({ ...row, answers: { name: row.answers.name, lines: [{ amount: Infinity }] } })),
        ]) expect(() => encodeNativeExportSnapshot({ form, rows: changed, capturedAt, format: 'json' })).toThrow()
        expect(nativeSourceTimestamp('2026-01-01T02:03:04.000000Z')).toBe('2026-01-01T02:03:04Z')
        expect(() => nativeSourceTimestamp('2026-01-01T02:03:04')).toThrow()
      })
    })
  it('references the committed maintained driver exports and closed profile without an SDK substitute', () => {
    const driver = source('scripts/mcp-consumer/oauth-flow.mjs')
    for (const name of ['beginBrowserAuthorization', 'completeBrowserAuthorization', 'closeBrowserAuthorization']) {
      expect(driver).toContain(`export async function ${name}(`)
    }
    const profiles = source('scripts/mcp-consumer/oauth-profiles.mjs')
    expect(profiles).toContain('export const readerScope = "mcp:use context.read forms.metadata.read"')
    expect(profiles).toContain('export const submissionExportScope = "mcp:use data.export submissions.read operations.read artifacts.read data.sensitive.read"')
    expect(profiles).toContain('export const submissionExportCancelScope = "mcp:use data.export submissions.read operations.read artifacts.read data.sensitive.read operations.cancel"')
    const fixture = source('client/test/e2e/helpers/mcp-native-fixture.ts')
    expect(fixture).toContain('await beginBrowserAuthorization(')
    expect(fixture).toContain('await completeBrowserAuthorization(attempt.handle)')
    expect(fixture).toContain('await closeBrowserAuthorization(attempt.handle)')
    expect(fixture).not.toMatch(/NativeClient|authorizeActor|browserToken|addCookies|setToken|storageState/)
  })
  it('uses one standalone library isolate and refuses automatic Test fixtures or reporter filtering', () => {
    const runner = source('scripts/mcp-native/browser.mjs')
    const config = source('client/playwright.mcp-native.config.ts')
    const fixture = source('client/test/e2e/helpers/mcp-native-fixture.ts')
    expect(runner).toContain("PLAYWRIGHT_NO_COPY_PROMPT: '1'")
    expect(config).toContain('cannot use Playwright Test instrumentation')
    expect(config).toContain('throw new Error(')
    expect(fixture).toContain('chromium.launchPersistentContext(')
    expect(runner).toContain('ignoreHTTPSErrors: false')
    expect(runner).toContain("downloadsPath: join(runtime.path, 'downloads')")
    expect(fixture).toContain('nativeCaptureLaunchOptions(runtime, workUntil, backend')
    expect(fixture).toContain('await browser.newContext(nativeCaptureContextOptions(mobile))')
    expect(fixture).toContain('await createNativeCaptureContext(browser, mobile)')
    expect(fixture).toContain("cleanups.push(async () => { await context.close(); observeNativeCaptureEvents(context).close() })")
    expect(fixture.match(/browser\.newContext\(/g)).toHaveLength(1)
    expect(fixture).toContain('chromium.executablePath() === runtime.browser.executable')
    expect(fixture).toContain('requireNativeStandaloneTestContext()')
    expect(runner).not.toMatch(/createRequire|require\('@playwright|registry\/index\.js'\)/)
    expect(fixture).not.toMatch(/recordHar|recordVideo|\.tracing\.|\.screenshot\(|\.attach\(/)
    expect(runner).not.toMatch(/@playwright\/test\/cli|--config|--grep/)
    expect(runner).toContain('privateOutputFiles: quarantine')
    expect(runner).toContain('cwd: root, env, timeoutMs:')
    expect(runner).toContain("assertNativeQuarantine(runtime, 'parent')")
    expect(config).not.toContain('webServer:')
    expect(config).not.toContain('__dirname')
    expect(config).not.toContain('MCP_NATIVE_CANARIES,')
    expect(runner).not.toContain('startOwnedBackend(')
  })
  it('keeps both entrypoints inert on import and shares the same isolated credential owner', () => {
    for (const [path, mode] of [
      ['client/test/e2e/mcp-native-operations.spec.ts', 'native-browser'],
      ['client/test/e2e/mcp-native-privacy-guard.spec.ts', 'privacy-guard'],
    ]) {
      const text = source(path)
      expect(text).toContain('resolve(process.argv[1]) === fileURLToPath(import.meta.url)')
      expect(text).toContain(`executeNativeLibraryIsolate('${mode}')`)
      expect(text).not.toMatch(/@playwright\/test|test\(/)
      expect(text).not.toMatch(/^import .*mcp-native-fixture/m)
      expect(text).not.toContain('mcp-native/browser.mjs')
      expect(text.indexOf(`verifyPrivateCaptureEntry('${mode}')`))
        .toBeLessThan(text.indexOf("await import('./helpers/mcp-native-fixture.ts')"))
    }
    expect(source('client/test/e2e/helpers/mcp-native-reporter.ts')).toContain('Reporter filtering cannot protect')
  })
  it('shares canonical selection and validates the original owned runtime before source verification and import', () => {
    const bootstrap = source('scripts/mcp-native/capture-bootstrap.mjs')
    const runner = source('scripts/mcp-native/browser.mjs')
    expect(bootstrap).toContain('export const nativeRequirements = Object.freeze([')
    expect(bootstrap).toContain('export const nativeCaseBatches = Object.freeze({')
    expect(bootstrap).toContain('export const nativeRunnerLimits = Object.freeze({')
    expect(runner).not.toContain('export const nativeRequirements =')
    expect(runner).not.toContain('export const nativeCaseBatches =')
    expect(runner).not.toContain('export const nativeRunnerLimits =')
    expect(runner).toContain('parseCaptureBrowserArguments(args, environment)')
    expect(runner).toContain('assertCaptureRuntime(runtime)')
    expect(runner).toContain('assertCaptureQuarantine(runtime, 1, 2)')
    const admission = bootstrap.slice(bootstrap.indexOf('export function verifyPrivateCaptureEntry(mode)'))
    for (const check of ['readPrivateOwnedRuntime(mode)', 'assertCaptureRuntime(owned)', 'requirePrivateLifetime(owned)',
      'assertCaptureQuarantine(owned, 1, 2)', 'requireUnclaimedRuntime(owned)']) {
      expect(admission.indexOf(check)).toBeGreaterThanOrEqual(0)
      expect(admission.indexOf(check)).toBeLessThan(admission.indexOf('readPinnedChromiumInstallation()'))
    }
    expect(admission.indexOf('verifyCaptureSourceInputs()')).toBeLessThan(admission.indexOf('recheckPrivateAdmission(admission, true)'))
    expect(admission.indexOf('recheckPrivateAdmission(admission, true)')).toBeLessThan(admission.indexOf('privateAdmission = admission'))
    expect(bootstrap).toContain('privateAdmissionFailed = true')
    expect(bootstrap).toContain('runtime.owner.started <= now && runtime.owner.deadline > now')
    expect(bootstrap).toContain('owner.deadline === owner.started +')
    expect(bootstrap).toContain("['owner', 'quarantine.owner'].includes(name)")
    expect(bootstrap).toContain("stat.nlink === 1 && stat.uid === process.getuid()")
    expect(bootstrap).toContain('seen.size === 2')
    expect(bootstrap).toContain('stat.size === 0')
    expect(bootstrap).not.toContain('setTimeout(')
  })
  it('separates strict controller policy from the zero-argument, original private-runtime bookmark', () => {
    const bootstrap = source('scripts/mcp-native/capture-bootstrap.mjs')
    const runner = source('scripts/mcp-native/browser.mjs')
    const controller = bootstrap.slice(bootstrap.indexOf('export function readCaptureChromiumInstallation()'),
      bootstrap.indexOf('let privateAdmission'))
    expect(controller).toContain("homedir() === nativeAccountHome() && !Object.hasOwn(process.env, 'PLAYWRIGHT_BROWSERS_PATH')")
    expect(controller).not.toContain('MCP_NATIVE_MODE')
    expect(bootstrap).not.toContain('const isolated =')
    expect(bootstrap).toContain('export function readVerifiedPrivateCaptureRuntime()')
    expect(bootstrap).toContain('arguments.length === 0 && privateAdmission && !privateAdmissionFailed')
    expect(bootstrap).toContain('recheckPrivateAdmission(privateAdmission, false)')
    expect(runner).toContain('checkedCapture(readVerifiedPrivateCaptureRuntime,')
    expect(runner).toContain('requireNative(runtime === admitted,')
    const readRuntime = runner.slice(runner.indexOf('export function readBrowserRuntime('),
      runner.indexOf('export async function scanBrowserOutputs'))
    expect(readRuntime).not.toContain('installedNativeChromium(')
    expect(readRuntime).not.toContain('readCaptureChromiumInstallation(')
    expect(readRuntime).toContain('requireNativePrivacyExecution()')
    expect(readRuntime).toContain('requireNativeExecution(id)')
  })
  it('separates neutral candidate publication permission from unresolved runtime qualification', () => {
    const runner = source('scripts/mcp-native/browser.mjs')
    expect(runner).toContain('nativeExecutionLease = Object.freeze({ privacy_guard: true, native_browser: false })')
    expect(runner).toContain('nativePrivacySourceGates = Object.freeze({ credential_isolate: false, browser_artifact_observability: false })')
    const publication = runner.slice(runner.indexOf('export async function writeNativeCompletion('),
      runner.indexOf('export function validateNativeCompletion('))
    expect(publication).toMatch(/^export async function writeNativeCompletion\(runtime, value, privateValues\) \{\n  await assertBrowserRuntime\(runtime\)/)
    expect(publication).toContain("if (runtime.owner.selection.mode === 'privacy-guard') requireNativePrivacyExecution()")
    expect(publication).toContain('else requireNativeArtifactObservation()')
    expect(publication).not.toContain('process.env')
    expect(publication).not.toContain('readVerifiedPrivateCaptureRuntime')
    const checks = [
      'await assertBrowserRuntime(runtime)',
      "if (runtime.owner.selection.mode === 'privacy-guard')",
      "assertNativeQuarantine(runtime, 'isolate')",
      'verifyCaptureSourceInputs()',
      'validateNativeCompletion(value, runtime.owner.selection)',
      'bytes.length <= 32768 && !containsPrivateValue(bytes, privateValues)',
      "await writeFile(join(runtime.path, 'completion.json'), bytes, { flag: 'wx', mode: 0o600 })",
      'await scanBrowserOutputs(runtime, privateValues)',
    ]
    for (const [index, check] of checks.entries()) {
      expect(publication.indexOf(check)).toBeGreaterThanOrEqual(0)
      if (index) expect(publication.indexOf(check)).toBeGreaterThan(publication.indexOf(checks[index - 1]))
    }
    expect(runner).toContain('unresolved_source_gates: Object.keys(nativePrivacySourceGates).filter(name => !nativePrivacySourceGates[name])')
    expect(runner).toContain("requireNative(nativeExecutionLease.native_browser, 'native-execution-gates-unresolved')")
    expect(runner).toContain("requireNative(nativePrivacySourceGates.credential_isolate, 'native-credential-ipc-unqualified')")
  })
  it('publishes only after true cleanup and private scans, with closed separate source/timing claims', () => {
    const fixture = source('client/test/e2e/helpers/mcp-native-fixture.ts')
    expect(fixture).toContain('await backend.healthy()')
    expect(fixture).toContain('if (failed || interrupted || retaining || !stopped) return 1')
    expect(fixture.indexOf('if (failed || interrupted || retaining || !stopped) return 1'))
      .toBeLessThan(fixture.indexOf('await writeNativeCompletion(runtime,'))
    expect(fixture).toContain("true_peak: 'not_claimed'")
    expect(fixture).toContain("audit_boundary: 'frontend-first-party-defaults-backend-audit-disabled'")
    expect(fixture).toContain('const runtimeUntil = nativeRuntimeDeadline(runtime.owner.deadline, performance.now(), Date.now())')
    expect(fixture).toContain("const workUntil = runtimeUntil - (mode === 'privacy-guard' ? 45000 : nativeRunnerLimits.cleanupMs)")
    expect(fixture).toContain('setTimeout(() => process.exit(2)')
    expect(fixture).toContain('nitroStarted - buildStarted <= 600000')
    expect(fixture).toContain('performance.now() - backendStarted - (nitroStarted - buildStarted) <= 180000')
    expect(fixture).toContain("kind: 'mcp-native-library-completion-v3'")
    expect(fixture).toContain('capture_profile: nativeCaptureProfile')
    const runner = source('scripts/mcp-native/browser.mjs')
    expect(runner).toContain("value.kind === 'mcp-native-library-completion-v3'")
    expect(runner).toContain('validateNativeCaptureProfile(value.capture_profile)')
    expect(runner).toContain('verifyCaptureSourceInputs()')
    expect(runner).toContain('bytes.length <= 32768')
    expect(fixture).toContain('for (const mobile of [false, true])')
    const observer = source('client/test/e2e/helpers/mcp-native-observer.ts')
    expect(observer.match(/const capture = observeNativeCaptureEvents\(context\)/g)).toHaveLength(2)
    const bootstrap = source('scripts/mcp-native/capture-bootstrap.mjs')
    expect(bootstrap).toContain('before.size <= 32768')
    expect(bootstrap).not.toMatch(/^import .* from ['"](?!node:)/m)
    expect(bootstrap).not.toMatch(/spawn\(|execFile\(|writeFile|mkdir|import\(|createRequire/)
    expect(bootstrap).toContain('process.send === undefined && process.channel === undefined')
    expect(bootstrap).toContain('process.execArgv.length === 0')
    expect(bootstrap).toContain("Object.keys(process.env).sort().join(',')")
  })
  it('awaits the real source close promise and distinguishes submission CAS from definition revision changes', () => {
    const fixture = source('client/test/e2e/helpers/mcp-native-fixture.ts')
    const sourceActions = source('scripts/mcp-native/source-actions.mjs')
    expect(fixture).toContain('await source.close()')
    expect(sourceActions).toContain('closing = (active ?? Promise.resolve()).then(() => undefined).finally(() => { token = undefined })')
    expect(sourceActions).toContain('updated.form_revision === before.form_revision')
    expect(fixture).toContain('changed.after.form_revision === changed.before.form_revision')
    expect(fixture).not.toContain('changed.after.form_revision === changed.before.form_revision + 1')
    expect(fixture).toContain('changed.after.submission_revision === changed.before.submission_revision + 1')
    expect(fixture).toContain('changed.after.etag !== changed.before.etag')
    expect(fixture).toContain('changed.after.revision === changed.before.revision + 1')
    expect(fixture).toContain('await closeNativeCaseResources(cleanups)')
    expect(fixture).toContain('requireNativeQuiescence(activeCaseCleanup, cleanupUntil)')
    expect(fixture).toContain('beginRetainedNativeOwnerShutdown(backend, activeCaseCleanup, cleanupUntil, primaryFailure,')
    expect(fixture).toContain('const observed: unknown = owner.retainedCleanupUntil()')
  })
  it('recognizes only the fixed intentional failure prefix, including Playwright Error formatting', () => {
    expect(isNeutralIntentionalError('MCP_NATIVE_GUARD_INTENTIONAL_FAILURE:public')).toBe(true)
    expect(isNeutralIntentionalError('Error: MCP_NATIVE_GUARD_INTENTIONAL_FAILURE:public')).toBe(true)
    expect(isNeutralIntentionalError('Error: browser launch failed')).toBe(false)
    expect(isNeutralIntentionalError('unrelated MCP_NATIVE_GUARD_INTENTIONAL_FAILURE:public')).toBe(false)
    expect(isNeutralIntentionalError(undefined)).toBe(false)
  })
  it('preserves every historical harness byte', () => {
    expect(() => execFileSync('/usr/bin/git', ['diff', '--exit-code',
      '1e3afcbffca4320b70d4c4bd4119d39b46ce584c', '--',
      'client/test/e2e/helpers/mcp-live.ts', 'client/test/e2e/mcp-live-connections.spec.ts',
      'client/test/e2e/helpers/mcp-live-reporter.ts', 'client/playwright.mcp-live.config.ts',
      'scripts/mcp-live/browser.mjs', 'scripts/mcp-live/frontend.mjs',
    ], { cwd: root, stdio: 'pipe' })).not.toThrow()
  })
  it('never implements a source mutation, clock override, fake callback or UI token injection', () => {
    const paths = [
      'client/test/e2e/helpers/mcp-native-fixture.ts',
      'client/test/e2e/helpers/mcp-native-ui.ts',
      'client/test/e2e/mcp-native-operations.spec.ts',
    ]
    for (const path of paths) {
      expect(source(path)).not.toMatch(/\.route\(|\.fulfill\(|addCookies|storageState|setSystemTime|page\.clock|setToken|dispatchEvent/)
    }
    expect(source('client/test/e2e/mcp-native-operations.spec.ts')).not.toMatch(/test\.(skip|fixme|fail)\(/)
    expect(source('scripts/mcp-native/frontend.mjs')).not.toMatch(/e2e-runtime-guard|NODE_TLS_REJECT_UNAUTHORIZED|reuseBuild/)
  })
})
