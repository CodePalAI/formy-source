<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use Illuminate\Validation\ValidationException;

/**
 * Form settings a payment block cannot live with, in either direction.
 *
 *  - A signing round: its invitations go out when the response is stored,
 *    before the respondent has paid. Paying after a round is a later
 *    milestone. The respondent's own signature in the form is fine.
 *  - Editable responses and record matching: one response is one payment, so
 *    a response written twice would be charged, or completed, twice.
 *  - A Morning tax invoice (305) while Cardcom issues its own document: two
 *    documents for one payment. Morning 10 and 300 are not tax documents for
 *    the payment, so they stay allowed.
 *
 * The editor refuses the block while one of these is on, and the other
 * settings refuse to switch on while the block is there, in the same words.
 */
final class PaymentFormConflicts
{
    public const SIGNING_ROUND = 'signing_round';

    public const EDITABLE_SUBMISSIONS = 'editable_submissions';

    public const DATABASE_FIELDS_UPDATE = 'database_fields_update';

    public const MORNING_TAX_INVOICE = 'morning_tax_invoice';

    /** Morning's tax invoice (חשבונית מס). */
    public const MORNING_TAX_INVOICE_TYPE = 305;

    /** The form setting each conflict is reported against. */
    public const ATTRIBUTES = [
        self::SIGNING_ROUND => 'signing_flow_enabled',
        self::EDITABLE_SUBMISSIONS => 'editable_submissions',
        self::DATABASE_FIELDS_UPDATE => 'database_fields_update',
        self::MORNING_TAX_INVOICE => 'document.mode',
    ];

    /**
     * The conflicts of a form as it would be saved: `$form` carries the
     * incoming settings over the stored ones.
     *
     * @return list<string>
     */
    public function forForm(Form $form, ?array $block = null): array
    {
        $block ??= PaymentBlock::ofForm($form);
        if ($block === null) {
            return [];
        }

        $conflicts = [];
        if ($form->signing_flow_enabled && $form->exists && $form->signingSteps()->exists()) {
            $conflicts[] = self::SIGNING_ROUND;
        }
        if ((bool) $form->editable_submissions) {
            $conflicts[] = self::EDITABLE_SUBMISSIONS;
        }
        if (!empty($form->database_fields_update)) {
            $conflicts[] = self::DATABASE_FIELDS_UPDATE;
        }
        if (PaymentBlock::documentMode($block) === PaymentBlock::DOCUMENT_PROVIDER
            && $form->exists && $this->morningIssuesTaxInvoice($form)) {
            $conflicts[] = self::MORNING_TAX_INVOICE;
        }

        return $conflicts;
    }

    public static function message(string $conflict): string
    {
        return trans("validation.payment.cardcom.conflicts.{$conflict}");
    }

    /** Reverse guard: a signing round cannot start on a form that takes payments. */
    public function assertSigningRoundAllowed(Form $form, string $attribute = 'signing_flow_enabled'): void
    {
        if (PaymentBlock::formHasBlock($form)) {
            throw ValidationException::withMessages([$attribute => self::message(self::SIGNING_ROUND)]);
        }
    }

    /** Reverse guard: Morning may not issue a tax invoice where Cardcom already issues a document. */
    public function morningDocumentConflicts(Form $form, ?int $documentType): bool
    {
        if ($documentType !== self::MORNING_TAX_INVOICE_TYPE) {
            return false;
        }

        $block = PaymentBlock::ofForm($form);

        return $block !== null && PaymentBlock::documentMode($block) === PaymentBlock::DOCUMENT_PROVIDER;
    }

    private function morningIssuesTaxInvoice(Form $form): bool
    {
        return FormIntegration::query()
            ->where('form_id', $form->id)
            ->where('integration_id', 'morning')
            ->where('status', FormIntegration::STATUS_ACTIVE)
            ->get(['id', 'data'])
            ->contains(fn (FormIntegration $integration) => (int) (((array) $integration->data)['document_type'] ?? 0)
                === self::MORNING_TAX_INVOICE_TYPE);
    }
}
