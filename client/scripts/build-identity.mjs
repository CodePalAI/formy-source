import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, readlinkSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

export function hashBuildInput(value) {
  const serialized = JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))
      : item,
  )
  return createHash('sha256').update(serialized).digest('hex')
}

export function assertGeneratedDist(rootDir, publicDir) {
  const dist = join(rootDir, 'dist')
  const entry = lstatSync(dist, { throwIfNoEntry: false })
  if (!entry) return
  if (!entry.isSymbolicLink() || resolve(dirname(dist), readlinkSync(dist)) !== resolve(publicDir)) {
    throw new Error('Cannot exclude dist from the build fingerprint: it is not the Nuxt public-output symlink.')
  }
}

export function snapshotVueArtifacts(buildDir) {
  const dist = join(buildDir, 'dist')
  const artifacts = []
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (entry.isSymbolicLink()) {
      throw new Error('Compiled Vue artifacts must not contain symbolic links.')
    }
    if (!entry.isFile() || !/\.(?:m?js|css|map|map\.json)$/.test(entry.name)) continue
    const path = join(entry.parentPath, entry.name)
    artifacts.push({
      path: relative(dist, path).replaceAll('\\', '/'),
      sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
    })
  }
  artifacts.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)
  return artifacts
}

export function fingerprintVueArtifacts(buildDir, ssr = true, artifacts = snapshotVueArtifacts(buildDir)) {
  if (!artifacts.some((entry) => entry.path.startsWith('client/'))) {
    throw new Error('The Vue build did not produce client artifacts.')
  }
  if (ssr && !artifacts.some((entry) => entry.path.startsWith('server/'))) {
    throw new Error('The Vue build did not produce SSR artifacts.')
  }
  return { count: artifacts.length, sha256: hashBuildInput(artifacts) }
}

export function createBuildIdentity(nuxt, inputs, artifacts) {
  const { buildId, runtimeConfig, buildDir } = nuxt.options
  const appVersion = runtimeConfig.public?.appVersion
  if (typeof buildId !== 'string' || !buildId || typeof appVersion !== 'string' || !appVersion) {
    throw new Error('The build handoff requires explicit Nuxt and application versions.')
  }
  return {
    schema: 1,
    buildId,
    appVersion,
    inputs: hashBuildInput({ ...inputs, runtimeConfig }),
    artifacts: fingerprintVueArtifacts(buildDir, nuxt.options.ssr !== false, artifacts),
  }
}

export function writeBuildIdentity(path, identity) {
  writeFileSync(path, JSON.stringify(identity), { flag: 'wx', mode: 0o600 })
}

export function assertBuildIdentity(path, identity) {
  const expected = JSON.stringify(identity)
  const metadata = statSync(path)
  if (!metadata.isFile() || metadata.size !== Buffer.byteLength(expected) || readFileSync(path, 'utf8') !== expected) {
    throw new Error('The isolated Nitro build does not match the Vue build inputs or compiled artifacts. Restart the build.')
  }
}
