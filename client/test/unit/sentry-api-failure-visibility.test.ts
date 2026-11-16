import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { httpStatusOf, isExpectedClientError } from "../../lib/sentry/httpStatus.js"
import {
  claimGatewayReport,
  gatewayRetryDelay,
  GATEWAY_RETRY_DELAY_MS,
  isApplicationGatewayRefusal,
  isBotUserAgent,
  isUnreportedGatewayFailure,
  normalizeApiPath,
  reportGatewayFailure,
  resetGatewayReports,
  willRetryFetch,
} from "../../lib/sentry/apiFailure.js"
import { API_RETRY_STATUS_CODES } from "../../lib/api-retry.js"

const sentryMock = vi.hoisted(() => {
  const scope = {
    setFingerprint: vi.fn(),
    setLevel: vi.fn(),
    setTag: vi.fn(),
    setContext: vi.fn(),
  }

  return {
    scope,
    getClient: vi.fn(() => ({})),
    withScope: vi.fn((fn) => fn(scope)),
    captureMessage: vi.fn(),
    captureException: vi.fn(),
  }
})

vi.mock("@sentry/nuxt", () => sentryMock)

/**
 * Two blind spots that let real production failures reach nobody.
 *
 * 1. `beforeSend` dropped 401/422 by searching the *error message* for those
 *    digits. ofetch puts the request URL in that message, so a 500 on
 *    `/forms/4221/answer` was silently discarded.
 * 2. A 502/503/504 never reaches Laravel, so the backend cannot report it, and
 *    the browser only wrote `console.error` — which Sentry records as a
 *    breadcrumb, never an issue. A gateway outage produced no event at all.
 */

/** The message ofetch builds: `[METHOD] "<url>": <status> <statusText>`. */
function fetchError(url, status, statusText, method = "POST") {
  const error = new Error(`[${method}] ${JSON.stringify(url)}: ${status} ${statusText}`)
  error.name = "FetchError"
  error.status = status
  error.statusCode = status
  return error
}

describe("httpStatusOf", () => {
  it("reads the status off an ofetch FetchError", () => {
    expect(httpStatusOf(fetchError("https://api.formy.io/x", 500, "Internal Server Error"))).toBe(500)
  })

  it("falls back to the underlying response", () => {
    expect(httpStatusOf({ response: { status: 503 } })).toBe(503)
  })

  it("returns null for anything that is not an HTTP error", () => {
    expect(httpStatusOf(new TypeError("boom"))).toBeNull()
    expect(httpStatusOf(null)).toBeNull()
    expect(httpStatusOf("500")).toBeNull()
    expect(httpStatusOf({ status: 42 })).toBeNull()
  })
})

describe("isExpectedClientError", () => {
  it("drops an expired token and a validation failure", () => {
    expect(isExpectedClientError(fetchError("https://api.formy.io/a", 401, "Unauthorized"))).toBe(true)
    expect(isExpectedClientError(fetchError("https://api.formy.io/a", 422, "Unprocessable Content"))).toBe(true)
  })

  it("keeps a server error whose URL happens to contain 422 or 401", () => {
    // The regression this module exists to prevent. Both of these were dropped
    // by the old `value.includes('422')` test.
    const onFormWith422 = fetchError("https://api.formy.io/forms/4221/answer", 500, "Internal Server Error")
    const onIdWith401 = fetchError("https://api.formy.io/submissions/98401", 503, "Service Unavailable")

    expect(onFormWith422.message).toContain("422")
    expect(onIdWith401.message).toContain("401")

    expect(isExpectedClientError(onFormWith422)).toBe(false)
    expect(isExpectedClientError(onIdWith401)).toBe(false)
  })

  it("keeps a query string carrying those digits", () => {
    const error = fetchError("https://api.formy.io/submissions?cursor=4220", 500, "Internal Server Error")
    expect(isExpectedClientError(error)).toBe(false)
  })

  it("fails open when the status cannot be determined", () => {
    // Missing information must cost noise, never a missing report.
    expect(isExpectedClientError(new Error("[POST] \"/x\": 422 Unprocessable"))).toBe(false)
    expect(isExpectedClientError(undefined)).toBe(false)
  })
})

describe("isUnreportedGatewayFailure", () => {
  it("covers the statuses the application never gets to report", () => {
    expect(isUnreportedGatewayFailure(502)).toBe(true)
    expect(isUnreportedGatewayFailure(503)).toBe(true)
    expect(isUnreportedGatewayFailure(504)).toBe(true)
  })

  it("leaves 500 to the backend, which reports it with a stack trace", () => {
    expect(isUnreportedGatewayFailure(500)).toBe(false)
  })

  it("ignores non-gateway statuses", () => {
    for (const status of [200, 401, 404, 422, 429]) {
      expect(isUnreportedGatewayFailure(status)).toBe(false)
    }
  })
})

describe("isApplicationGatewayRefusal", () => {
  it("recognises the payment refusals Laravel sends with a gateway status", () => {
    expect(isApplicationGatewayRefusal({ code: "payment_paused" })).toBe(true)
    expect(isApplicationGatewayRefusal({ code: "payment_provider_unavailable" })).toBe(true)
  })

  it("recognises Document Studio's engine waking up, which is not an outage", () => {
    expect(isApplicationGatewayRefusal({ code: "studio_starting", retry_after: 15 })).toBe(true)
  })

  it("recognises the planned maintenance a re-seal's load balancer rule answers with", () => {
    // The ALB's fixed response, as ofetch parses its application/json body.
    expect(isApplicationGatewayRefusal(JSON.parse(
      '{"code":"maintenance","retry_after":30,"message":"Formy is being updated. Please try again in a few minutes."}',
    ))).toBe(true)
  })

  it("still treats a bare gateway page or any other code as an outage", () => {
    for (const body of [undefined, null, "<html>502 Bad Gateway</html>", {}, { code: "evidence_unavailable" }, { code: 503 }]) {
      expect(isApplicationGatewayRefusal(body)).toBe(false)
    }
  })
})

describe("normalizeApiPath", () => {
  it("collapses numeric ids so one endpoint is one endpoint", () => {
    expect(normalizeApiPath("/forms/4221/answer")).toBe("/forms/:id/answer")
    expect(normalizeApiPath("/forms/9887/answer")).toBe("/forms/:id/answer")
  })

  it("collapses uuids", () => {
    expect(normalizeApiPath("/workspaces/3f2504e0-4f89-11d3-9a0c-0305e82c3301/forms"))
      .toBe("/workspaces/:uuid/forms")
  })

  it("strips the origin, query string and fragment", () => {
    expect(normalizeApiPath("https://api.formy.io/forms/12?token=secret#x")).toBe("/forms/:id")
  })

  it("degrades safely on anything unexpected", () => {
    expect(normalizeApiPath(undefined)).toBe("unknown")
    expect(normalizeApiPath("")).toBe("unknown")
    expect(normalizeApiPath({})).toBe("unknown")
  })
})

describe("reportGatewayFailure", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetGatewayReports()
    // No tab storage unless a test gives one: what a page remembers is all there is.
    vi.stubGlobal("sessionStorage", undefined)
    sentryMock.getClient.mockReturnValue({})
    sentryMock.withScope.mockImplementation((fn) => fn(sentryMock.scope))
  })

  afterEach(() => vi.unstubAllGlobals())

  it("captures an outage as one issue regardless of which endpoint was hit", async () => {
    await reportGatewayFailure({ status: 504, request: "/forms/4221/answer", method: "POST" })
    // Another visitor's page (each page reports a status once).
    resetGatewayReports()
    await reportGatewayFailure({ status: 504, request: "/workspaces/9/forms", method: "GET" })

    // Fingerprinted on the status alone, so a site-wide outage reads as one
    // issue with a rising count rather than one issue per endpoint.
    const fingerprints = sentryMock.scope.setFingerprint.mock.calls.map(([fp]) => fp)
    expect(fingerprints).toEqual([
      ["api-gateway-failure", "504"],
      ["api-gateway-failure", "504"],
    ])

    expect(sentryMock.captureException).toHaveBeenCalledTimes(2)
    expect(sentryMock.scope.setTag).toHaveBeenCalledWith("api.path", "/forms/:id/answer")
  })

  it("gives the issue a title a responder can read and search", async () => {
    // Reported as a *named* error, not a message: with `attachStacktrace` on,
    // a message event is synthesised with a null exception type and Sentry
    // titles the issue after the top frame's function name. Production had an
    // issue titled, in full, "callback".
    await reportGatewayFailure({ status: 504, request: "/forms/4221/answer", method: "POST" })

    const [reported] = sentryMock.captureException.mock.calls[0]

    expect(reported).toBeInstanceOf(Error)
    expect(reported.name).toBe("ApiGatewayUnreachable")
    expect(reported.message).toBe("API unreachable: 504 on /forms/:id/answer")
  })

  it("does nothing when Sentry has no client", async () => {
    sentryMock.getClient.mockReturnValue(undefined)

    await reportGatewayFailure({ status: 502, request: "/x" })

    expect(sentryMock.captureException).not.toHaveBeenCalled()
  })

  it("reports each status once a tab, however often it asks again (FORMY-PHP-48)", async () => {
    vi.stubGlobal("window", {})

    for (let poll = 0; poll < 5; poll++) {
      await reportGatewayFailure({ status: 503, request: "/content/feature-flags" })
    }
    await reportGatewayFailure({ status: 502, request: "/content/feature-flags" })

    expect(sentryMock.captureException).toHaveBeenCalledTimes(2)
    expect(sentryMock.scope.setFingerprint.mock.calls.map(([fp]) => fp)).toEqual([
      ["api-gateway-failure", "503"],
      ["api-gateway-failure", "502"],
    ])
  })

  it("never reports a crawler's failures", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)" })

    await reportGatewayFailure({ status: 503, request: "/content/feature-flags" })

    expect(sentryMock.captureException).not.toHaveBeenCalled()
  })

  it("never throws, whatever Sentry does", async () => {
    sentryMock.withScope.mockImplementation(() => {
      throw new Error("sentry exploded")
    })

    // Runs inside onResponseError; an observability path must not be able to
    // change the outcome of the request it observes.
    await expect(reportGatewayFailure({ status: 503, request: "/x" })).resolves.toBeUndefined()
  })
})

describe("claimGatewayReport", () => {
  beforeEach(() => {
    resetGatewayReports()
    vi.stubGlobal("sessionStorage", undefined)
  })
  afterEach(() => vi.unstubAllGlobals())

  it("lets a tab report each status once in half an hour", () => {
    expect(claimGatewayReport(503, { browser: true, now: 0 })).toBe(true)
    expect(claimGatewayReport(503, { browser: true, now: 29 * 60 * 1000 })).toBe(false)
    expect(claimGatewayReport(504, { browser: true, now: 0 })).toBe(true)
    expect(claimGatewayReport(503, { browser: true, now: 30 * 60 * 1000 })).toBe(true)
  })

  it("remembers across a reload of the same tab", () => {
    const stored = new Map()
    vi.stubGlobal("sessionStorage", {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => stored.set(key, value),
    })

    expect(claimGatewayReport(503, { browser: true, now: 1000 })).toBe(true)
    resetGatewayReports() // the page reloads: its memory is gone, the tab's is not
    expect(claimGatewayReport(503, { browser: true, now: 60 * 1000 })).toBe(false)
  })

  it("still holds when the tab's storage is blocked", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => { throw new Error("SecurityError") },
      setItem: () => { throw new Error("SecurityError") },
    })

    expect(claimGatewayReport(503, { browser: true, now: 0 })).toBe(true)
    expect(claimGatewayReport(503, { browser: true, now: 1000 })).toBe(false)
  })

  it("lets the server, which serves everyone, report a status again after five minutes", () => {
    expect(claimGatewayReport(503, { browser: false, now: 0 })).toBe(true)
    expect(claimGatewayReport(503, { browser: false, now: 4 * 60 * 1000 })).toBe(false)
    expect(claimGatewayReport(503, { browser: false, now: 5 * 60 * 1000 })).toBe(true)
  })
})

describe("isBotUserAgent", () => {
  it("recognises crawlers and audit tools", () => {
    for (const agent of [
      "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/154.0.0.0 Safari/537.36",
    ]) {
      expect(isBotUserAgent(agent)).toBe(true)
    }
  })

  it("leaves people's browsers alone", () => {
    for (const agent of [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1",
      undefined,
    ]) {
      expect(isBotUserAgent(agent)).toBe(false)
    }
  })
})

describe("willRetryFetch", () => {
  it("knows ofetch asks a GET again once, and a request with a body never", () => {
    const options = { retryStatusCodes: API_RETRY_STATUS_CODES }
    expect(willRetryFetch(503, { ...options, method: "GET" })).toBe(true)
    expect(willRetryFetch(503, { ...options })).toBe(true)
    expect(willRetryFetch(503, { ...options, method: "GET", retry: 0 })).toBe(false)
    expect(willRetryFetch(503, { ...options, method: "POST" })).toBe(false)
    expect(willRetryFetch(503, { ...options, method: "post", retry: 2 })).toBe(true)
    expect(willRetryFetch(503, { ...options, retry: false })).toBe(false)
    expect(willRetryFetch(429, { ...options })).toBe(false)
    expect(willRetryFetch(429, {})).toBe(true)
    expect(willRetryFetch(503, undefined)).toBe(false)
  })

  it("waits a moment before asking again after a gateway failure, and not after others", () => {
    expect(gatewayRetryDelay({ response: { status: 503 } })).toBe(GATEWAY_RETRY_DELAY_MS)
    expect(gatewayRetryDelay({ response: { status: 500 } })).toBe(0)
    expect(gatewayRetryDelay({})).toBe(0)
  })
})

describe("wiring", () => {
  const read = (relativePath) =>
    readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8")

  it("filters on the status rather than the message text", () => {
    const source = read("../../sentry.client.config.ts")

    expect(source).toContain("isExpectedClientError(hint?.originalException)")
    // The substring test that discarded real errors must not come back.
    expect(source).not.toContain("errorValue.includes('422')")
    expect(source).not.toContain("errorValue.includes('401')")
  })

  it("reports gateway failures from the response hook", () => {
    const source = read("../../composables/useOpnApi.js")

    expect(source).toContain("isUnreportedGatewayFailure(status)")
    expect(source).toContain("reportGatewayFailure")
    expect(source).toContain("!isApplicationGatewayRefusal(response._data)")
    expect(source).toContain("if (!willRetryFetch(status, options))")
    expect(source).toContain("retryDelay: gatewayRetryDelay")
  })
})
