<?php

namespace App\Jobs\Payments;

use App\Models\Payments\FormPayment;
use App\Service\Payments\SubmissionCompletion;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/**
 * Sends a paid response's held-back notifications and deliveries.
 *
 * Dispatched after the transaction that marked the payment paid commits.
 * SubmissionCompletion lets one run through per payment, so a retry, a
 * replayed webhook or the reconcile sweep cannot send them twice.
 */
class CompletePaidSubmissionJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public int $tries = 5;

    public int $timeout = 120;

    public int $uniqueFor = 600;

    public function __construct(public readonly int $paymentId)
    {
    }

    public function uniqueId(): string
    {
        return (string) $this->paymentId;
    }

    /**
     * @return list<int>
     */
    public function backoff(): array
    {
        return [10, 60, 300, 900];
    }

    public function handle(SubmissionCompletion $completion): void
    {
        $payment = FormPayment::query()->find($this->paymentId);
        if ($payment === null || $payment->status !== FormPayment::STATUS_PAID || $payment->completion_dispatched_at !== null) {
            return;
        }

        $completion->complete($payment);
    }
}
