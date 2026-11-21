<?php

namespace App\Jobs\Payments;

use App\Models\Payments\PaymentAttempt;
use App\Service\Payments\PaymentVerifier;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/**
 * Asks the provider about one payment page, after its webhook arrived.
 *
 * The webhook itself is never trusted; this is where its news is checked.
 * Unique per attempt, so a burst of webhooks makes one call. A provider that
 * cannot be reached is not retried here: the attempt keeps its next check
 * time and the reconcile sweep picks it up.
 */
class VerifyPaymentAttemptJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public int $tries = 1;

    public int $timeout = 60;

    public int $uniqueFor = 60;

    public function __construct(public readonly int $attemptId)
    {
    }

    public function uniqueId(): string
    {
        return (string) $this->attemptId;
    }

    public function handle(PaymentVerifier $verifier): void
    {
        $attempt = PaymentAttempt::query()->find($this->attemptId);
        if ($attempt === null || $attempt->isFinal()) {
            return;
        }

        $verifier->verify($attempt);
    }
}
