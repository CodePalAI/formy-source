<?php

namespace App\Service\Payments;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use Illuminate\Support\Facades\DB;

/**
 * What a form's owner can do about a response's payment: check it with the
 * provider now, copy the payer's link to send again, or cancel the request
 * (which gives the response's place back). Each is audited.
 */
class OwnerPaymentActions
{
    private const CHECK_LIMIT = 5;

    public function __construct(private readonly PaymentVerifier $verifier)
    {
    }

    public function check(FormPayment $payment, User $user): FormPayment
    {
        $attempts = $payment->attempts()
            ->whereNotIn('status', PaymentAttempt::FINAL_STATUSES)
            ->whereNotNull('provider_session_id')
            ->latest('id')
            ->limit(self::CHECK_LIMIT)
            ->get();

        foreach ($attempts as $attempt) {
            $this->verifier->verify($attempt);
        }

        $this->audit('submission.payment_checked', $payment, $user, ['pages' => $attempts->count()]);

        return $payment->refresh();
    }

    /** The payer's link, for the owner to send again. Null once it cannot be paid. */
    public function link(FormPayment $payment, Form $form, User $user): ?string
    {
        if (!$payment->isPayable() || !is_string($payment->resume_token) || $payment->resume_token === '') {
            return null;
        }

        $this->audit('submission.payment_link_copied', $payment, $user);

        $base = (string) $form->share_url;

        return $base.(str_contains($base, '?') ? '&' : '?').http_build_query(['payment' => $payment->resume_token]);
    }

    /** True when this call cancelled the request. */
    public function cancel(FormPayment $payment, Form $form, User $user): bool
    {
        $cancelled = DB::transaction(function () use ($payment, $user): bool {
            $locked = FormPayment::query()->whereKey($payment->id)->lockForUpdate()->first();
            if ($locked === null || !$locked->isAwaiting()) {
                return false;
            }

            $locked->forceFill([
                'status' => FormPayment::STATUS_CANCELLED,
                'cancelled_at' => now(),
                'cancelled_by' => $user->id,
            ])->save();

            return true;
        });

        if ($cancelled) {
            FormCapacity::forget($form);
            $this->audit('submission.payment_cancelled', $payment, $user);
        }

        return $cancelled;
    }

    private function audit(string $action, FormPayment $payment, User $user, array $meta = []): void
    {
        AuditLogger::record($action, [
            'actor' => $user,
            'category' => AdminAuditLog::CATEGORY_SUBMISSION,
            'target' => $payment,
            'workspace_id' => $payment->workspace_id,
            'summary' => sprintf('Payment %s of response %s: %s', $payment->public_id, $payment->form_submission_id, $action),
            'meta' => $meta + [
                'payment' => $payment->public_id,
                'form_id' => $payment->form_id,
                'submission_id' => $payment->form_submission_id,
                'status' => $payment->status,
            ],
        ]);
    }
}
