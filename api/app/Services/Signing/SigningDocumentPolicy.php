<?php

namespace App\Services\Signing;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Services\Evidence\Admission\UseAllowlist;
use Illuminate\Validation\ValidationException;

/**
 * An author-declared use restriction, not classification of document content.
 */
class SigningDocumentPolicy
{
    public static function types(): array
    {
        return app(UseAllowlist::class)->allCodes();
    }

    public static function assertSupported(Form $form): void
    {
        if (app(UseAllowlist::class)->isBlocked((string) $form->signing_document_type)) {
            throw ValidationException::withMessages([
                'signing_document_type' => trans('messages.signing.unsupported_document_type'),
            ]);
        }
    }

    public static function assertSetupAllowed(Form $form): void
    {
        if ($form->signing_flow_enabled
            || collect($form->properties ?? [])->contains(fn ($field) => ($field['type'] ?? null) === 'signature')) {
            self::assertSupported($form);
        }
    }

    public static function assertSubmissionAllowed(Form $form, array $data, bool $isPartial = false): void
    {
        if (! app(UseAllowlist::class)->isBlocked((string) $form->signing_document_type)) {
            return;
        }

        if (FormSubmission::dataContainsSignature($form, $data)
            || (!$isPartial && $form->signing_flow_enabled
                && SigningFlowService::make()->shouldInitiate($form, false, $data))) {
            self::assertSupported($form);
        }
    }
}
