<?php

namespace App\Services\Evidence\Processing;

use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EvidenceSchema;
use App\Services\Evidence\Core\EvidenceTime;

final class CompletionBuilder
{
    public function __construct(private readonly StagedObjectReader $objects)
    {
    }

    public function build(EvidenceRequest $request, string $completionId): string
    {
        $request->loadMissing('objects');
        $consent = $this->objects->roleObject($request, 'consent_event');
        foreach (['participant.ref', 'verification.channel'] as $path) {
            if (! is_string(data_get($consent, $path))) {
                throw ProcessingFailure::nonRetryable('consent_event_missing', ['request_id' => $request->id, 'path' => $path]);
            }
        }

        $receiptDigests = $request->objects
            ->reject(fn ($object) => $object->role === 'certificate')
            ->pluck('receipt_digest')
            ->filter()
            ->sort()
            ->values()
            ->all();

        $completion = [
            'type' => 'formy.evidence.completion/v1',
            'environment' => $request->environment,
            'profile' => $request->profile,
            'completion_id' => $completionId,
            'request_id' => $request->id,
            'workspace_id' => (string) $request->workspace_id,
            'outcome' => 'completed',
            'manifest' => (string) $request->manifest_digest,
            'manifest_attestation' => Digest::of((string) ($request->manifest_attestation['attestation'] ?? '')),
            'approval_input' => (string) $request->approval_input_digest,
            'consent_events' => [(string) $request->consent_event_digest],
            'receipts' => $receiptDigests,
            'participants' => [[
                'ref' => (string) data_get($consent, 'participant.ref'),
                'role' => 'signer',
                'action' => 'approve',
                'verification' => (string) data_get($consent, 'verification.channel'),
            ]],
            'time_evidence' => null,
            'reserved_at' => EvidenceTime::format(now()),
        ];

        EvidenceSchema::validate($completion);

        return CanonicalJson::encode($completion);
    }
}
