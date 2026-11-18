export default (() => {
  throw new Error('Native credential-bearing cases cannot use Playwright Test instrumentation. Use the closed scripts/mcp-native/browser.mjs standalone-library launcher.')
})()
