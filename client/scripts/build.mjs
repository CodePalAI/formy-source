import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { constants, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { heapRecordsPath, heapWarnings, readHeapRecords, sentryOutcome, writeBuildReport } from './build-report.mjs'
import { finishSourceMaps, sentryToken } from './sentry-sourcemaps.mjs'

const args = process.argv.slice(2)
const inspection = args.some((arg) => ['--help', '-h', '--version', '-v'].includes(arg))
const directory = mkdtempSync(join(tmpdir(), 'formy-build-'))
const identityPath = join(directory, 'identity.json')
const stageScript = fileURLToPath(new URL('./build-stage.mjs', import.meta.url))
const nuxtScript = fileURLToPath(new URL('../node_modules/nuxt/bin/nuxt.mjs', import.meta.url))
const environment = { ...process.env }
let activeChild
let interruptedSignal
let killTimer
let result = { code: 0, signal: null }

function interrupt(signal) {
  interruptedSignal ||= signal
  const child = activeChild
  if (!child) return
  child.kill(signal)
  if (!killTimer) {
    killTimer = setTimeout(() => {
      if (activeChild === child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    }, 5000).unref()
  }
}

const signalHandlers = new Map(['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => [signal, () => interrupt(signal)]))
for (const [signal, handler] of signalHandlers) process.on(signal, handler)

function runChild(childArgs) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...process.execArgv, ...childArgs], {
      stdio: 'inherit',
      env: environment,
    })
    activeChild = child
    child.once('error', reject)
    child.once('close', (code, signal) => {
      activeChild = undefined
      clearTimeout(killTimer)
      killTimer = undefined
      if (code === null && !signal) reject(new Error('The build process exited without a status.'))
      else resolve({ code, signal })
    })
  })
}

try {
  if (inspection) {
    result = await runChild([nuxtScript, 'build', ...args])
  } else {
    for (const phase of ['vue', 'nitro']) {
      if (interruptedSignal) break
      console.log(`[build] Starting isolated ${phase} phase`)
      result = await runChild([stageScript, phase, identityPath, ...args])
      if (result.code !== 0 || result.signal) break
    }
    if (!interruptedSignal && result.code === 0 && !result.signal) {
      const output = fileURLToPath(new URL('../.output', import.meta.url))
      const report = {}
      // How close each build came to its heap limit (scripts/build-report.mjs).
      try {
        report.heap = readHeapRecords(heapRecordsPath(identityPath))
        for (const warning of heapWarnings({ builds: report.heap })) console.warn(`[build] ${warning}`)
      } catch (error) {
        console.warn('[build] heap records not read:', error instanceof Error ? error.message : String(error))
      }
      // Sentry's debug ids, the client's compressed copies made again and the
      // maps' upload, once both phases have exited and their heaps are gone.
      // Never fails the build (scripts/sentry-sourcemaps.mjs).
      try {
        report.sentry = sentryOutcome(await finishSourceMaps(output), sentryToken())
      } catch (error) {
        console.warn('[sentry] source maps not finished:', error instanceof Error ? error.message : String(error))
        report.sentry = sentryOutcome({ uploadError: error instanceof Error ? error.message : String(error) }, sentryToken())
      }
      // For the deploy to report: the build runs inside `docker build`.
      try {
        writeBuildReport(output, report)
      } catch (error) {
        console.warn('[build] build report not written:', error instanceof Error ? error.message : String(error))
      }
    }
  }
} finally {
  clearTimeout(killTimer)
  for (const [signal, handler] of signalHandlers) process.off(signal, handler)
  rmSync(directory, { recursive: true, force: true })
}

const signal = interruptedSignal || result.signal
process.exitCode = signal ? 128 + constants.signals[signal] : result.code
