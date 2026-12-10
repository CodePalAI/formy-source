<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Models\Payments\PaymentConnection;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * A business with its own Cardcom terminal, a form that takes ₪180 for a
 * workshop, and (on request) a response that owes it, with a payment page.
 *
 * Every id a test checks against Cardcom's answer is on the scenario:
 * the terminal, the page (LowProfile) id and our reference.
 */
final class PaymentScenario
{
    public const TERMINAL = '123456';

    public User $owner;

    public Workspace $workspace;

    public PaymentConnection $connection;

    public Form $form;

    public ?FormSubmission $submission = null;

    public ?FormPayment $payment = null;

    public ?PaymentAttempt $attempt = null;

    /** The payer's link token, in the clear. */
    public ?string $token = null;

    /** The webhook token of the attempt, in the clear. */
    public ?string $webhookToken = null;

    public static function enable(): void
    {
        config([
            'payments.cardcom.enabled' => true,
            'payments.cardcom.customers_enabled' => true,
            'payments.cardcom.workspace_allowlist' => [],
            'payments.cardcom.base_url' => 'https://secure.cardcom.solutions',
            'payments.cardcom.webhook_base_url' => 'https://formy.test/api',
            'app.front_url' => 'https://formy.test',
            'formy.computed_fields' => true,
        ]);
    }

    public static function create(TestCase $test, array $block = [], array $formData = [], string $tier = 'lite'): self
    {
        $scenario = new self();
        $scenario->owner = $test->actingAsTierUser($tier);
        $scenario->workspace = $test->createUserWorkspace($scenario->owner);
        $scenario->connection = PaymentConnection::factory()->create([
            'workspace_id' => $scenario->workspace->id,
            'account_identifier' => self::TERMINAL,
            'credentials' => ['api_name' => 'formyApi01'],
        ]);
        $scenario->form = $test->createForm($scenario->owner, $scenario->workspace, array_replace([
            'title' => 'סדנת קרמיקה',
            'properties' => [
                ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'required' => true],
                ['id' => 'email', 'name' => 'אימייל', 'type' => 'email'],
                ['id' => 'phone', 'name' => 'טלפון', 'type' => 'phone_number'],
                self::block($scenario->connection, $block),
            ],
        ], $formData));

        return $scenario;
    }

    public static function block(PaymentConnection $connection, array $overrides = []): array
    {
        return array_replace([
            'id' => 'pay',
            'name' => 'תשלום',
            'type' => 'payment',
            'provider' => 'cardcom',
            'connection_id' => $connection->public_id,
            'amount_source' => 'fixed',
            'amount' => '180',
            'max_installments' => 3,
            'product_name' => 'סדנת קרמיקה',
            'document' => ['mode' => 'none'],
            'prefill' => ['name_field_id' => 'name', 'email_field_id' => 'email', 'phone_field_id' => 'phone'],
        ], $overrides);
    }

    /** A completed response that owes the form's price, without a payment page yet. */
    public function owing(array $payment = [], array $data = []): self
    {
        $this->submission = $this->form->submissions()->create([
            'data' => array_replace(['name' => 'דנה כהן', 'email' => 'dana@example.test', 'phone' => '+972501234567'], $data),
            'status' => FormSubmission::STATUS_COMPLETED,
        ]);

        $this->token = Str::random(43);
        $this->payment = FormPayment::factory()->create(array_replace([
            'workspace_id' => $this->workspace->id,
            'form_id' => $this->form->id,
            'form_submission_id' => $this->submission->id,
            'payment_connection_id' => $this->connection->id,
            'max_installments' => 3,
            'resume_token_hash' => FormPayment::hashToken($this->token),
            'resume_token' => $this->token,
        ], $payment));

        return $this;
    }

    /**
     * Another response to the same form that owes, as its own scenario: this
     * one's response, payment and page stay as they are.
     */
    public function another(array $payment = [], array $data = []): self
    {
        $scenario = clone $this;
        $scenario->attempt = null;
        $scenario->webhookToken = null;

        return $scenario->owing($payment, $data);
    }

    /** A payment page Cardcom opened for the response. */
    public function withPage(array $attempt = []): self
    {
        if ($this->payment === null) {
            $this->owing();
        }

        $this->webhookToken = Str::random(43);
        $this->attempt = PaymentAttempt::factory()->create(array_replace([
            'public_id' => (string) Str::uuid(),
            'form_payment_id' => $this->payment->id,
            'payment_connection_id' => $this->connection->id,
            'provider_session_id' => (string) Str::uuid(),
            'webhook_token_hash' => PaymentAttempt::hashToken($this->webhookToken),
            'amount_minor' => $this->payment->amount_minor,
            'max_installments' => $this->payment->max_installments,
        ], $attempt));

        return $this;
    }

    /** Cardcom's answer for this page: a charge of exactly what Formy asked. */
    public function paidAnswer(array $transaction = [], array $overrides = [], string $fixture = 'get-lp-result-paid'): mixed
    {
        return CardcomFakes::paid(
            $this->attempt->provider_session_id,
            $this->attempt->public_id,
            (int) self::TERMINAL,
            $this->attempt->amount_minor / 100,
            $transaction,
            $fixture,
            $overrides,
        );
    }

    public function pendingAnswer(): mixed
    {
        return CardcomFakes::pending($this->attempt->provider_session_id, $this->attempt->public_id, (int) self::TERMINAL);
    }

    public function declinedAnswer(): mixed
    {
        return CardcomFakes::response('get-lp-result-declined', [
            'LowProfileId' => $this->attempt->provider_session_id,
            'ReturnValue' => $this->attempt->public_id,
            'TerminalNumber' => (int) self::TERMINAL,
        ]);
    }
}
