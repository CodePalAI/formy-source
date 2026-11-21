/**
 * Keep an event under Sentry's per-event size limit.
 *
 * ## Why
 *
 * Sentry rejects an event larger than 1 MiB outright, recording it as an
 * `invalid` outcome with reason `too_large:event`. A rejected event is not
 * sampled or truncated — it is simply gone, and the crash it described is never
 * seen.
 *
 * This went unnoticed for a long time because oversized events were failing
 * earlier, in the browser, and being counted as `network_error` client-discards
 * instead. Once failed sends started being retried from IndexedDB (see
 * offlineTransport.js) they began reaching Sentry, which promptly rejected
 * them: `too_large:event` went from zero across a fortnight to a steady trickle
 * on the first day. The events were always being lost; only the reason changed.
 *
 * The source is a large *string*, and that is worth being precise about,
 * because the obvious suspect is not the culprit. The SDK normalizes contexts,
 * extra and breadcrumb data before `beforeSend` runs, and `normalizeDepth`
 * (3 by default) collapses anything nested below that to a `[Object]` /
 * `[Array]` marker. Measured against this app's own data: the public templates
 * listing serialises to 1,049,355 bytes raw but only 65 bytes once normalized.
 * So a bulky *structure* cannot breach the cap.
 *
 * Strings, by contrast, are never truncated by normalization at any depth, so a
 * single long string arrives whole: 1,500,054 bytes in, 1,500,054 bytes out.
 * In a form builder those are easy to come by: a base64 `data:` URL from a file
 * upload or signature field, or a rich-text field's HTML.
 *
 * The Vue integration is a usual carrier, since `attachProps` defaults to true
 * and puts every prop of the component that threw into `contexts.vue.propsData`.
 *
 * `maxValueLength` does *not* save us here, and it is worth stating plainly
 * because the option's name suggests otherwise. In @sentry/core 9.39.0 the only
 * thing it truncates is `request.url` (`prepareEvent.js:143`) and the strings
 * the ExtraErrorData integration adds. It does **not** bound `event.message`
 * or `exception.values[].value` — those travel at whatever length they were
 * thrown with. So every unbounded string on an event is this module's problem,
 * including the ones on the exception itself.
 *
 * ## What this does
 *
 * Rather than let Sentry drop the whole event, discard the least valuable parts
 * until it fits, cheapest first. Tags, user, fingerprint and the stack trace are
 * never touched, and the exception message is the very last thing to be shortened
 * — and it is shortened, not removed, so the issue still groups and reads
 * correctly. A trimmed event is worth far more than a rejected one.
 *
 * What was removed is recorded on the event itself, so a trimmed report is
 * obvious in the UI and searchable (`event_trimmed:true`) rather than being a
 * silent second kind of data loss.
 */

/**
 * Byte budget for a single event.
 *
 * Sentry's hard limit is 1 MiB. We aim well under it because this measures the
 * event body, while the limit applies to the envelope item the SDK builds from
 * it afterwards — headers, attachments and the item framing all land on top.
 */
export const MAX_EVENT_BYTES = 700_000

/**
 * Byte budget for a single event *in the browser*.
 *
 * `MAX_EVENT_BYTES` is about what Sentry will accept. This one is about what
 * the browser will actually send, which is a far tighter and far more expensive
 * constraint:
 *
 *   keepalive: pendingBodySize <= 60000 && pendingCount < 15
 *
 * That is the gate in @sentry/browser's fetch transport (mirrored in
 * lib/sentry/keepaliveTransport.js). Without `keepalive` the browser cancels an
 * in-flight request the moment the page goes away — and page-unload is exactly
 * when an error is most likely to be sent, because the crash is what made the
 * user leave. A cancelled request rejects, the SDK records a `network_error`
 * client-discard, and the event is gone before Sentry ever sees it.
 *
 * So an event between 60 KB and 700 KB passed every guard we had and still
 * never arrived. Production bore that out: over 7 days the browser lost 13,453
 * errors and 2,720 sessions to `network_error` while only 33 errors were
 * accepted — ~99% loss — even though every transport was verifiably healthy
 * (the `/_e` tunnel answers 200, Nitro egress to ingest works). Transactions,
 * which are small, flowed fine the whole time. Sessions are tiny too, but a
 * session envelope sent while an oversized error is still in flight inherits
 * the blown `pendingBodySize` budget and dies with it, which is why the two
 * categories failed together.
 *
 * 60,000 is the transport's ceiling for the whole envelope body; this budget is
 * for the event alone, so it leaves room for the envelope header, the item
 * header and anything the SDK attaches after `beforeSend`.
 *
 * Trimming is never free, but the alternative here is not "a bigger event" — it
 * is no event at all. `trimOversizedEvent` only engages above the budget, drops
 * the cheapest context first, and never touches the stack trace.
 */
export const MAX_BROWSER_EVENT_BYTES = 55_000

/** Encoder reused across calls; constructing one per event is wasteful. */
const encoder = typeof TextEncoder === 'undefined' ? null : new TextEncoder()

/**
 * Serialised size of a value in bytes, as it will travel on the wire.
 *
 * Measured in UTF-8, not string length: this product is Hebrew-first, and
 * Hebrew is two bytes per character. Using `.length` would under-report a
 * Hebrew-heavy event by nearly half and let it sail past the budget.
 *
 * An unserialisable value is reported as oversized rather than as zero, so a
 * measurement failure trims too much instead of shipping something that gets
 * rejected. Sentry normalizes contexts, extra and breadcrumb data before
 * `beforeSend` runs, so circular references have already been broken by then;
 * this is belt and braces.
 */
export function serializedByteLength (value) {
  try {
    const json = JSON.stringify(value)
    if (json === undefined) return 0

    return encoder ? encoder.encode(json).length : Buffer.byteLength(json, 'utf8')
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

/**
 * Longest string kept inside context, extra or breadcrumb data.
 *
 * Generous enough to keep a stack-like or URL-like value readable, small
 * enough that even the SDK's 1,000-key breadth limit cannot add up to the cap.
 */
export const MAX_STRING_BYTES = 2048

/**
 * Longest exception message or `event.message` kept when trimming.
 *
 * Far more generous than the limit for context strings: this is the text a
 * human reads first and groups the issue by, so it is shortened only as a last
 * resort and only enough to fit.
 */
export const MAX_MESSAGE_BYTES = 8192

/**
 * Longest prefix of `str` that fits `maxBytes` when UTF-8 encoded.
 *
 * `String.prototype.slice` counts UTF-16 code units, not bytes, so slicing to a
 * byte budget directly would still overshoot by up to 4x on non-Latin text —
 * exactly the case this product is built for. A character is never fewer than
 * one byte, so slicing to `maxBytes` characters is a safe starting point, and
 * the loop then converges on the real boundary.
 */
function sliceToBytes (str, maxBytes) {
  let slice = str.slice(0, maxBytes)

  while (slice.length > 0 && serializedByteLength(slice) > maxBytes) {
    const ratio = maxBytes / serializedByteLength(slice)
    const next = Math.max(1, Math.floor(slice.length * ratio))
    slice = slice.slice(0, next < slice.length ? next : slice.length - 1)
  }

  return slice
}

/**
 * Shorten `str` to `maxBytes`, keeping the head and noting the original size.
 *
 * The head is kept because for the values that actually cause this — a `data:`
 * URL, a blob of HTML — the first characters identify what it was, which is the
 * part worth having. Returns the input unchanged when it already fits.
 */
function truncateString (str, maxBytes) {
  const bytes = serializedByteLength(str)
  if (bytes <= maxBytes) return str

  return `${sliceToBytes(str, maxBytes)}…[truncated, ${bytes} bytes]`
}

/**
 * Replace over-long strings in `value` with a truncated marker, in place.
 *
 * Returns true if anything was truncated. Safe to recurse without a depth
 * guard: the SDK has already normalized this data to `normalizeDepth`, so it
 * is finite and free of cycles.
 */
function truncateLongStrings (value, maxBytes) {
  if (!value || typeof value !== 'object') return false

  let truncated = false

  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') {
      const shortened = truncateString(entry, maxBytes)
      if (shortened === entry) continue

      value[key] = shortened
      truncated = true
      continue
    }

    if (entry && typeof entry === 'object') {
      truncated = truncateLongStrings(entry, maxBytes) || truncated
    }
  }

  return truncated
}

/**
 * Steps applied in order until the event fits, least valuable first.
 *
 * Each returns a short label if it removed something, or null if there was
 * nothing to remove — so a step that does not apply does not get reported as
 * though it had.
 */
const TRIM_STEPS = [
  {
    label: 'long_strings',
    apply (event) {
      // Tried first because it is the one step that fixes the actual cause
      // while keeping the shape of the data: you still see that a prop held a
      // `data:image/png;base64,…` and how big it was, which is usually enough
      // to find the bug without any further context.
      // `request` is included because on the server half an SSR error carries
      // the request that caused it, body and all, and nothing else bounds it:
      // `maxValueLength` reaches only `request.url`.
      const targets = [
        event.contexts,
        event.extra,
        event.request,
        ...(event.breadcrumbs || []).map((c) => c?.data),
      ]
      const truncated = targets
        .map((target) => truncateLongStrings(target, MAX_STRING_BYTES))
        .some(Boolean)

      return truncated ? 'long_strings' : null
    },
  },
  {
    label: 'vue.propsData',
    apply (event) {
      const vue = event.contexts?.vue
      if (!vue || vue.propsData === undefined) return null

      // The component name, lifecycle hook and render trace are what actually
      // localise the bug, and they are small. Only the prop values go.
      delete vue.propsData
      return 'vue.propsData'
    },
  },
  {
    label: 'breadcrumbs.data',
    apply (event) {
      const withData = (event.breadcrumbs || []).filter((crumb) => crumb?.data !== undefined)
      if (!withData.length) return null

      // The message, category, level and timestamp survive, so the trail of
      // what happened is intact; only each step's payload is dropped.
      withData.forEach((crumb) => { delete crumb.data })
      return 'breadcrumbs.data'
    },
  },
  {
    label: 'extra',
    apply (event) {
      if (!event.extra || !Object.keys(event.extra).length) return null

      delete event.extra
      return 'extra'
    },
  },
  {
    label: 'contexts',
    apply (event) {
      if (!event.contexts) return null

      // `trace` ties the event to its transaction and is tiny; everything else
      // at this point is supplementary.
      const kept = event.contexts.trace
      const removable = Object.keys(event.contexts).filter((key) => key !== 'trace')
      if (!removable.length) return null

      event.contexts = kept ? { trace: kept } : {}
      return 'contexts'
    },
  },
  {
    label: 'breadcrumbs',
    apply (event) {
      if (!event.breadcrumbs?.length) return null

      delete event.breadcrumbs
      return 'breadcrumbs'
    },
  },
  {
    label: 'message',
    apply (event) {
      // Last resort but still ahead of the exception: an event with an
      // exception rarely leans on `message` to be understood.
      if (typeof event.message === 'string') {
        const shortened = truncateString(event.message, MAX_MESSAGE_BYTES)
        if (shortened === event.message) return null

        event.message = shortened
        return 'message'
      }

      // The structured form, `{ message, params }` — params is the expendable half.
      const formatted = event.message?.message
      if (typeof formatted !== 'string') return null

      const shortened = truncateString(formatted, MAX_MESSAGE_BYTES)
      if (shortened === formatted && event.message.params === undefined) return null

      event.message.message = shortened
      delete event.message.params
      return 'message'
    },
  },
  {
    label: 'exception.value',
    apply (event) {
      // The most valuable string on the event, so it goes last and is only
      // shortened, never dropped: the type, the stack trace and the leading
      // characters of the message all survive, which is what groups the issue
      // and makes it readable. Reaching this step means the alternative is
      // losing the crash entirely.
      const values = event.exception?.values
      if (!Array.isArray(values)) return null

      let truncated = false
      for (const entry of values) {
        if (typeof entry?.value !== 'string') continue

        const shortened = truncateString(entry.value, MAX_MESSAGE_BYTES)
        if (shortened === entry.value) continue

        entry.value = shortened
        truncated = true
      }

      return truncated ? 'exception.value' : null
    },
  },
]

/**
 * Trim `event` in place until it fits the budget.
 *
 * Returns the same event object so it can be used directly in `beforeSend`.
 * An event already within budget is returned untouched and unmarked, which is
 * the overwhelmingly common case and costs one serialisation.
 *
 * @param {object} event Sentry event, already normalized by the SDK.
 * @param {number} [maxBytes]
 */
export function trimOversizedEvent (event, maxBytes = MAX_EVENT_BYTES) {
  if (!event) return event

  const originalBytes = serializedByteLength(event)
  if (originalBytes <= maxBytes) return event

  const removed = []

  for (const step of TRIM_STEPS) {
    const label = step.apply(event)
    if (label) removed.push(label)

    if (serializedByteLength(event) <= maxBytes) break
  }

  const finalBytes = serializedByteLength(event)

  // Report the outcome even when trimming everything was not enough: an event
  // still over budget will be rejected, and knowing that is the difference
  // between a known gap and a silent one.
  event.tags = { ...event.tags, event_trimmed: 'true' }
  event.contexts = {
    ...event.contexts,
    event_size: {
      original_bytes: Number.isFinite(originalBytes) ? originalBytes : null,
      final_bytes: Number.isFinite(finalBytes) ? finalBytes : null,
      removed,
      within_budget: finalBytes <= maxBytes,
    },
  }

  return event
}
