<?php

namespace App\Service\Payments;

use App\Jobs\Payments\CompletePaidSubmissionJob;
use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Models\Payments\PaymentConnection;
use App\Service\Payments\Providers\CredentialCheck;
use App\Service\Payments\Providers\PaymentProviderRegistry;
use App\Service\Payments\Providers\ProviderResult;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Decides, from the provider's own answer, what happened on a payment page.
 *
 * The only way a response becomes paid. A webhook, a return to the form and
 * the reconcile sweep all end here, and each asks the provider directly with
 * the business's credentials (GetLpResult for Cardcom). A charge counts only
 * when every fact matches what Formy asked for: our reference, the
 * business's terminal, the page, the currency, a plain charge, and the exact
 * amount. Anything else is kept for a person to review.
 *
 * Safe to run any number of times, in parallel: the payment and the attempt
 * are locked while the outcome is written, and a final attempt is left as is.
 */
class PaymentVerifier
{
    /**
     * Minutes between checks of a page nobody has told us about, by check
     * count. The last step repeats until the page closes.
     */
    private const BACKOFF_MINUTES = [2, 5, 15, 60, 180, 360];

    /** A page that still says "pending" is checked this long after it expires. */
    private const EXPIRY_GRACE_MINUTES = 60;

    /** Errors are retried this long after the page was created. */
    private const ERROR_WINDOW_HOURS = 24;

    public const OPERATION_CHARGE = 'ChargeOnly';

    public function __construct(
        private readonly PaymentProviderRegistry $providers,
        private readonly PaymentConnections $connections,
        private readonly PaymentAlerter $alerter,
    ) {
    }

    /** Returns the attempt's status after the check. */
    public function verify(PaymentAttempt $attempt): string
    {
        $attempt = PaymentAttempt::query()->with('connection', 'formPayment')->find($attempt->id);
        if ($attempt === null) {
            return PaymentAttempt::STATUS_ERROR;
        }

        if ($attempt->isFinal() || $attempt->provider_session_id === null) {
            return $attempt->status;
        }

        $connection = $attempt->connection;
        if ($connection === null || !$connection->canVerifyExistingPayments()) {
            return $this->unverifiable($attempt);
        }

        $result = $this->providers->get($attempt->provider)->fetchResult($connection, $attempt);

        return match ($result->status) {
            ProviderResult::PAID => $this->charged($attempt, $connection, $result),
            ProviderResult::DECLINED => $this->declined($attempt, $result),
            ProviderResult::PENDING, ProviderResult::CANCELLED => $this->pending($attempt, $result),
            ProviderResult::INVALID_CREDENTIALS => $this->credentialsRefused($attempt, $connection, $result),
            default => $this->failed($attempt, $result),
        };
    }

    /**
     * The facts that do not match what Formy asked for, or null when the
     * charge is exactly the one requested.
     */
    public function mismatch(PaymentAttempt $attempt, PaymentConnection $connection, ProviderResult $result): ?string
    {
        return match (true) {
            $result->reference !== $attempt->public_id => 'reference',
            $result->accountIdentifier === null
                || ltrim($result->accountIdentifier, '0') !== ltrim((string) $connection->account_identifier, '0') => 'account',
            $result->sessionId === null
                || strtolower($result->sessionId) !== strtolower((string) $attempt->provider_session_id) => 'session',
            $result->currency !== $attempt->currency => 'currency',
            $result->operation !== null && $result->operation !== self::OPERATION_CHARGE => 'operation',
            $result->amountMinor === null || $result->amountMinor !== (int) $attempt->amount_minor => 'amount',
            default => null,
        };
    }

    private function charged(PaymentAttempt $attempt, PaymentConnection $connection, ProviderResult $result): string
    {
        $mismatch = $this->mismatch($attempt, $connection, $result);
        $facts = $this->facts($result);

        $outcome = DB::transaction(function () use ($attempt, $mismatch, $facts, $result): array {
            /** @var FormPayment|null $payment */
            $payment = FormPayment::query()->whereKey($attempt->form_payment_id)->lockForUpdate()->first();
            /** @var PaymentAttempt $locked */
            $locked = PaymentAttempt::query()->whereKey($attempt->id)->lockForUpdate()->first();
            if ($payment === null || $locked === null || $locked->isFinal()) {
                return ['status' => $locked?->status ?? PaymentAttempt::STATUS_ERROR];
            }

            $locked->fill($facts + [
                'verified_at' => now(),
                'last_verified_at' => now(),
                'verification_count' => $locked->verification_count + 1,
                'last_provider_code' => $result->providerCode,
                'last_provider_message' => null,
                'next_verification_at' => null,
            ]);

            if ($mismatch !== null) {
                $locked->status = PaymentAttempt::STATUS_AMOUNT_MISMATCH;
                $locked->save();
                if (!$payment->isPaid()) {
                    $payment->forceFill([
                        'status' => FormPayment::STATUS_NEEDS_REVIEW,
                        'review_reason' => 'mismatch_'.$mismatch,
                    ])->save();
                }

                return ['status' => $locked->status, 'alert' => 'mismatch', 'payment' => $payment, 'freed' => false];
            }

            if ($payment->isPaid()) {
                $locked->status = PaymentAttempt::STATUS_DUPLICATE_PAID;
                $locked->save();

                return ['status' => $locked->status, 'alert' => 'duplicate', 'payment' => $payment, 'freed' => false];
            }

            if ($locked->installments !== null && $locked->installments > (int) $locked->max_installments) {
                $locked->flags = array_values(array_unique(array_merge(
                    (array) ($locked->flags ?? []),
                    [PaymentAttempt::FLAG_INSTALLMENTS_ABOVE_MAX],
                )));
            }
            $locked->status = PaymentAttempt::STATUS_PAID;
            $locked->save();

            // Money is the truth: an expired or cancelled request, or one held
            // for review, becomes paid when a matching charge arrives.
            $freed = in_array($payment->status, FormCapacity::FREED_STATUSES, true);
            $payment->forceFill([
                'status' => FormPayment::STATUS_PAID,
                'paid_attempt_id' => $locked->id,
                'paid_at' => now(),
                'review_reason' => null,
            ])->save();

            return ['status' => PaymentAttempt::STATUS_PAID, 'complete' => true, 'payment' => $payment, 'freed' => $freed];
        });

        $payment = $outcome['payment'] ?? null;
        if ($payment instanceof FormPayment) {
            $this->afterCharge($payment, $attempt, $outcome);
        }

        return $outcome['status'];
    }

    private function afterCharge(FormPayment $payment, PaymentAttempt $attempt, array $outcome): void
    {
        Log::info('payments.charge_verified', [
            'payment' => $payment->public_id,
            'attempt' => $attempt->public_id,
            'outcome' => $outcome['status'],
        ]);

        $form = Form::query()->find($payment->form_id);

        if (($outcome['complete'] ?? false) === true) {
            CompletePaidSubmissionJob::dispatch($payment->id);
        }

        if ($form === null) {
            return;
        }

        if (($outcome['freed'] ?? false) === true) {
            FormCapacity::forget($form);
            if (FormCapacity::limitReached($form) && FormCapacity::placesTaken($form) > (int) $form->max_submissions_count) {
                $this->alerter->overCapacity($form);
            }
        }

        match ($outcome['alert'] ?? null) {
            'mismatch' => $this->alerter->needsReview($form, $payment, $attempt),
            'duplicate' => $this->alerter->duplicateCharge($form, $payment, $attempt),
            default => null,
        };
    }

    private function declined(PaymentAttempt $attempt, ProviderResult $result): string
    {
        // Not final while the page is open: the payer may try another card on
        // it. Once it has closed, nobody can.
        if ($this->pageClosed($attempt)) {
            return $this->expire($attempt, $result->providerCode);
        }

        $this->recordCheck($attempt, $result, PaymentAttempt::STATUS_DECLINED);

        return PaymentAttempt::STATUS_DECLINED;
    }

    private function pending(PaymentAttempt $attempt, ProviderResult $result): string
    {
        if ($this->pageClosed($attempt)) {
            return $this->expire($attempt, $result->providerCode);
        }

        $this->recordCheck($attempt, $result, $attempt->status === PaymentAttempt::STATUS_DECLINED
            ? PaymentAttempt::STATUS_DECLINED
            : PaymentAttempt::STATUS_OPEN);

        return $attempt->status;
    }

    private function credentialsRefused(PaymentAttempt $attempt, PaymentConnection $connection, ProviderResult $result): string
    {
        // The attempt stays open: once the owner updates the API name, the
        // next check can still find the money.
        $this->connections->recordCheck($connection, CredentialCheck::invalid(
            (string) ($result->message ?? 'wrong_api_name'),
            $result->providerCode,
        ));
        $this->recordCheck($attempt, $result, $attempt->status);

        return $attempt->status;
    }

    private function failed(PaymentAttempt $attempt, ProviderResult $result): string
    {
        if ($attempt->created_at !== null && $attempt->created_at->copy()->addHours(self::ERROR_WINDOW_HOURS)->isPast()
            && ($attempt->expires_at === null || $attempt->expires_at->isPast())) {
            return $this->expire($attempt, $result->providerCode);
        }

        // An attempt that already reached the provider stays open: the error
        // is about this check, not about the page.
        $this->recordCheck($attempt, $result, $attempt->status === PaymentAttempt::STATUS_DECLINED
            ? PaymentAttempt::STATUS_DECLINED
            : PaymentAttempt::STATUS_OPEN);

        return $attempt->status;
    }

    /** No credentials to ask with: wait for the owner, then let the page expire. */
    private function unverifiable(PaymentAttempt $attempt): string
    {
        if ($this->pageClosed($attempt)) {
            return $this->expire($attempt, null);
        }

        $attempt->forceFill(['next_verification_at' => $this->nextCheck($attempt)])->save();

        return $attempt->status;
    }

    private function expire(PaymentAttempt $attempt, ?string $providerCode): string
    {
        $updated = PaymentAttempt::query()
            ->whereKey($attempt->id)
            ->whereNotIn('status', PaymentAttempt::FINAL_STATUSES)
            ->update([
                'status' => PaymentAttempt::STATUS_EXPIRED,
                'last_verified_at' => now(),
                'last_provider_code' => $providerCode,
                'next_verification_at' => null,
                'updated_at' => now(),
            ]);

        if ($updated === 1) {
            $attempt->status = PaymentAttempt::STATUS_EXPIRED;
        }

        return $attempt->refresh()->status;
    }

    private function recordCheck(PaymentAttempt $attempt, ProviderResult $result, string $status): void
    {
        PaymentAttempt::query()
            ->whereKey($attempt->id)
            ->whereNotIn('status', PaymentAttempt::FINAL_STATUSES)
            ->update([
                'status' => $status,
                'last_verified_at' => now(),
                'verification_count' => DB::raw('verification_count + 1'),
                'last_provider_code' => $result->providerCode === null ? null : mb_substr($result->providerCode, 0, 32),
                'last_provider_message' => $result->message === null ? null : mb_substr($result->message, 0, 255),
                'next_verification_at' => $this->nextCheck($attempt),
                'updated_at' => now(),
            ]);

        $attempt->refresh();
    }

    /** The page has expired, and the grace for a late answer has run out. */
    private function pageClosed(PaymentAttempt $attempt): bool
    {
        return $this->closesAt($attempt)?->isPast() ?? false;
    }

    private function closesAt(PaymentAttempt $attempt): ?\Illuminate\Support\Carbon
    {
        return $attempt->expires_at?->copy()->addMinutes(self::EXPIRY_GRACE_MINUTES);
    }

    private function nextCheck(PaymentAttempt $attempt): \Illuminate\Support\Carbon
    {
        $step = min((int) $attempt->verification_count, count(self::BACKOFF_MINUTES) - 1);
        $next = now()->addMinutes(self::BACKOFF_MINUTES[$step]);

        // The check that lets an unpaid page go is never put off past the
        // moment it can: a minute after the page closes.
        $closing = $this->closesAt($attempt)?->addMinute();

        return $closing !== null && $closing->isFuture() && $closing->lt($next) ? $closing : $next;
    }

    /** What the owner may see about a charge. Never the card number, expiry or ID number. */
    private function facts(ProviderResult $result): array
    {
        return [
            'transaction_id' => $result->transactionId,
            'approval_number' => $result->approvalNumber,
            'paid_amount_minor' => $result->amountMinor,
            'coin_id' => $result->coinId,
            'installments' => $result->installments,
            'first_payment_minor' => $result->firstPaymentMinor,
            'const_payment_minor' => $result->constPaymentMinor,
            'card_last4' => $result->cardLast4,
            'card_brand' => $result->cardBrand,
            'card_issuer' => $result->cardIssuer,
            'is_foreign_card' => $result->isForeignCard,
            'document_type' => $result->documentType,
            'document_number' => $result->documentNumber,
            'document_url' => $result->documentUrl,
            'provider_operation' => $result->operation,
        ];
    }
}
