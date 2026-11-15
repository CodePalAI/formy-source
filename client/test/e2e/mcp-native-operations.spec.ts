import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyPrivateCaptureEntry } from '../../../scripts/mcp-native/capture-bootstrap.mjs'

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    verifyPrivateCaptureEntry('native-browser')
    const { executeNativeLibraryIsolate } = await import('./helpers/mcp-native-fixture.ts')
    process.exitCode = await executeNativeLibraryIsolate('native-browser')
  } catch { process.exitCode = 2 }
}
