<?php

namespace App\Service\Observability;

use Sentry\Event;
use Sentry\Options;
use Sentry\Serializer\PayloadSerializer;

/**
 * Keeps oversized *error* events from being thrown away at ingest.
 *
 * ## The failure this fixes
 *
 * Sentry rejects an event larger than 1 MiB outright and records it as an
 * `invalid` outcome with reason `too_large:event`. Nothing is sampled and
 * nothing is truncated — the crash is simply never seen. Production was losing
 * a steady trickle of these (84 in one week) with no issue to show for them.
 *
 * The browser half was fixed first (see client/lib/sentry/eventSize.js) and the
 * rejections continued, which ruled the browser out: no event ever arrived
 * carrying that guard's `event_trimmed` tag while `too_large:event` kept
 * counting up. That leaves this SDK, which had no size guard at all.
 *
 * ## Why a PHP event gets that big
 *
 * The exception message is unbounded. `max_value_length` (1024 by default)
 * sounds like it would cover this, but it is only applied by the serializer to
 * context and extra values; the exception's own `value` is assigned straight
 * from `$exception->getMessage()` with no limit at all
 * (vendor/sentry/sentry/src/ExceptionDataBag.php).
 *
 * On this app the obvious way to breach 1 MiB is a database error.
 * `Illuminate\Database\QueryException::formatMessage()` inlines *every binding*
 * into the SQL it reports, so a failed write of a form's `properties` JSON —
 * routinely tens or hundreds of kilobytes on a forms product, and megabytes
 * with file or signature fields — produces an exception message of that size.
 *
 * That is the worst possible thing to lose: a database error on a save is
 * precisely the event worth having, and it was the one guaranteed to be
 * dropped.
 *
 * ## What gets kept
 *
 * The parts that make an issue actionable. Tags, user, level, fingerprint and
 * the stack trace are never touched, so the issue still groups and is still
 * attributable. The exception message and the event message are shortened
 * rather than removed, and only after the expendable sections have gone, so the
 * type, the frames and the readable head of the message all survive.
 *
 * A trimmed event records what was removed (`event_trimmed` tag), so this is a
 * searchable fact rather than a silent second kind of data loss.
 */
class EventSizeTrimmer
{
    /**
     * Byte budget for one event.
     *
     * Sentry's hard limit is 1 MiB. We aim well under it because the limit
     * applies to the compressed-or-not envelope the SDK builds around this
     * payload, and the item headers land on top of what is measured here.
     */
    public const MAX_EVENT_BYTES = 700_000;

    /** Longest string kept inside `extra`, `request` or a breadcrumb. */
    public const MAX_STRING_BYTES = 2048;

    /**
     * Longest message kept.
     *
     * Far more generous than a context string: this is the text a human reads
     * first and groups the issue by. For the case that motivates this class it
     * still leaves the whole of `SQLSTATE[...]: ... (Connection: pgsql, SQL:
     * INSERT INTO ...` visible, which is the part that identifies the bug.
     */
    public const MAX_MESSAGE_BYTES = 8192;

    /**
     * How the payload is measured.
     *
     * Injectable so tests can measure without standing up a client, but it
     * defaults to the SDK's own serializer — measuring the real payload rather
     * than an approximation of it is the whole point.
     *
     * @var callable(Event): int
     */
    private $measure;

    public function __construct(?callable $measure = null)
    {
        $this->measure = $measure ?? self::defaultMeasure();
    }

    /**
     * Trim `$event` in place until it fits the budget.
     *
     * An event already within budget is returned untouched and untagged, which
     * is the overwhelmingly common case, so the tag means "this was trimmed"
     * and nothing else.
     */
    public function trim(Event $event): Event
    {
        $original = ($this->measure)($event);

        if ($original <= self::MAX_EVENT_BYTES) {
            return $event;
        }

        $removed = [];

        foreach ($this->steps() as $label => $step) {
            if ($step($event)) {
                $removed[] = $label;
            }

            if (($this->measure)($event) <= self::MAX_EVENT_BYTES) {
                break;
            }
        }

        $final = ($this->measure)($event);

        // Recorded even when trimming everything was not enough: an event still
        // over budget will be rejected, and knowing that is the difference
        // between a known gap and a silent one.
        $event->setTag('event_trimmed', implode(',', $removed) ?: 'none');
        $event->setTag('event_original_bytes', (string) $original);
        $event->setTag('event_final_bytes', (string) $final);

        return $event;
    }

    /**
     * Trim steps in order, least valuable first.
     *
     * Each returns true if it actually removed something, so a step that did
     * not apply is not reported as though it had.
     *
     * @return array<string, callable(Event): bool>
     */
    private function steps(): array
    {
        return [
            // Keeps the shape of the data while shedding the bulk: you still
            // see which key held the payload and how big it was.
            'extra_strings' => function (Event $event): bool {
                $extra = $event->getExtra();
                $trimmed = $this->truncateStrings($extra);

                if ($trimmed) {
                    $event->setExtra($extra);
                }

                return $trimmed;
            },
            'request' => function (Event $event): bool {
                $request = $event->getRequest();
                $trimmed = $this->truncateStrings($request);

                if ($trimmed) {
                    $event->setRequest($request);
                }

                return $trimmed;
            },
            'breadcrumbs' => function (Event $event): bool {
                if ($event->getBreadcrumbs() === []) {
                    return false;
                }

                $event->setBreadcrumb([]);

                return true;
            },
            'extra' => function (Event $event): bool {
                if ($event->getExtra() === []) {
                    return false;
                }

                $event->setExtra([]);

                return true;
            },
            // Last resort but still ahead of the exception: an event carrying an
            // exception rarely leans on `message` to be understood.
            'message' => function (Event $event): bool {
                $message = $event->getMessage();

                if ($message === null) {
                    return false;
                }

                // `formatted` is the variant Sentry displays and is the one that
                // carries the interpolated values, so it can be the large half
                // of the pair. Both are re-set together because `setMessage`
                // resets params and formatted to their defaults otherwise,
                // which would quietly change how the issue renders.
                $formatted = $event->getMessageFormatted();

                $oversized = $this->byteLength($message) > self::MAX_MESSAGE_BYTES
                    || ($formatted !== null && $this->byteLength($formatted) > self::MAX_MESSAGE_BYTES);

                if (!$oversized) {
                    return false;
                }

                $event->setMessage(
                    $this->truncate($message, self::MAX_MESSAGE_BYTES),
                    $event->getMessageParams(),
                    $formatted === null ? null : $this->truncate($formatted, self::MAX_MESSAGE_BYTES)
                );

                return true;
            },
            // The most valuable string on the event, so it goes last and is
            // only shortened, never dropped. Reaching this step means the
            // alternative is losing the crash entirely.
            'exception_value' => function (Event $event): bool {
                $exceptions = $event->getExceptions();
                $trimmed = false;

                foreach ($exceptions as $exception) {
                    $value = $exception->getValue();

                    if ($this->byteLength($value) <= self::MAX_MESSAGE_BYTES) {
                        continue;
                    }

                    $exception->setValue($this->truncate($value, self::MAX_MESSAGE_BYTES));
                    $trimmed = true;
                }

                if ($trimmed) {
                    $event->setExceptions($exceptions);
                }

                return $trimmed;
            },
        ];
    }

    /**
     * Truncate over-long strings anywhere in `$data`, in place.
     *
     * The depth guard is belt and braces: this runs inside the SDK's send path,
     * where an error would cost the whole event.
     *
     * @param  mixed  $data
     */
    private function truncateStrings(&$data, int $depth = 0): bool
    {
        if ($depth > 8 || !is_array($data)) {
            return false;
        }

        $trimmed = false;

        foreach ($data as $key => &$value) {
            if (is_string($value)) {
                if ($this->byteLength($value) > self::MAX_STRING_BYTES) {
                    $value = $this->truncate($value, self::MAX_STRING_BYTES);
                    $trimmed = true;
                }

                continue;
            }

            if (is_array($value) && $this->truncateStrings($value, $depth + 1)) {
                $trimmed = true;
            }
        }

        return $trimmed;
    }

    /**
     * Shorten to `$maxBytes`, keeping the head and noting the original size.
     *
     * `mb_strcut` cuts on a byte budget without splitting a multi-byte
     * character — `substr` would corrupt the trailing character and `mb_substr`
     * counts characters, which on Hebrew (two bytes each, and this product's
     * default language) would keep twice the intended bytes.
     */
    private function truncate(string $value, int $maxBytes): string
    {
        $bytes = $this->byteLength($value);

        if ($bytes <= $maxBytes) {
            return $value;
        }

        return mb_strcut($value, 0, $maxBytes, 'UTF-8') . sprintf('… [truncated, %d bytes]', $bytes);
    }

    private function byteLength(string $value): int
    {
        return strlen($value);
    }

    /**
     * Measure the event exactly as it will be sent.
     *
     * Resolved lazily per call: the client (and therefore its options) is not
     * necessarily built when this object is constructed.
     *
     * @return callable(Event): int
     */
    private static function defaultMeasure(): callable
    {
        return static function (Event $event): int {
            $client = \Sentry\SentrySdk::getCurrentHub()->getClient();
            $options = $client !== null ? $client->getOptions() : new Options();

            return strlen((new PayloadSerializer($options))->serialize($event));
        };
    }
}
