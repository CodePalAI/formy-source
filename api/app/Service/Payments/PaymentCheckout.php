<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Service\Payments\Providers\CheckoutRequest;
use App\Service\Payments\Providers\CredentialCheck;
use App\Service\Payments\Providers\PaymentProviderException;
use App\Service\Payments\Providers\PaymentProviderRegistry;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Opens a hosted payment page for a response that owes money.
 *
 * The amount, the product and the number of installments are the ones
 * frozen on the payment when the response was stored; nothing the browser
 * sends changes them. The provider is called outside any database lock,
 * after the attempt (with its webhook secret) is committed, so a webhook that
 * arrives before this returns still finds its attempt.
 */
class PaymentCheckout
{
    private const URL_MAX = 500;

    public function __construct(
        private readonly PaymentProviderRegistry $providers,
        private readonly PaymentConnections $connections,
        private readonly PaymentAlerter $alerter,
    ) {
    }

    /**
     * `$newTab`: the page is opened in a tab of its own, from a form embedded
     * on the business's site, so the payer comes back to a page that says
     * they can close it.
     *
     * @return array{redirect_url: string, reused: bool}
     *
     * @throws PaymentFlowException
     */
    public function start(FormPayment $payment, Form $form, bool $newTab = false): array
    {
        try {
            return Cache::lock('payments:checkout:'.$payment->id, 30)
                ->block(15, fn () => $this->startLocked($payment->fresh() ?? $payment, $form, $newTab));
        } catch (LockTimeoutException) {
            throw new PaymentFlowException(PaymentFlowException::PROVIDER_UNAVAILABLE);
        }
    }

    /** The payment page's own URL is not a secret, but it is only reused briefly. */
    public static function reuseKey(PaymentAttempt $attempt): string
    {
        return 'payments:checkout-url:'.$attempt->id;
    }

    /**
     * @return array{redirect_url: string, reused: bool}
     */
    private function startLocked(FormPayment $payment, Form $form, bool $newTab): array
    {
        if (!$payment->isPayable()) {
            throw new PaymentFlowException(PaymentFlowException::NOT_PAYABLE, ['status' => $payment->status]);
        }

        if (!PaymentsAvailability::killSwitchOn()) {
            throw new PaymentFlowException(PaymentFlowException::PAUSED);
        }

        // A plan downgrade or the customer switch does not stop a response
        // that was already accepted from being paid. A connection that no
        // longer works does.
        $connection = $payment->connection;
        if ($connection === null || $connection->workspace_id !== $payment->workspace_id || !$connection->acceptsNewPayments()) {
            $this->alerter->formUnavailable($form, $connection?->isRevoked()
                ? FormPaymentState::REASON_CONNECTION_REVOKED
                : FormPaymentState::REASON_CONNECTION_INVALID);

            throw new PaymentFlowException(PaymentFlowException::UNAVAILABLE);
        }

        $reused = $this->recentPage($payment);
        if ($reused !== null) {
            return ['redirect_url' => $reused, 'reused' => true];
        }

        $this->assertWithinAttemptCaps($payment);

        $webhookToken = PaymentObligations::newToken();
        $attempt = PaymentAttempt::create([
            'public_id' => (string) Str::uuid(),
            'form_payment_id' => $payment->id,
            'payment_connection_id' => $connection->id,
            'provider' => $payment->provider,
            'webhook_token_hash' => PaymentAttempt::hashToken($webhookToken),
            'status' => PaymentAttempt::STATUS_CREATING,
            'amount_minor' => $payment->amount_minor,
            'currency' => $payment->currency,
            'max_installments' => $payment->max_installments,
            'test_mode' => $payment->test_mode,
            // Provisional: the page's own expiry replaces it once the
            // provider has created the page.
            'expires_at' => now()->addHours((int) config("payments.{$payment->provider}.attempt_ttl_hours", 24)),
        ]);

        $urls = $this->returnUrls($form, (string) $payment->resume_token, $newTab);
        $request = new CheckoutRequest(
            reference: $attempt->public_id,
            amountMinor: (int) $payment->amount_minor,
            currency: (string) $payment->currency,
            maxInstallments: (int) $payment->max_installments,
            productName: (string) $payment->product_name,
            successUrl: $urls['success'],
            failureUrl: $urls['failed'],
            cancelUrl: $urls['cancelled'],
            webhookUrl: $this->webhookUrl($payment->provider, $webhookToken),
            issueDocument: $payment->document_mode === FormPayment::DOCUMENT_PROVIDER,
            payer: $this->payer($form, $payment),
        );

        try {
            $session = $this->providers->get($payment->provider)->createCheckout($connection, $request);
        } catch (PaymentProviderException $e) {
            $attempt->forceFill([
                'status' => PaymentAttempt::STATUS_ERROR,
                'last_provider_code' => mb_substr((string) ($e->providerCode ?? $e->reason), 0, 32),
                'last_provider_message' => $e->reason,
            ])->save();

            Log::warning('payments.checkout_failed', [
                'payment' => $payment->public_id,
                'attempt' => $attempt->public_id,
                'reason' => $e->reason,
                'code' => $e->providerCode,
            ]);

            if ($e->reason === 'invalid_credentials') {
                $this->connections->recordCheck($connection, CredentialCheck::invalid($e->credentialReason ?? 'wrong_api_name', $e->providerCode));
                throw new PaymentFlowException(PaymentFlowException::UNAVAILABLE);
            }

            throw new PaymentFlowException(PaymentFlowException::PROVIDER_UNAVAILABLE);
        }

        $attempt->forceFill([
            'status' => PaymentAttempt::STATUS_OPEN,
            'provider_session_id' => $session->sessionId,
            'expires_at' => $session->expiresAt,
            'next_verification_at' => now()->addMinutes(2),
        ])->save();

        Cache::put(self::reuseKey($attempt), $session->url, now()->addSeconds($this->reuseSeconds() + 5));

        return ['redirect_url' => $session->url, 'reused' => false];
    }

    private function recentPage(FormPayment $payment): ?string
    {
        $recent = $payment->attempts()
            ->where('status', PaymentAttempt::STATUS_OPEN)
            ->where('created_at', '>=', now()->subSeconds($this->reuseSeconds()))
            ->latest('id')
            ->first();

        $url = $recent === null ? null : Cache::get(self::reuseKey($recent));

        return is_string($url) ? $url : null;
    }

    private function assertWithinAttemptCaps(FormPayment $payment): void
    {
        $lastHour = $payment->attempts()->where('created_at', '>=', now()->subHour())->count();
        $total = $payment->attempts()->count();

        if ($lastHour >= (int) config('payments.cardcom.max_attempts_per_hour', 10)
            || $total >= (int) config('payments.cardcom.max_attempts_total', 30)) {
            throw new PaymentFlowException(PaymentFlowException::ATTEMPTS_EXHAUSTED);
        }
    }

    /**
     * Where the provider sends the payer back: the form's own address (its
     * custom domain when it has one), which shows the payment status instead
     * of the form. `r` only chooses the first words shown, and `tab` that the
     * page was opened from an embedded form; the status always comes from
     * the server.
     *
     * @return array{success: string, failed: string, cancelled: string}
     */
    private function returnUrls(Form $form, string $token, bool $newTab): array
    {
        $urls = self::urlsFrom((string) $form->share_url, $token, $newTab);
        if (max(array_map('strlen', $urls)) > self::URL_MAX) {
            $urls = self::urlsFrom(front_url('/forms/'.$form->slug), $token, $newTab);
        }

        return $urls;
    }

    /** @return array{success: string, failed: string, cancelled: string} */
    private static function urlsFrom(string $base, string $token, bool $newTab): array
    {
        $separator = str_contains($base, '?') ? '&' : '?';
        $url = static fn (string $result): string => $base.$separator.http_build_query(
            ['payment' => $token, 'r' => $result] + ($newTab ? ['tab' => '1'] : []),
        );

        return ['success' => $url('success'), 'failed' => $url('failed'), 'cancelled' => $url('cancelled')];
    }

    private function webhookUrl(string $provider, string $token): string
    {
        $base = rtrim((string) config("payments.{$provider}.webhook_base_url", ''), '/');

        return $base.'/payments/webhooks/'.$provider.'/'.$token;
    }

    /**
     * What the payer already typed, to prefill the payment page and the
     * document. Providers drop it for shared test accounts.
     *
     * @return array{name?: string, email?: string, phone?: string, tax_id?: string}
     */
    private function payer(Form $form, FormPayment $payment): array
    {
        $block = PaymentBlock::ofForm($form);
        $data = $payment->submission?->data;
        if ($block === null || !is_array($data)) {
            return [];
        }

        $answer = static function (?string $fieldId) use ($data): ?string {
            $value = $fieldId === null ? null : ($data[$fieldId] ?? null);

            return is_string($value) || is_int($value) ? trim((string) $value) : null;
        };
        $first = static fn (?string ...$values): ?string => collect($values)->first(fn ($value) => $value !== null && $value !== '');

        return array_filter([
            'name' => $first(
                $answer(PaymentBlock::fieldRef($block, 'document', 'name_field_id')),
                $answer(PaymentBlock::fieldRef($block, 'prefill', 'name_field_id')),
            ),
            'email' => $first(
                $answer(PaymentBlock::fieldRef($block, 'document', 'email_field_id')),
                $answer(PaymentBlock::fieldRef($block, 'prefill', 'email_field_id')),
            ),
            'phone' => $answer(PaymentBlock::fieldRef($block, 'prefill', 'phone_field_id')),
            'tax_id' => $answer(PaymentBlock::fieldRef($block, 'document', 'tax_id_field_id')),
        ], static fn ($value) => $value !== null && $value !== '');
    }

    private function reuseSeconds(): int
    {
        return max(1, (int) config('payments.cardcom.checkout_reuse_seconds', 30));
    }
}
