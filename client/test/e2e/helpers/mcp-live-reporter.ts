import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter'

export default class McpLiveReporter implements Reporter {
  private cases: { id: string; status: string; duration_ms: number; phase: string | null; checks: Record<string, boolean | number> }[] = []
  private fatal = false

  onTestEnd(test: TestCase, result: TestResult) {
    const id = /^live-[a-z0-9-]+$/.test(test.title) ? test.title : 'invalid-case-name'
    const match = result.errors[0]?.message?.match(/MCP_LIVE_PHASE:([a-z0-9-]{1,80})/)
    const lastPhase = test.annotations.filter(annotation => annotation.type === 'mcp-live-phase').at(-1)?.description
    const phase = match?.[1] || (lastPhase && /^[a-z0-9-]{1,80}$/.test(lastPhase) ? lastPhase : null)
    const checks: Record<string, boolean | number> = {}
    const annotation = test.annotations.find(annotation => annotation.type === 'mcp-live-checks')
    if (annotation?.description) {
      const values = JSON.parse(annotation.description)
      for (const key of [
        'actor_matches', 'resource_matches', 'issuer_matches', 'requested_scope_count', 'canonical_grant_count',
        'transport_scope_present', 'invalid_response_visible', 'server_error_visible', 'management_status',
        'profile_images_blocked', 'unexpected_egress', 'private_value_observed',
        'resource_status', 'protocol_error_code', 'has_protocol_error', 'has_result', 'tool_is_error',
        'first_party_telemetry_requests',
      ]) {
        if (typeof values[key] === 'boolean' || Number.isSafeInteger(values[key])) checks[key] = values[key]
      }
    }
    this.cases.push({ id, status: result.status, duration_ms: result.duration, phase, checks })
  }

  onError() { this.fatal = true }
  onStdOut() {}
  onStdErr() {}

  onEnd(result: FullResult) {
    process.stdout.write(JSON.stringify({
      kind: 'formy-mcp-live-report',
      status: this.fatal ? 'failed' : result.status,
      cases: this.cases,
    }))
  }
}
