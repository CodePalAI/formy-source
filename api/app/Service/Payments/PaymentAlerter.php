<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Models\Payments\PaymentConnection;
use App\Models\Workspace;
use App\Notifications\Payments\PaymentAttentionNotification;
use App\Notifications\Payments\PaymentConnectionInvalidNotification;
use App\Service\Money\Money;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;

/**
 * Emails workspace admins when payments need a person.
 *
 * Every alert is deduplicated: the same broken credentials are reported once
 * (per credentials version, so a rotation that fails again is a new episode),
 * however many checks or payments notice them. A form that keeps refusing
 * responses is reported at most once an hour; money that needs a person
 * (a charge that does not match, a second charge) once per charge.
 */
class PaymentAlerter
{
    private const CONNECTION_TTL_DAYS = 30;

    private const FORM_WINDOW_MINUTES = 60;

    private const CHARGE_TTL_DAYS = 30;

    /** The reasons a form cannot take payments that its owner can fix. */
    private const OWNER_FIXABLE = [
        FormPaymentState::REASON_PLAN_REQUIRED,
        FormPaymentState::REASON_NO_CONNECTION,
        FormPaymentState::REASON_CONNECTION_INVALID,
        FormPaymentState::REASON_CONNECTION_REVOKED,
    ];

    /**
     * The form refused a response, or a payer's checkout, because it cannot
     * take payments. Formy's own kill switch is not the owner's to fix, so it
     * alerts nobody.
     */
    public function formUnavailable(Form $form, ?string $reason): void
    {
        if (!in_array($reason, self::OWNER_FIXABLE, true)) {
            return;
        }

        $this->oncePerWindow($form, PaymentAttentionNotification::FORM_UNAVAILABLE, [
            'reason' => trans('messages.payments.alerts.form_unavailable.reasons.'.$reason),
            'fix' => trans('messages.payments.alerts.form_unavailable.fixes.'.$reason),
        ]);
    }

    /** A response was refused because its amount could not be charged. */
    public function amountRefused(Form $form, string $reason): void
    {
        $this->oncePerWindow($form, PaymentAttentionNotification::AMOUNT_REFUSED, [
            'min' => Money::formatIls(Money::toMinor(PaymentBlock::minAmount())),
            'max' => Money::formatIls(Money::toMinor(PaymentBlock::maxAmount())),
        ], ['reason' => $reason]);
    }

    /** The provider confirmed a charge that is not the one Formy asked for. */
    public function needsReview(Form $form, FormPayment $payment, PaymentAttempt $attempt): void
    {
        $this->oncePerCharge($form, $payment, $attempt, PaymentAttentionNotification::NEEDS_REVIEW);
    }

    /** A response that was already paid was charged again. */
    public function duplicateCharge(Form $form, FormPayment $payment, PaymentAttempt $attempt): void
    {
        $this->oncePerCharge($form, $payment, $attempt, PaymentAttentionNotification::DUPLICATE_CHARGE);
    }

    /**
     * A late payment took back a place the form had already given to
     * someone else, so the form now holds more paid responses than its limit.
     */
    public function overCapacity(Form $form): void
    {
        $this->oncePerWindow($form, PaymentAttentionNotification::OVER_CAPACITY, [
            'limit' => (int) $form->max_submissions_count,
        ]);
    }

    public function connectionInvalid(PaymentConnection $connection): void
    {
        $workspace = $connection->workspace;
        if ($workspace === null || $connection->isRevoked()) {
            return;
        }

        if (!Cache::add($this->connectionKey($connection), 1, now()->addDays(self::CONNECTION_TTL_DAYS))) {
            return;
        }

        $admins = $workspace->owners()->get();
        if ($admins->isEmpty()) {
            return;
        }

        Notification::send($admins, new PaymentConnectionInvalidNotification($connection));
    }

    /** The connection works again, so its next failure is worth reporting. */
    public function clearConnection(PaymentConnection $connection): void
    {
        Cache::forget($this->connectionKey($connection));
    }

    private function connectionKey(PaymentConnection $connection): string
    {
        return 'payments:connection-invalid:'.$connection->id.':'.(int) $connection->credentials_version;
    }

    /**
     * @param  array<string, string|int>  $replace
     * @param  array<string, mixed>  $log
     */
    private function oncePerWindow(Form $form, string $kind, array $replace, array $log = []): void
    {
        Log::warning('payments.attention', ['kind' => $kind, 'form_id' => $form->id] + $log);

        $key = 'payments:attention:'.$kind.':'.$form->id;
        if (!Cache::add($key, 1, now()->addMinutes(self::FORM_WINDOW_MINUTES))) {
            return;
        }

        $this->send($form, new PaymentAttentionNotification($kind, $form, $replace));
    }

    /**
     * Money that needs a person is also logged for staff, with the provider's
     * own reference, so a support request can be traced without the owner.
     */
    private function oncePerCharge(Form $form, FormPayment $payment, PaymentAttempt $attempt, string $kind): void
    {
        Log::warning('payments.attention', [
            'kind' => $kind,
            'form_id' => $form->id,
            'payment' => $payment->public_id,
            'attempt' => $attempt->public_id,
            'transaction' => $attempt->transaction_id,
            'review_reason' => $payment->review_reason,
        ]);

        if (!Cache::add('payments:attention:'.$kind.':'.$attempt->id, 1, now()->addDays(self::CHARGE_TTL_DAYS))) {
            return;
        }

        $paid = $attempt->paid_amount_minor;
        $this->send($form, new PaymentAttentionNotification($kind, $form, [
            'transaction' => (string) ($attempt->transaction_id ?: '—'),
            'amount' => $paid === null ? '—' : Money::formatIls((int) $paid),
            'requested' => Money::formatIls((int) $payment->amount_minor),
        ]));
    }

    private function send(Form $form, PaymentAttentionNotification $notification): void
    {
        $workspace = $form->workspace ?? Workspace::query()->find($form->workspace_id);
        $admins = $workspace?->owners()->get();
        if ($admins === null || $admins->isEmpty()) {
            return;
        }

        Notification::send($admins, $notification);
    }
}
