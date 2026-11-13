<?php

declare(strict_types=1);

namespace App\Services\Signature\Seal;

use App\Models\Forms\FormSubmission;

/**
 * Optional external organization-sealing boundary for a signed submission.
 *
 * Only {@see NullSealProvider} is implemented. A future adapter must preserve
 * the immutable source and returned artifact and independently validate the
 * cryptographic result. This hook and its reported metadata do not establish
 * a human signer's identity, authorization, certificate or statutory tier.
 */
interface SealProvider
{
    /** Stable lowercase provider identifier recorded in the evidence. */
    public function name(): string;

    /**
     * Request sealing of the preserved signed artifact and report the outcome.
     * Implementations must use provider-side idempotency: concurrent calls and
     * retries after a remote success can occur before the local result commits.
     * Never infer success or a provider timestamp from a local request alone.
     */
    public function seal(FormSubmission $submission): SealResult;
}
