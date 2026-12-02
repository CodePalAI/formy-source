<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Payments\FormPayment;

/**
 * Records what a new response owes, inside the transaction that stores it.
 *
 * Only a respondent's own first completion owes money. An owner's edit, an
 * owner-created response and a batch fill never do: StoreFormSubmissionJob
 * does not call this for them.
 */
class PaymentObligations
{
    public function __construct(private readonly PaymentAmountResolver $resolver)
    {
    }

    /**
     * @param  array  $answers  the answers as stored, after the server's own computed values
     *
     * @throws RespondentPaymentRefusal when the payment cannot be taken
     */
    public function createFor(Form $form, FormSubmission $submission, array $answers): ?PaymentObligation
    {
        $state = FormPaymentState::for($form);
        if ($state === null) {
            return null;
        }

        if (!$state->isReady()) {
            throw RespondentPaymentRefusal::unavailable($form, $state->reason);
        }

        $resolution = $this->resolver->resolve($form, $answers);
        if ($resolution->isRefused()) {
            throw RespondentPaymentRefusal::amount($form, (string) $resolution->reason);
        }

        if (!$resolution->isOwed()) {
            return null;
        }

        $token = self::newToken();
        $block = $state->block;

        $payment = FormPayment::create([
            'workspace_id' => $form->workspace_id,
            'form_id' => $form->id,
            'form_submission_id' => $submission->id,
            'payment_connection_id' => $state->connection->id,
            'provider' => $state->connection->provider,
            'payer_role' => FormPayment::PAYER_RESPONDENT,
            'status' => FormPayment::STATUS_AWAITING,
            'amount_minor' => $resolution->amountMinor,
            'currency' => 'ILS',
            'max_installments' => PaymentBlock::maxInstallments($block),
            'product_name' => PaymentBlock::productName($block, $form),
            'document_mode' => PaymentBlock::documentMode($block) === PaymentBlock::DOCUMENT_PROVIDER
                ? FormPayment::DOCUMENT_PROVIDER
                : FormPayment::DOCUMENT_NONE,
            'amount_source' => $resolution->source,
            'amount_inputs' => $resolution->inputs,
            'resume_token_hash' => FormPayment::hashToken($token),
            'resume_token' => $token,
            'resume_expires_at' => now()->addDays((int) config('payments.cardcom.resume_days', 14)),
            'test_mode' => $state->testMode(),
        ]);

        return new PaymentObligation($payment, $token);
    }

    /** 256 random bits, URL-safe. */
    public static function newToken(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }
}
