<?php

namespace App\Service\Observability;

use Sentry\Event;
use Sentry\Tracing\Span;

/**
 * Keeps oversized transactions from being thrown away at ingest.
 *
 * ## The failure this fixes
 *
 * Sentry rejects a transaction whose payload is too big, and it rejects the
 * *whole* thing: name, duration, status and every span go in the bin. The
 * rejection happens on Sentry's side, so nothing appears in the issue stream,
 * nothing appears in the performance view, and the only trace of it is a
 * `too_large:transaction` line in the org's outcomes report.
 *
 * That is not hypothetical. In a representative week production lost 22
 * transactions this way, taking 22,022 spans with them — almost exactly 1,001
 * each, which is the giveaway: `SpanRecorder` stops recording at 1,000 spans
 * (see vendor/sentry/sentry/src/Tracing/SpanRecorder.php), so a transaction that
 * reaches the cap is precisely the one whose payload then blows the size limit.
 *
 * The 1,000 is hard-coded at the call site and is not configurable, so the only
 * place to intervene is here, on the way out.
 *
 * ## Why this is worth doing rather than hunting the offending code path
 *
 * It was not possible to find out *which* requests these were. A rejected
 * transaction is never stored, so it cannot be queried, grouped or sampled —
 * the very transactions that are slowest and do the most work are the ones
 * guaranteed to be invisible.
 *
 * Trimming inverts that. The transaction now arrives, carrying a
 * `spans_trimmed` tag with the original span count, which means the paths that
 * were previously undiagnosable become searchable in one query. Fixing whatever
 * they turn out to be (an N+1 in a loop, most likely) is a separate change that
 * this one makes possible.
 *
 * ## What gets kept
 *
 * The slowest spans, because they are what explains the duration. Dropping the
 * fast ones costs little: a thousand-span transaction is nearly always the same
 * query repeated, and the repetition is already evident from the count in the
 * tag.
 *
 * Trimming can orphan a span whose parent was dropped. Sentry renders those
 * against the transaction root rather than discarding them, which is a far
 * better outcome than the status quo of discarding everything.
 */
class TransactionSpanTrimmer
{
    /**
     * Comfortably below the 1,000 at which payloads start being rejected, and
     * above anything this app legitimately produces — the busiest endpoint in
     * production averages about 18 spans per request, so nothing normal is
     * touched by this.
     */
    public const MAX_SPANS = 500;

    /**
     * Trim `$event` in place if it carries too many spans.
     *
     * Safe to call on any transaction: an event under the limit is returned
     * untouched and untagged, so the tag means "this was trimmed" and nothing
     * else.
     */
    public function trim(Event $event): Event
    {
        $spans = $event->getSpans();
        $total = count($spans);

        if ($total <= self::MAX_SPANS) {
            return $event;
        }

        $kept = $this->slowest($spans, self::MAX_SPANS);

        $event->setSpans($kept);

        // A string because Sentry tags are strings; the searchable fact is
        // "this transaction was too big", and the number gives its scale.
        $event->setTag('spans_trimmed', (string) $total);

        return $event;
    }

    /**
     * The `$limit` longest spans, returned in their original order so the trace
     * still reads chronologically in the UI.
     *
     * @param  Span[]  $spans
     * @return Span[]
     */
    private function slowest(array $spans, int $limit): array
    {
        $ordered = array_keys($spans);

        usort($ordered, function ($a, $b) use ($spans) {
            return $this->duration($spans[$b]) <=> $this->duration($spans[$a]);
        });

        $keep = array_flip(array_slice($ordered, 0, $limit));

        return array_values(array_filter(
            $spans,
            fn ($index) => isset($keep[$index]),
            ARRAY_FILTER_USE_KEY
        ));
    }

    /**
     * A span that has not finished has no end timestamp. Treat it as zero-length
     * rather than erroring: it is the least interesting thing in an oversized
     * transaction, and this runs inside the SDK's send path where throwing would
     * cost the entire event.
     */
    private function duration(Span $span): float
    {
        $end = $span->getEndTimestamp();

        if ($end === null) {
            return 0.0;
        }

        return $end - $span->getStartTimestamp();
    }
}
