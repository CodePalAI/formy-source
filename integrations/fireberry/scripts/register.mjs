#!/usr/bin/env node
/*
 * Registers an app in the Fireberry organization the CLI is signed in to
 * (`fireberry login`), without the CLI's interactive prompts, then pushes,
 * deploys and installs it. Run once per target; afterwards `fireberry push`
 * from build/<target> updates the components.
 *
 *   node scripts/register.mjs --target dev      creates ids/dev.json if missing
 *
 * Never use this for the marketplace: publishing is a separate, approved step.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from '../app.config.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const target = args[args.indexOf('--target') + 1]
if (!target || target === 'marketplace') {
  console.error('register: pass --target dev or --target private (the marketplace is never registered from here)')
  process.exit(1)
}

const idsFile = join(root, 'ids', `${target}.json`)
if (!existsSync(idsFile)) {
  mkdirSync(join(root, 'ids'), { recursive: true })
  const ids = { app: randomUUID(), components: Object.fromEntries(config.components.map((c) => [c.key, randomUUID()])) }
  writeFileSync(idsFile, `${JSON.stringify(ids, null, 2)}\n`)
  console.log(`register: wrote ids/${target}.json`)
}

const run = (command, commandArgs, cwd = root) => {
  const result = spawnSync(command, commandArgs, { cwd, stdio: 'inherit', env: process.env })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(process.execPath, [join(root, 'scripts/build.mjs'), '--target', target])
run(process.execPath, [join(root, 'scripts/manifest.mjs'), '--target', target])

const out = join(root, 'build', target)
const { getManifest } = await import(join(root, 'node_modules/@fireberry/cli/dist/utils/components.utils.js'))
const { createApp } = await import(join(root, 'node_modules/@fireberry/cli/dist/api/requests.js'))
const previous = process.cwd()
process.chdir(out)
const manifest = await getManifest()
try {
  await createApp(manifest)
  console.log(`register: created app ${manifest.app.id}`)
} catch (error) {
  const status = error?.response?.status
  if (status === 409 || /exist/i.test(JSON.stringify(error?.response?.data ?? ''))) {
    console.log('register: the app already exists; pushing a new version')
  } else {
    console.error('register: create failed', status, JSON.stringify(error?.response?.data ?? error?.message))
    process.exit(1)
  }
}
process.chdir(previous)

const cli = join(root, 'node_modules/.bin/fireberry')
run(cli, ['push'], out)
run(cli, ['deploy'], out)
run(cli, ['install'], out)
console.log(`register: ${manifest.app.name} is installed. Start debugging a component with:\n  (cd build/${target} && npx fireberry debug <componentId> localhost:5181)`)
