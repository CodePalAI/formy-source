<?php

namespace App\Services\Evidence\Processing;

use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\EvidenceSchema;
use App\Services\Evidence\Core\EvidenceTime;

final class DeliveryBuilder
{
    public function build(EvidenceRequest $request): string
    {
        $request->loadMissing('objects');
        $certificate = $request->objects->firstWhere('role', 'certificate');
        if ($certificate === null) {
            throw ProcessingFailure::nonRetryable('certificate_missing', ['request_id' => $request->id]);
        }

        $delivery = [
            'type' => 'formy.evidence.delivery/v1',
            'environment' => $request->environment,
            'completion_id' => (string) $request->completion_id,
            'completion' => (string) $request->completion_digest,
            'objects' => [[
                'role' => 'completion-certificate',
                'media_type' => $certificate->media_type,
                'bytes' => (int) $certificate->bytes,
                'digest' => $certificate->digest,
            ]],
            'created_at' => EvidenceTime::format(now()),
        ];

        EvidenceSchema::validate($delivery);

        return CanonicalJson::encode($delivery);
    }
}
