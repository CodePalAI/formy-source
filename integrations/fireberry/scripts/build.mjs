#!/usr/bin/env node
/*
 * Builds the three components (each a self-contained site at its own
 * origin) with the env of the chosen target, then checks the size budget.
 *   node scripts/build.mjs                    the private app (needs the Formy URLs below)
 *   node scripts/build.mjs --target dev       against the local Formy stack
 *   node scripts/build.mjs --target check     CI's build check: placeholder URLs, never deployable
 *
 * Every target but dev needs VITE_FORMY_API_BASE and VITE_FORMY_APP_URL as
 * absolute https URLs, from the environment or a git-ignored
 * .env.production(.local); the build stops without them rather than ship
 * components that call nowhere. The URLs are not secrets: they end up in
 * the bundle. dist/build.json records what was built, and
 * scripts/manifest.mjs refuses to package a build made for another target.
 */
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import config from '../app.config.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)

// Whatever dist/ held stops being a known build the moment a build starts:
// one that fails halfway leaves a mix, which must never be packaged under
// the old stamp. The stamp is written again only when every component built.
rmSync(resolve(root, 'dist/build.json'), { force: true })
const targetIndex = args.indexOf('--target')
const target = targetIndex >= 0 ? args[targetIndex + 1] : 'private'
const mode = config.modes[target]
if (!mode) {
  console.error(`build: unknown target ${target}`)
  process.exit(1)
}

/** The placeholder CI builds with: the reserved .invalid domain, so nothing built from it can reach anything. */
const CHECK_URLS = { api: 'https://formy.invalid/api', app: 'https://formy.invalid' }

function resolveUrls(buildTarget, env) {
  if (buildTarget === 'check') return CHECK_URLS
  const api = (env.VITE_FORMY_API_BASE ?? '').trim()
  const app = (env.VITE_FORMY_APP_URL ?? '').trim()
  if (buildTarget === 'dev') return { api, app }
  const https = (value) => {
    try {
      return new URL(value).protocol === 'https:'
    } catch {
      return false
    }
  }
  if (!https(api) || !https(app)) {
    throw new Error(`--target ${buildTarget} needs VITE_FORMY_API_BASE and VITE_FORMY_APP_URL as https URLs (got "${api}" and "${app}"); see "Register and release" in docs/fireberry-integration-runbook.md`)
  }
  return { api, app }
}

const env = { ...loadEnv(mode, root, 'VITE_'), ...process.env }

// A production build never carries the sample-only guard: it would refuse
// every write to real cards, and a smoke test on "(דוגמה)" cards would not
// notice. src/core/env.ts ignores the flag in production mode anyway; asking
// for it here is a mistake to stop at, from .env, .env.local, .env.production*
// or the shell alike.
if (target !== 'dev' && String(env.VITE_FIREBERRY_SAMPLE_ONLY ?? '').trim() === '1') {
  console.error(`build: --target ${target} must not be built with VITE_FIREBERRY_SAMPLE_ONLY=1 (it is for development builds only; set it in .env.development.local)`)
  process.exit(1)
}

let urls
try {
  urls = resolveUrls(target, env)
} catch (error) {
  console.error(`build: ${error.message}`)
  process.exit(1)
}

for (const component of ['side', 'record', 'global']) {
  const result = spawnSync(process.execPath, [resolve(root, 'node_modules/vite/bin/vite.js'), 'build', '--mode', mode, '--logLevel', 'warn'], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      COMPONENT: component,
      VITE_FORMY_API_BASE: urls.api,
      VITE_FORMY_APP_URL: urls.app,
      VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true',
    },
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

writeFileSync(resolve(root, 'dist/build.json'), `${JSON.stringify({ target, mode, api: urls.api, app: urls.app, built_at: new Date().toISOString() }, null, 2)}\n`)

const budget = spawnSync(process.execPath, [resolve(root, 'scripts/budget.mjs')], { cwd: root, stdio: 'inherit' })
process.exit(budget.status ?? 1)
