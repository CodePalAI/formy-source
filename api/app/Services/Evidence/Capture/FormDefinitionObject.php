<?php

declare(strict_types=1);

namespace App\Services\Evidence\Capture;

use App\Models\Forms\Form;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EvidenceValue;
use App\Services\Signature\SignatureEvidenceIntegrity;

final class FormDefinitionObject
{
    public function build(Form $form): array
    {
        $definition = $this->definition($form);

        return [
            'type' => 'formy.evidence.form-definition/v1',
            'form_id' => (string) $form->id,
            'definition_digest' => Digest::ofValue($definition),
            'definition' => $definition,
        ];
    }

    public function definitionDigest(Form $form): string
    {
        return Digest::ofValue($this->definition($form));
    }

    public function definition(Form $form): array
    {
        return EvidenceValue::normalize(SignatureEvidenceIntegrity::snapshot($form))->toArray();
    }
}
