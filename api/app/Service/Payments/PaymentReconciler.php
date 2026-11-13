<?php

namespace App\Service\Payments;

use App\Jobs\Payments\CompletePaidSubmissionJob;
use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use Illuminate\Support\Facades\DB;

/**
 * The safety net under payments, every five minutes.
 *
 * Webhooks can be lost and payers can close the tab before they return, so
 * nothing depends on either: every page Formy opened is checked with the
 * provider on a backoff until it is paid or expires. It also lets go of
 * requests nobody paid, giving their places back, and resends a paid
 * response's notifications if their job never ran.
 *
 * Runs with the kill switch off as well: money already in flight is never
 * left unverified. It also wipes the credentials of connections disconnected
 * more than 48 hours ago, so that promise holds to the minute rather than to
 * the next daily health check.
 */
class PaymentReconciler
{
    /** Upper bound on provider calls in one run. */
    public const MAX_VERIFICATIONS = 100;

    /** A run stops asking the provider after this long, so runs never pile up. */
    private const TIME_BUDGET_SECONDS = 240;

    /** A page that never reached the provider is given up after this long. */
    private const STUCK_ATTEMPT_MINUTES = 60;

    /** A paid response whose completion has not run after this long is resent. */
    private const COMPLETION_GRACE_MINUTES = 5;

    /** A page in one of these may still be paid. */
    private const LIVE_ATTEMPT_STATUSES = [
        PaymentAttempt::STATUS_OPEN,
        PaymentAttempt::STATUS_DECLINED,
        PaymentAttempt::STATUS_CREATING,
    ];

    public function __construct(
        private readonly PaymentVerifier $verifier,
        private readonly PaymentConnections $connections,
    ) {
    }

    /**
     * @return array{verified: int, abandoned: int, expired: int, completions: int, purged: int}
     */
    public function run(): array
    {
        return [
            'verified' => $this->verifyDue(),
            'abandoned' => $this->abandonStuckAttempts(),
            'expired' => $this->expireUnpaid(),
            'completions' => $this->resendCompletions(),
            'purged' => $this->connections->purgeRevokedCredentials(),
        ];
    }

    /** @return array{due: int, stuck: int, expiring: int, completions: int} */
    public function preview(): array
    {
        return [
            'due' => $this->dueAttempts()->count(),
            'stuck' => $this->stuckAttempts()->count(),
            'expiring' => $this->expiringPayments()->count(),
            'completions' => $this->incompletePaid()->count(),
        ];
    }

    private function verifyDue(): int
    {
        $started = microtime(true);
        $count = 0;

        foreach ($this->dueAttempts()->limit(self::MAX_VERIFICATIONS)->get() as $attempt) {
            if (microtime(true) - $started > self::TIME_BUDGET_SECONDS) {
                break;
            }

            $this->verifier->verify($attempt);
            $count++;
        }

        return $count;
    }

    private function abandonStuckAttempts(): int
    {
        return $this->stuckAttempts()->update([
            'status' => PaymentAttempt::STATUS_EXPIRED,
            'next_verification_at' => null,
            'updated_at' => now(),
        ]);
    }

    private function expireUnpaid(): int
    {
        $expired = 0;

        $this->expiringPayments()->limit(500)->get()->each(function (FormPayment $payment) use (&$expired) {
            $changed = DB::transaction(function () use ($payment): bool {
                $locked = FormPayment::query()->whereKey($payment->id)->lockForUpdate()->first();
                if ($locked === null || $locked->status !== FormPayment::STATUS_AWAITING || $this->hasLiveAttempt($locked)) {
                    return false;
                }

                $locked->forceFill([
                    'status' => FormPayment::STATUS_EXPIRED,
                    'expired_at' => now(),
                ])->save();

                return true;
            });

            if ($changed) {
                $expired++;
                if ($form = Form::query()->find($payment->form_id)) {
                    FormCapacity::forget($form);
                }
            }
        });

        return $expired;
    }

    private function resendCompletions(): int
    {
        $ids = $this->incompletePaid()->limit(200)->pluck('id');
        $ids->each(fn (int $id) => CompletePaidSubmissionJob::dispatch($id));

        return $ids->count();
    }

    private function dueAttempts()
    {
        return PaymentAttempt::query()
            ->whereIn('status', [PaymentAttempt::STATUS_OPEN, PaymentAttempt::STATUS_DECLINED])
            ->whereNotNull('provider_session_id')
            ->where(fn ($query) => $query->whereNull('next_verification_at')->orWhere('next_verification_at', '<=', now()))
            ->orderByRaw('next_verification_at IS NOT NULL, next_verification_at ASC, id ASC');
    }

    /** Attempts that never got a page from the provider. */
    private function stuckAttempts()
    {
        return PaymentAttempt::query()
            ->whereIn('status', [PaymentAttempt::STATUS_CREATING, PaymentAttempt::STATUS_ERROR])
            ->whereNull('provider_session_id')
            ->where('created_at', '<=', now()->subMinutes(self::STUCK_ATTEMPT_MINUTES));
    }

    /**
     * Requests whose link has run out and that no page can still pay. A
     * request still waiting on a page is left out here, not only skipped
     * under the lock, so it never holds a batch's place.
     */
    private function expiringPayments()
    {
        return FormPayment::query()
            ->where('status', FormPayment::STATUS_AWAITING)
            ->where('resume_expires_at', '<=', now())
            ->whereDoesntHave('attempts', fn ($query) => $query->whereIn('status', self::LIVE_ATTEMPT_STATUSES))
            ->orderBy('id');
    }

    private function incompletePaid()
    {
        return FormPayment::query()
            ->where('status', FormPayment::STATUS_PAID)
            ->whereNull('completion_dispatched_at')
            ->where('paid_at', '<=', now()->subMinutes(self::COMPLETION_GRACE_MINUTES));
    }

    /** A page that may still be paid: the payment waits for it to resolve. */
    private function hasLiveAttempt(FormPayment $payment): bool
    {
        return $payment->attempts()->whereIn('status', self::LIVE_ATTEMPT_STATUSES)->exists();
    }
}
