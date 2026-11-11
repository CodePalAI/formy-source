import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import opnformConfig from '../opnform.config.js'
import runtimeConfig from '../runtimeConfig.js'

const projectRoot = path.resolve(process.cwd())
const normalizedProjectRoot = normalizePathForComparison(projectRoot)
const fileUrlPattern = /file:\/\/\/[^\s"'`]+/g
const absolutePathPattern = /(["'`])((?:\/|[A-Za-z]:[\\/]|\\\\)[^"'`\r\n]+)\1/g

const artifactChecks = [
  { filePath: '.nuxt/dist/server/client.manifest.mjs', cleanDir: '.nuxt' },
  { filePath: '.nuxt/dev/index.mjs', cleanDir: '.nuxt' },
]

const quotedValuePattern = (key) => new RegExp(
  String.raw`(?:\\?"${key}\\?"|${key}):\s*\\?"([^"\\]*)\\?"`
)

const expectedSourceCodeUrl = runtimeConfig.public?.sourceCodeUrl

const runtimeConfigChecks = [
  {
    filePath: '.nuxt/dev/index.mjs',
    cleanDir: '.nuxt',
    label: 'public.apiBase',
    expectedValue: process.env.NUXT_PUBLIC_API_BASE,
    valuePattern: quotedValuePattern('apiBase'),
  },
  {
    filePath: '.nuxt/dev/index.mjs',
    cleanDir: '.nuxt',
    label: 'public.appUrl',
    expectedValue: process.env.NUXT_PUBLIC_APP_URL,
    valuePattern: quotedValuePattern('appUrl'),
  },
  {
    filePath: '.nuxt/dev/index.mjs',
    cleanDir: '.nuxt',
    label: 'privateApiBase',
    expectedValue: process.env.NUXT_PRIVATE_API_BASE,
    valuePattern: quotedValuePattern('privateApiBase'),
  },
  {
    filePath: '.nuxt/cache/nitro/routes',
    cleanDir: '.nuxt',
    label: 'public.apiBase',
    expectedValue: process.env.NUXT_PUBLIC_API_BASE,
    valuePattern: quotedValuePattern('apiBase'),
  },
  {
    filePath: '.nuxt/cache/nitro/routes',
    cleanDir: '.nuxt',
    label: 'public.appUrl',
    expectedValue: process.env.NUXT_PUBLIC_APP_URL,
    valuePattern: quotedValuePattern('appUrl'),
  },
  {
    filePath: '.nuxt/dev/index.mjs',
    cleanDir: '.nuxt',
    label: 'public.sourceCodeUrl',
    expectedValue: expectedSourceCodeUrl,
    valuePattern: quotedValuePattern('sourceCodeUrl'),
  },
  {
    filePath: '.nuxt/cache/nitro/routes',
    cleanDir: '.nuxt',
    label: 'public.sourceCodeUrl',
    expectedValue: expectedSourceCodeUrl,
    valuePattern: quotedValuePattern('sourceCodeUrl'),
  },
]

const generatedConfigChecks = [
  {
    filePath: '.nuxt/dist',
    cleanDir: '.nuxt',
    label: 'opnformConfig.links.github_url',
    expectedValue: opnformConfig.links?.github_url,
    valuePattern: quotedValuePattern('github_url'),
  },
  {
    filePath: '.nuxt/dist',
    cleanDir: '.nuxt',
    label: 'opnformConfig.links.github_forum_url',
    expectedValue: opnformConfig.links?.github_forum_url,
    valuePattern: quotedValuePattern('github_forum_url'),
  },
]

function normalizePathForComparison(targetPath) {
  return targetPath.replace(/\\/g, '/').replace(/\/+$/, '') || '/'
}

function getOwningRoot(absolutePath) {
  const normalizedPath = normalizePathForComparison(absolutePath)
  const markers = ['/.nuxt/', '/.output/', '/node_modules/']

  for (const marker of markers) {
    const markerIndex = normalizedPath.indexOf(marker)

    if (markerIndex !== -1) {
      return normalizedPath.slice(0, markerIndex) || '/'
    }
  }

  return null
}

function *getReferencedPaths(contents) {
  for (const match of contents.matchAll(fileUrlPattern)) {
    yield fileURLToPath(match[0])
  }

  for (const match of contents.matchAll(absolutePathPattern)) {
    yield match[2]
  }
}

function findEmbeddedRuntimeValue(targetPath, valuePattern) {
  if (!existsSync(targetPath)) {
    return null
  }

  if (statSync(targetPath).isDirectory()) {
    for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
      const nestedValue = findEmbeddedRuntimeValue(path.join(targetPath, entry.name), valuePattern)

      if (nestedValue) {
        return nestedValue
      }
    }

    return null
  }

  return readFileSync(targetPath, 'utf8').match(valuePattern)?.[1] ?? null
}

function toGlobalPattern(valuePattern) {
  if (valuePattern.global) {
    return valuePattern
  }

  return new RegExp(valuePattern.source, `${valuePattern.flags}g`)
}

function findMismatchedEmbeddedValue(targetPath, valuePattern, expectedValue) {
  if (!existsSync(targetPath)) {
    return null
  }

  if (statSync(targetPath).isDirectory()) {
    for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
      const mismatch = findMismatchedEmbeddedValue(path.join(targetPath, entry.name), valuePattern, expectedValue)

      if (mismatch) {
        return mismatch
      }
    }

    return null
  }

  const contents = readFileSync(targetPath, 'utf8')
  const globalPattern = toGlobalPattern(valuePattern)

  for (const match of contents.matchAll(globalPattern)) {
    const actualValue = match?.[1]

    if (typeof actualValue === 'string' && actualValue !== expectedValue) {
      return { filePath: targetPath, value: actualValue }
    }
  }

  return null
}

function relativeArtifactPath(absolutePath) {
  return normalizePathForComparison(path.relative(projectRoot, absolutePath) || '.')
}

function emptyDirectory(targetDir) {
  for (const entry of readdirSync(targetDir)) {
    rmSync(path.join(targetDir, entry), { recursive: true, force: true })
  }
}

function isBusyMountError(error) {
  const message = typeof error?.message === 'string' ? error.message : ''

  return error?.code === 'EBUSY'
    || error?.errno === -4094
    || message.includes('Resource busy')
}

function canFallbackToEmptyDirectory(error) {
  return isBusyMountError(error)
    || error?.code === 'EACCES'
    || error?.code === 'EPERM'
}

function removeGeneratedArtifactDirectory(targetDir) {
  try {
    rmSync(targetDir, { recursive: true, force: true })
    return 'Removed'
  }
  catch (error) {
    if (!existsSync(targetDir)) {
      return 'Removed'
    }

    if (!canFallbackToEmptyDirectory(error)) {
      throw error
    }

    emptyDirectory(targetDir)
    return 'Emptied'
  }
}

const cleanupReasons = new Map()

for (const { filePath, cleanDir } of artifactChecks) {
  const absoluteFilePath = path.join(projectRoot, filePath)

  if (!existsSync(absoluteFilePath)) {
    continue
  }

  const contents = readFileSync(absoluteFilePath, 'utf8')

  for (const referencedPath of getReferencedPaths(contents)) {
    const owningRoot = getOwningRoot(referencedPath)

    if (!owningRoot || owningRoot === normalizedProjectRoot) {
      continue
    }

    cleanupReasons.set(cleanDir, `${filePath} references ${referencedPath}`)
    break
  }
}

for (const { filePath, cleanDir, label, expectedValue, valuePattern } of runtimeConfigChecks) {
  if (!expectedValue || cleanupReasons.has(cleanDir)) {
    continue
  }

  const absoluteFilePath = path.join(projectRoot, filePath)

  if (!existsSync(absoluteFilePath)) {
    continue
  }

  const actualValue = findEmbeddedRuntimeValue(absoluteFilePath, valuePattern)

  if (typeof actualValue !== 'string' || actualValue === expectedValue) {
    continue
  }

  cleanupReasons.set(
    cleanDir,
    `${filePath} embeds ${label}=${actualValue} but env expects ${expectedValue}`,
  )
}

for (const { filePath, cleanDir, label, expectedValue, valuePattern } of generatedConfigChecks) {
  if (!expectedValue || cleanupReasons.has(cleanDir)) {
    continue
  }

  const absoluteFilePath = path.join(projectRoot, filePath)
  const mismatch = findMismatchedEmbeddedValue(absoluteFilePath, valuePattern, expectedValue)

  if (!mismatch) {
    continue
  }

  cleanupReasons.set(
    cleanDir,
    `${relativeArtifactPath(mismatch.filePath)} embeds ${label}=${mismatch.value} but source expects ${expectedValue}`,
  )
}

for (const [cleanDir, reason] of cleanupReasons) {
  const absoluteDir = path.join(projectRoot, cleanDir)

  if (!existsSync(absoluteDir)) {
    continue
  }

  const cleanupAction = removeGeneratedArtifactDirectory(absoluteDir)
  console.warn(
    `[generated-artifacts] ${cleanupAction} ${cleanDir} because ${reason} (current root: ${projectRoot}).`
  )
}
