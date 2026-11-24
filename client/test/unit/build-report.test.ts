import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BUILD_REPORT_FILE,
  HEAP_WARNING_SHARE,
  annotate,
  createHeapWatch,
  heapRecorder,
  heapRecordsPath,
  heapWarnings,
  heapWatchPlugin,
  livePeak,
  readHeapRecords,
  reportAnnotations,
  sentryOutcome,
  writeBuildReport,
} from '../../scripts/build-report.mjs'
import { workflowJob, workflowStep, workflowStepCommand } from '../utils/workflow'

const clientRoot = resolve(__dirname, '../..')
const MiB = 1024 * 1024
const fixtures: string[] = []

afterEach(() => {
  vi.useRealTimers()
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'formy-build-report-'))
  fixtures.push(root)
  return root
}

const gcEntry = (gcType: string, usedMiB: number) => ({ gcType, afterGC: { heapStatistics: { usedHeapSize: usedMiB * MiB } } })

// A GCProfiler stand-in: each instance reports the collections queued for it.
function profilers(...batches: ReturnType<typeof gcEntry>[][]) {
  const made: Array<{ started: boolean, stopped: boolean }> = []
  const create = () => {
    const statistics = batches[made.length] ?? []
    const profiler = { started: false, stopped: false, start() { profiler.started = true }, stop() { profiler.stopped = true; return { statistics } } }
    made.push(profiler)
    return profiler
  }
  return { create, made }
}

describe('the live heap each build reaches', () => {
  it('is the largest heap left after a full collection, not after a scavenge', () => {
    expect(livePeak([gcEntry('Scavenge', 5000), gcEntry('MarkSweepCompact', 3000), gcEntry('MarkSweepCompact', 3500), gcEntry('IncrementalMarking', 4900)])).toBe(3500 * MiB)
    expect(livePeak([])).toBe(0)
    expect(livePeak(undefined)).toBe(0)
  })

  it('reads the profiler every few seconds, and records the build once it ends', () => {
    vi.useFakeTimers()
    const { create, made } = profilers([gcEntry('MarkSweepCompact', 2100)], [gcEntry('MarkSweepCompact', 3900), gcEntry('Scavenge', 4800)], [gcEntry('MarkSweepCompact', 3700)])
    const records: unknown[] = []
    const watch = createHeapWatch({ createProfiler: create, heapLimit: () => 5680 * MiB, flushMs: 1000, onRecord: record => records.push(record) })
    watch.begin('client')
    expect(made).toHaveLength(1)
    vi.advanceTimersByTime(2000)
    expect(made).toHaveLength(3)
    expect(made.slice(0, 2).every(profiler => profiler.stopped)).toBe(true)
    expect(watch.end()).toEqual({ build: 'client', peakMiB: 3900, limitMiB: 5680 })
    expect(made.every(profiler => profiler.started && profiler.stopped)).toBe(true)
    // Once ended, nothing runs on.
    vi.advanceTimersByTime(5000)
    expect(made).toHaveLength(3)
    expect(watch.end()).toBeNull()
    expect(records).toEqual([{ build: 'client', peakMiB: 3900, limitMiB: 5680 }])
  })

  it('keeps each build apart, and says when one ran no full collection', () => {
    const { create } = profilers([gcEntry('MarkSweepCompact', 4000)], [gcEntry('Scavenge', 100)])
    const records: unknown[] = []
    const watch = createHeapWatch({ createProfiler: create, heapLimit: () => 5680 * MiB, onRecord: record => records.push(record) })
    // Each build is charged until the next one starts, or the stage ends.
    heapWatchPlugin(watch, 'client').buildStart()
    heapWatchPlugin(watch, 'server').buildStart()
    expect(records).toEqual([{ build: 'client', peakMiB: 4000, limitMiB: 5680 }])
    watch.end()
    expect(records).toEqual([{ build: 'client', peakMiB: 4000, limitMiB: 5680 }, { build: 'server', peakMiB: null, limitMiB: 5680 }])
  })

  it('uses V8\'s own profiler by default, which reports full collections', () => {
    const watch = createHeapWatch()
    watch.begin('probe')
    const garbage = Array.from({ length: 1e5 }, (_, index) => ({ index }))
    ;(globalThis as { gc?: () => void }).gc?.()
    const record = watch.end()
    expect(garbage).toHaveLength(1e5)
    expect(record?.build).toBe('probe')
    expect(record?.limitMiB).toBeGreaterThan(0)
  })
})

const uploaded = { token: true, injected: true, clientInjected: true, serverInjected: true, uploaded: true }

describe('the build report the image carries', () => {
  it('collects every stage\'s heap records beside the build\'s private handoff, and writes them with the Sentry outcome into the output', () => {
    const root = fixture()
    const path = heapRecordsPath(join(root, 'identity.json'))
    expect(dirname(path)).toBe(root)
    const log = vi.fn()
    heapRecorder(path, log)({ build: 'client', peakMiB: 3724, limitMiB: 5824 })
    heapRecorder(path, log)({ build: 'Nitro', peakMiB: 3254, limitMiB: 5824 })
    expect(log).toHaveBeenCalledWith('[build] The client build\'s live heap peaked at 3,724 MiB, 64% of its 5,824 MiB limit.')
    const records = readHeapRecords(path)
    expect(records.map(({ build }) => build)).toEqual(['client', 'Nitro'])
    expect(readHeapRecords(join(root, 'absent.jsonl'))).toEqual([])
    writeBuildReport(root, { heap: records, sentry: uploaded })
    expect(JSON.parse(readFileSync(join(root, BUILD_REPORT_FILE), 'utf8'))).toEqual({ heap: { warningShare: HEAP_WARNING_SHARE, builds: records }, sentry: uploaded })
  })

  it(`warns from ${HEAP_WARNING_SHARE * 100}% of the heap limit, below where the builds that ran out of heap were`, () => {
    expect(HEAP_WARNING_SHARE).toBe(0.75)
    const builds = [
      { build: 'client', peakMiB: 4367, limitMiB: 5824 },
      { build: 'server', peakMiB: 4368, limitMiB: 5824 },
      { build: 'Nitro', peakMiB: null, limitMiB: 5824 },
    ]
    expect(heapWarnings({ builds })).toEqual([expect.stringMatching(/^The server build's live heap peaked at 4,368 MiB, 75% of its 5,824 MiB limit\. .*infra\/README\.md/)])
    // 89b6812a1 and dce6e3f98, whose deploys ran out of heap at 5632, built locally.
    for (const peakMiB of [4582, 4668, 4799]) expect(heapWarnings({ builds: [{ build: 'client', peakMiB, limitMiB: 5824 }] })).toHaveLength(1)
    // The client build since 2026-11-03.
    for (const peakMiB of [3724, 4121]) expect(heapWarnings({ builds: [{ build: 'client', peakMiB, limitMiB: 5824 }] })).toEqual([])
    // A report says which share it was written for.
    expect(heapWarnings({ warningShare: 0.9, builds: [{ build: 'client', peakMiB: 5000, limitMiB: 5824 }] })).toEqual([])
  })

  it('says whether Sentry got the source maps, loudly when it did not', () => {
    const client = { injected: true, scripts: 2, paired: 0, missing: 0 }
    expect(sentryOutcome({ serverInjected: true, uploaded: true }, 'token', client)).toEqual(uploaded)
    // Without a token the ids still go in: CI builds the bytes production ships.
    const tokenless = sentryOutcome({ serverInjected: true, uploaded: false }, null, client)
    expect(tokenless).toEqual({ token: false, injected: true, clientInjected: true, serverInjected: true, uploaded: false })
    expect(sentryOutcome({ serverInjected: true, uploaded: true }, 'token', null)).toMatchObject({ injected: false, clientInjected: false, serverInjected: true })
    const partial = sentryOutcome({ serverInjected: true, uploaded: true }, 'token', { injected: false, scripts: 9, paired: 0, missing: 3 })
    expect(partial).toEqual({ token: true, injected: false, clientInjected: false, clientMissing: 3, serverInjected: true, uploaded: true })
    const failed = sentryOutcome({ serverInjected: true, uploaded: false, uploadAttempts: 3, uploadError: 'sentry-cli sourcemaps upload exited with 1: sentry reported an error: gateway timeout (http status: 504)' }, 'token', client)
    expect(failed).toEqual({ token: true, injected: true, clientInjected: true, serverInjected: true, uploaded: false, attempts: 3, error: expect.stringContaining('(http status: 504)') })
    const heap = { warningShare: 0.75, builds: [] }
    expect(reportAnnotations({ heap, sentry: uploaded })).toEqual([])
    expect(reportAnnotations({ heap, sentry: failed })).toEqual([['warning', 'Sentry source maps', expect.stringMatching(/^This release's source maps did not upload after 3 attempts \(.*http status: 504\)\), so Sentry cannot resolve its stack traces/)]])
    expect(reportAnnotations({ heap, sentry: partial })).toEqual([['warning', 'Sentry source maps', "This release's client scripts (3 files without their id) did not all get debug ids, so Sentry cannot resolve their stack traces to source. Check the build log for \"[sentry]\"."]])
    expect(reportAnnotations({ heap, sentry: { token: true, injected: false, clientInjected: true, serverInjected: false, uploaded: true } })).toEqual([['warning', 'Sentry source maps', expect.stringMatching(/^This release's server scripts did not all get debug ids/)]])
    expect(reportAnnotations({ heap, sentry: tokenless })).toEqual([['notice', 'Sentry source maps', expect.stringContaining('SENTRY_AUTH_TOKEN is not set')]])
    expect(reportAnnotations({ heap, sentry: null })).toEqual([['warning', 'Sentry source maps', expect.stringContaining('did not say whether Sentry got its source maps')]])
  })

  it('becomes workflow annotations and a step summary, and never fails', () => {
    const root = fixture()
    const summaryPath = join(root, 'summary.md')
    const log = vi.fn()
    const report = {
      heap: { warningShare: 0.75, builds: [{ build: 'client', peakMiB: 5000, limitMiB: 5824 }, { build: 'server', peakMiB: 3200, limitMiB: 5824 }] },
      sentry: { token: true, injected: true, uploaded: true, attempts: 2 },
    }
    expect(annotate(JSON.stringify(report), { log, summaryPath })).toBe(0)
    expect(log.mock.calls.map(([line]) => line)).toEqual([expect.stringMatching(/^::warning title=Client build heap::The client build's live heap peaked at 5,000 MiB, 86% /)])
    const summary = readFileSync(summaryPath, 'utf8')
    expect(summary).toContain('Sentry source maps: uploaded on attempt 2')
    expect(summary).toContain('| server | 3200 | 5824 | 55% |')
    for (const text of ['', 'not json', '{"heap":{"builds":"none"}}', 'null']) {
      const notice = vi.fn()
      expect(annotate(text, { log: notice, summaryPath })).toBe(0)
      expect(notice).toHaveBeenCalledWith(expect.stringMatching(/^::notice title=Client build report::/))
    }
  })
})

describe('the deploy reports the client build', () => {
  const workflow = readFileSync(join(clientRoot, '../.github/workflows/deploy-prod.yml'), 'utf8')
  const buildClient = workflowJob(workflow, 'build-client')
  const command = workflowStepCommand(buildClient, 'Report the client build')

  function run(tops: Record<string, Record<string, string>>, platforms: string) {
    const root = fixture()
    const staging = join(root, 'staging')
    for (const [top, files] of Object.entries(tops)) {
      for (const [file, body] of Object.entries(files)) {
        mkdirSync(dirname(join(staging, top, file)), { recursive: true })
        writeFileSync(join(staging, top, file), body)
      }
    }
    mkdirSync(join(root, 'runner-temp'))
    mkdirSync(join(root, 'client/scripts'), { recursive: true })
    writeFileSync(join(root, 'client/scripts/build-report.mjs'), readFileSync(join(clientRoot, 'scripts/build-report.mjs')))
    const members = Object.keys(tops).flatMap(top => top === '.' ? Object.keys(tops[top]).map(file => file.split('/')[0]) : [top])
    const tar = spawnSync('tar', ['-cf', join(root, 'runner-temp/formy-client-rootfs.tar'), '-C', staging, ...new Set(members)], {
      env: { ...process.env, COPYFILE_DISABLE: '1' },
      encoding: 'utf8',
    })
    expect(tar.status, tar.stderr).toBe(0)
    const env = { ...process.env, RUNNER_TEMP: join(root, 'runner-temp'), IMAGE_PLATFORMS: platforms, GITHUB_STEP_SUMMARY: join(root, 'summary.md') }
    delete env.NODE_OPTIONS
    const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', command], { cwd: root, env, encoding: 'utf8', timeout: 20_000 })
    return { ...result, root }
  }

  const failedUpload = { token: true, injected: true, uploaded: false, attempts: 3, error: 'sentry-cli sourcemaps upload exited with 1: sentry reported an error: gateway timeout (http status: 504)' }
  const report = JSON.stringify({ heap: { warningShare: 0.75, builds: [{ build: 'client', peakMiB: 4900, limitMiB: 5824 }] }, sentry: failedUpload })

  it('runs between the build and the extraction that deletes the image\'s filesystem, and cannot fail the deploy', () => {
    const order = ['Build & push formy-client (retry)', 'Report the client build', 'Extract the public asset tree']
      .map(name => buildClient.indexOf(`      - name: ${name}\n`))
    expect(order.every(index => index > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    const step = workflowStep(buildClient, 'Report the client build')
    expect(step).toContain('continue-on-error: true')
    expect(step).toContain('timeout-minutes: 1')
  })

  it('warns from the report of a one-platform image, and puts it in the step summary', () => {
    const result = run({ '.': { 'app/build-report.json': report, 'app/server/index.mjs': 'server' } }, 'linux/arm64')
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toMatch(/^::warning title=Client build heap::The client build's live heap peaked at 4,900 MiB, 84% /m)
    expect(result.stdout).toMatch(/^::warning title=Sentry source maps::This release's source maps did not upload after 3 attempts /m)
    const summary = readFileSync(join(result.root, 'summary.md'), 'utf8')
    expect(summary).toContain('| client | 4900 | 5824 | 84% |')
    expect(summary).toContain('Sentry source maps: **not uploaded**: sentry-cli sourcemaps upload exited with 1')
  })

  it('reads the first listed platform\'s report from a multi-platform image', () => {
    const quiet = JSON.stringify({ heap: { warningShare: 0.75, builds: [{ build: 'client', peakMiB: 3000, limitMiB: 5824 }] }, sentry: uploaded })
    const result = run({ linux_amd64: { 'app/build-report.json': report }, linux_arm64: { 'app/build-report.json': quiet } }, 'linux/amd64, linux/arm64')
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('::warning title=Client build heap::')
  })

  it('notes an image without a report', () => {
    const result = run({ '.': { 'app/server/index.mjs': 'server' } }, 'linux/arm64')
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('::notice title=Client build report::The client image has no build report (app/build-report.json).')
  })
})
