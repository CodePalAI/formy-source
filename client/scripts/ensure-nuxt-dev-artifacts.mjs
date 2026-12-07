import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const projectRoot = path.resolve(process.cwd())

for (const dirPath of ['.nuxt', '.nuxt/dist', '.nuxt/dist/server', '.nuxt/schema']) {
  mkdirSync(path.join(projectRoot, dirPath), { recursive: true })
}

function ensureFile(relativePath, contents) {
  const filePath = path.join(projectRoot, relativePath)

  if (!existsSync(filePath)) {
    writeFileSync(filePath, contents)
  }
}

ensureFile('.nuxt/ui.css', '')
ensureFile('.nuxt/tsconfig.json', JSON.stringify({ compilerOptions: {} }, null, 2) + '\n')
ensureFile('.nuxt/schema/nuxt.schema.d.ts', '')
ensureFile('.nuxt/schema/nuxt.schema.json', '{}\n')
ensureFile('.nuxt/dist/server/client.manifest.mjs', 'export default {}\n')