<?php

declare(strict_types=1);

namespace App\Services\Evidence\Capture;

use App\Models\Forms\Form;
use App\Models\Evidence\EvidenceRequest;

final class ApprovalInputObject
{
    public function __construct(
        private readonly VisibleContent $visibleContent,
        private readonly DisclosureRegistry $disclosures,
    ) {
    }

    public function build(Form $form, array $answers, EvidenceRequest $request, array $definitionObject, array $bindingClaims, array $objectRefs, array $rawConsent): array
    {
        $capacity = (string) $request->signer_capacity;
        $locale = (string) ($rawConsent['agreement_locale'] ?? ($form->language ?: 'he'));
        $version = (string) ($rawConsent['disclosure_version'] ?? 'he-v2');

        return [
            'type' => 'formy.evidence.approval-input/v1',
            'environment' => (string) config('evidence.environment'),
            'profile' => EvidenceRequest::PROFILE_PROTECTED,
            'request_id' => (string) $request->id,
            'workspace_id' => (string) $request->workspace_id,
            'form' => [
                'id' => (string) $form->id,
                'title' => (string) $form->title,
                'language' => (string) ($form->language ?? 'he'),
                'direction' => $form->layout_rtl ? 'rtl' : 'ltr',
                'definition_digest' => (string) $definitionObject['definition_digest'],
                'definition_object' => (string) $request->definition_digest,
            ],
            'purpose' => [
                'code' => (string) $request->purpose_code,
                'allowlist_version' => (string) $request->allowlist_version,
            ],
            'signer_capacity' => [
                'code' => $capacity,
                'declared' => true,
                'statement' => array_key_exists('capacity_statement_text', $bindingClaims)
                    ? $bindingClaims['capacity_statement_text']
                    : ($capacity === 'self' ? null : trans("evidence.capacity_statements.{$capacity}", [], $form->language ?: 'he')),
            ],
            'binding' => [
                'id' => (string) ($bindingClaims['id'] ?? ''),
                'issued_at' => (string) ($bindingClaims['issued_at'] ?? ''),
                'origin' => (string) config('app.front_url', config('app.url')),
            ],
            'content' => $this->visibleContent->extract($form, $answers, $objectRefs),
            'disclosure' => [
                'version' => $version,
                'text' => $this->disclosures->text($version, $locale) ?? '',
                'locale' => $locale,
            ],
        ];
    }
}
