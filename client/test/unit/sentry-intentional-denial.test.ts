import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import {
  EXPECTED_DENIAL,
  isIntentionalDenial,
  isExpectedClientError,
} from "../../lib/sentry/httpStatus.js"

/**
 * A backoffice route guard turning a non-admin away raised `Error: Forbidden`
 * in Sentry, with `guardBackofficeRoute` at the top of the stack. That is the
 * authorization layer working exactly as designed, reported as though the guard
 * had crashed.
 *
 * The tempting fix — adding 403 to the expected-status set — would also silence
 * every genuine 403 the API returns, which is the one place a permission bug
 * actually shows up. So intent is declared where the error is thrown, and only
 * errors carrying that declaration are dropped.
 */
describe("intentional denials", () => {
  it("recognises a denial the app raised on purpose", () => {
    // The shape `createError({ statusCode, data })` produces.
    const denial = { statusCode: 403, data: EXPECTED_DENIAL }

    expect(isIntentionalDenial(denial)).toBe(true)
  })

  it("does not silence a 403 that came from anywhere else", () => {
    // A permission bug in the API surfaces exactly like this. If this ever
    // returns true, the class of error this filter is most likely to hide has
    // become invisible.
    const apiForbidden = { statusCode: 403, status: 403 }

    expect(isIntentionalDenial(apiForbidden)).toBe(false)
    expect(isExpectedClientError(apiForbidden)).toBe(false)
  })

  it("ignores values that cannot carry the marker", () => {
    for (const value of [null, undefined, "Forbidden", 403, new Error("boom")]) {
      expect(isIntentionalDenial(value)).toBe(false)
    }
  })

  it("does not treat a forged marker on an unrelated key as a denial", () => {
    expect(isIntentionalDenial({ sentryExpectedDenial: true })).toBe(false)
  })

  it("is wired into beforeSend", () => {
    const config = readFileSync(
      fileURLToPath(new URL("../../sentry.client.config.ts", import.meta.url)),
      "utf8",
    )

    expect(config).toMatch(
      /beforeSend \(event, hint\) \{[\s\S]*?isIntentionalDenial\(hint\?\.originalException\)[\s\S]*?return null/,
    )
  })

  it("is applied by the backoffice route guard", () => {
    const guard = readFileSync(
      fileURLToPath(new URL("../../lib/backoffice/access.js", import.meta.url)),
      "utf8",
    )

    // The guard is the only place that throws a denial today; if it stops
    // marking it, the Forbidden noise comes straight back.
    expect(guard).toMatch(/createError\(\{[\s\S]*?data: EXPECTED_DENIAL/)
    expect(guard).toContain("import { EXPECTED_DENIAL }")
  })
})
