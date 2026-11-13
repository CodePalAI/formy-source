import { guardFailureMarker } from '../../../../scripts/mcp-native/browser.mjs'

export function isNeutralIntentionalError(message: string | undefined) {
  return typeof message === 'string' && [guardFailureMarker, `Error: ${guardFailureMarker}`]
    .some(prefix => message.startsWith(prefix))
}

export default class McpNativeReporter {
  constructor() {
    throw new Error('Reporter filtering cannot protect credential-bearing Playwright Test IPC. Native cases require the standalone-library isolate.')
  }
}
