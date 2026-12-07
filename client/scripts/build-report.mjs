import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GCProfiler, getHeapStatistics } from 'node:v8'

// What the client build leaves for the deploy to report, in the image as
// /app/build-report.json: the build runs inside `docker build`, whose output
// GitHub does not read for annotations.
//
// How close each build came to its heap limit. The client image build ran out
// of heap twice on 2026-11-02/03 with no warning before: the client had grown
// by about 600 MiB live since 2026-10-17, one module at a time. Each build now
// records its largest live heap, the size left after a full (mark-compact)
// collection, which is what infra/README.md ("Client build performance")
// measures with --trace-gc, and the deploy warns once one tops
// HEAP_WARNING_SHARE of V8's heap limit (5,824 MiB for
// --max-old-space-size=5632). The commits whose deploys ran out of heap
// peaked at 79-82% of it when built locally, so the warning starts below that.
//
// V8's GCProfiler reports the heap after every collection without a flag. It
// keeps that record as JSON outside the JS heap, about 4 KB a collection, so
// the watch reads and drops it every few seconds rather than once at the end.
//
// Whether Sentry got the release's source maps (scripts/sentry-sourcemaps.mjs).
// An upload that failed leaves the release without symbolicated stack traces,
// and used to say so only in the build log.
export const HEAP_WARNING_SHARE = 0.75
export const BUILD_REPORT_FILE = 'build-report.json'
const MiB = 1024 * 1024
const FLUSH_MS = 5000

export function livePeak(statistics) {
  let peak = 0
  for (const entry of statistics ?? []) {
    if (entry?.gcType !== 'MarkSweepCompact') continue
    peak = Math.max(peak, entry.afterGC?.heapStatistics?.usedHeapSize ?? 0)
  }
  return peak
}

export function createHeapWatch({
  createProfiler = () => new GCProfiler(),
  heapLimit = () => getHeapStatistics().heap_size_limit,
  flushMs = FLUSH_MS,
  onRecord = () => {},
} = {}) {
  let build
  let profiler
  let peak = 0
  let timer
  const collect = () => {
    if (!profiler) return
    const current = profiler
    profiler = undefined
    peak = Math.max(peak, livePeak(current.stop()?.statistics))
  }
  const restart = () => {
    collect()
    profiler = createProfiler()
    profiler.start()
  }
  const watch = {
    begin(name) {
      watch.end()
      build = name
      peak = 0
      restart()
      timer = setInterval(restart, flushMs)
      timer.unref?.()
    },
    end() {
      if (!build) return null
      clearInterval(timer)
      collect()
      const record = {
        build,
        peakMiB: peak ? Math.round(peak / MiB) : null,
        limitMiB: Math.round(heapLimit() / MiB),
      }
      build = undefined
      onRecord(record)
      return record
    },
  }
  return watch
}

export function describeHeapRecord({ build, peakMiB, limitMiB }) {
  if (!peakMiB) return `The ${build} build ran no full collection, so its live heap is unknown.`
  const share = Math.round((peakMiB / limitMiB) * 100)
  return `The ${build} build's live heap peaked at ${peakMiB.toLocaleString('en-US')} MiB, ${share}% of its ${limitMiB.toLocaleString('en-US')} MiB limit.`
}

// Where a build's stages leave their records for scripts/build.mjs: beside the
// private handoff they already share.
export function heapRecordsPath(identityPath) {
  return join(dirname(identityPath), 'heap.jsonl')
}

// Starts watching one Rollup build, which the watch then charges until the next
// build starts or the stage ends: what Nuxt does once a Vite build has written
// its output (collecting the build cache, Nitro's preparation) can take more
// than the build did.
export function heapWatchPlugin(watch, build) {
  return {
    name: 'formy:heap-watch',
    buildStart() {
      watch.begin(build)
    },
  }
}

// What one build stage records: a line in the build log, and a line in the
// file the build's other stages and scripts/build.mjs share.
export function heapRecorder(path, log = console.log) {
  return (record) => {
    log(`[build] ${describeHeapRecord(record)}`)
    if (path) appendFileSync(path, `${JSON.stringify(record)}\n`)
  }
}

export function readHeapRecords(path) {
  if (!path || !existsSync(path)) return []
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

// Into the build output, so the image carries it: /app/build-report.json.
export function writeBuildReport(outputDir, { heap = [], sentry = null } = {}) {
  const report = { heap: { warningShare: HEAP_WARNING_SHARE, builds: heap }, sentry }
  writeFileSync(join(outputDir, BUILD_REPORT_FILE), `${JSON.stringify(report, null, 2)}\n`)
}

export function heapWarnings(heap) {
  const share = heap?.warningShare ?? HEAP_WARNING_SHARE
  return (heap?.builds ?? [])
    .filter(({ peakMiB, limitMiB }) => peakMiB && limitMiB && peakMiB / limitMiB >= share)
    .map((record) => `${describeHeapRecord(record)} Builds have run out of heap not far above this; see "Client build performance" in infra/README.md for how to find what grew.`)
}

// What sentry-sourcemaps.mjs did, for the report: `client` is the vue phase's
// injectClientDebugIds outcome, `result` finishSourceMaps's.
export function sentryOutcome(result, token, client = null) {
  const injected = Boolean(client?.injected) && Boolean(result?.serverInjected)
  return {
    token: Boolean(token),
    injected,
    clientInjected: Boolean(client?.injected),
    ...(client?.missing ? { clientMissing: client.missing } : {}),
    serverInjected: Boolean(result?.serverInjected),
    uploaded: Boolean(token) && Boolean(result?.uploaded),
    ...(result?.uploadAttempts ? { attempts: result.uploadAttempts } : {}),
    ...(result?.uploadError ? { error: result.uploadError } : {}),
  }
}

function missingIds(sentry) {
  const client = sentry.clientMissing ? `client scripts (${sentry.clientMissing} files without their id)` : 'client scripts'
  return [!sentry.clientInjected && client, !sentry.serverInjected && 'server scripts'].filter(Boolean).join(' and ')
}

// Annotations for the deploy, as [level, title, message].
export function reportAnnotations(report) {
  const annotations = heapWarnings(report?.heap).map((message) => ['warning', 'Client build heap', message])
  const sentry = report?.sentry
  if (!sentry) {
    annotations.push(['warning', 'Sentry source maps', 'The client build did not say whether Sentry got its source maps; check the build log for "[sentry]".'])
    return annotations
  }
  if (!sentry.injected) {
    annotations.push(['warning', 'Sentry source maps', `This release's ${missingIds(sentry)} did not all get debug ids, so Sentry cannot resolve their stack traces to source. Check the build log for "[sentry]".`])
  }
  if (!sentry.token) {
    annotations.push(['notice', 'Sentry source maps', 'SENTRY_AUTH_TOKEN is not set, so this release\'s source maps were not uploaded.'])
  } else if (!sentry.uploaded) {
    annotations.push(['warning', 'Sentry source maps', `This release's source maps did not upload${sentry.attempts ? ` after ${sentry.attempts} attempts` : ''}${sentry.error ? ` (${sentry.error})` : ''}, so Sentry cannot resolve its stack traces to source. The deploy went on: Sentry never blocks it.`])
  }
  return annotations
}

function summaryLines(report) {
  const builds = report?.heap?.builds ?? []
  const rows = builds.map(({ build, peakMiB, limitMiB }) => `| ${build} | ${peakMiB ?? 'n/a'} | ${limitMiB} | ${peakMiB ? `${Math.round((peakMiB / limitMiB) * 100)}%` : 'n/a'} |`)
  const sentry = report?.sentry
  const maps = !sentry ? 'unknown'
    : !sentry.injected ? `**debug ids missing** from the ${missingIds(sentry)}`
      : !sentry.token ? 'debug ids injected; not uploaded (no SENTRY_AUTH_TOKEN)'
        : sentry.uploaded ? `uploaded${sentry.attempts > 1 ? ` on attempt ${sentry.attempts}` : ''}`
          : `**not uploaded**${sentry.error ? `: ${sentry.error}` : ''}`
  return [
    '### Client build',
    '',
    `Sentry source maps: ${maps}`,
    '',
    '| Build | Live heap peak (MiB) | Heap limit (MiB) | Share |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
  ]
}

// For the deploy: the report as workflow annotations and a step summary.
// Never fails: a missing or unreadable report is a notice.
export function annotate(text, { log = console.log, summaryPath = process.env.GITHUB_STEP_SUMMARY } = {}) {
  let report
  try {
    report = JSON.parse(text)
    if (!report || typeof report !== 'object' || !Array.isArray(report.heap?.builds)) throw new Error('not a build report')
  } catch {
    log('::notice title=Client build report::The client image has no readable build report (/app/build-report.json).')
    return 0
  }
  for (const [level, title, message] of reportAnnotations(report)) log(`::${level} title=${title}::${message}`)
  const summary = summaryLines(report).join('\n')
  if (summaryPath) appendFileSync(summaryPath, `${summary}\n`)
  else log(summary)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === 'annotate') {
  process.exitCode = annotate(readFileSync(0, 'utf8'))
}
