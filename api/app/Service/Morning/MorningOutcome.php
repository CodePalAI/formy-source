<?php

namespace App\Service\Morning;

/**
 * How a Morning call ended, from the caller's point of view.
 *
 * The distinction that matters is not success/failure but *whether a document
 * may exist*. Morning has no request idempotency key, so a create whose
 * outcome is unknown can never be retried: retrying turns "possibly one
 * invoice" into "possibly two", and neither can be deleted.
 */
enum MorningOutcome: string
{
    /** The provider accepted and we hold its response. */
    case SUCCESS = 'success';

    /**
     * The provider definitively rejected the request, or the failure happened
     * demonstrably before anything was sent. Nothing was created; correcting
     * the input and trying again is safe.
     */
    case FAILED_SAFE = 'failed_safe';

    /**
     * A transport or rate-limit failure on a call that creates nothing —
     * token exchange, a search, a preview. Safe to retry with backoff.
     */
    case RETRYABLE = 'retryable';

    /**
     * A write whose outcome cannot be established: a timeout or reset after
     * the request was sent, an undocumented 5xx, or a success response we
     * could not parse. The document may or may not exist. This must be
     * reconciled by searching for the stable reference — never retried.
     */
    case UNCERTAIN = 'uncertain';

    public function isRetryable(): bool
    {
        return $this === self::RETRYABLE;
    }

    public function needsReconciliation(): bool
    {
        return $this === self::UNCERTAIN;
    }
}
