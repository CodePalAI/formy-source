#!/usr/bin/env node
/*
 * The three component dev servers (5181-5183) and the local Fireberry
 * stand-in (5180), together, stopped together with Ctrl+C.
 */
import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const vite = resolve(root, 'node_modules/vite/bin/vite.js')
const servers = [
  { name: 'side', args: ['--port', '5181', '--strictPort'], env: { COMPONENT: 'side' } },
  { name: 'record', args: ['--port', '5182', '--strictPort'], env: { COMPONENT: 'record' } },
  { name: 'global', args: ['--port', '5183', '--strictPort'], env: { COMPONENT: 'global' } },
  { name: 'host', args: ['--config', 'dev/vite.host.config.ts'], env: {} },
]

const children = servers.map(({ name, args, env }) => {
  const child = spawn(process.execPath, [vite, ...args], {
    cwd: root,
    env: { ...process.env, ...env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const prefix = `[${name}] `
  child.stdout.on('data', (chunk) => process.stdout.write(String(chunk).split('\n').filter(Boolean).map((l) => prefix + l).join('\n') + '\n'))
  child.stderr.on('data', (chunk) => process.stderr.write(String(chunk).split('\n').filter(Boolean).map((l) => prefix + l).join('\n') + '\n'))
  return child
})

const stop = () => {
  for (const child of children) child.kill('SIGTERM')
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const child of children) child.on('exit', (code) => { if (code) stop() })
