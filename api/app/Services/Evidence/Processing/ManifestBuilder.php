<?php

namespace App\Services\Evidence\Processing;

use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\EvidenceSchema;
use App\Services\Evidence\Core\EvidenceTime;
use Illuminate\Support\Str;

final class ManifestBuilder
{
    public function build(EvidenceRequest $request): string
    {
        $request->loadMissing('objects');

        $objects = $request->objects
            ->reject(fn ($object) => $object->role === 'certificate')
            ->map(fn ($object) => array_filter([
                'role' => EvidenceObjectRoles::contract($object->role),
                'media_type' => $object->media_type,
                'bytes' => (int) $object->bytes,
                'digest' => $object->digest,
                'name' => $object->name,
            ], fn ($value) => $value !== null))
            ->sortBy(fn ($entry) => $entry['role'].'|'.$entry['digest'])
            ->values()
            ->all();

        $manifest = [
            'type' => 'formy.evidence.manifest/v1',
            'environment' => $request->environment,
            'profile' => $request->profile,
            'request_id' => $request->id,
            'manifest_id' => (string) Str::uuid7(),
            'workspace_id' => (string) $request->workspace_id,
            'approval_input' => (string) $request->approval_input_digest,
            'consent_events' => [(string) $request->consent_event_digest],
            'allowlist_version' => (string) $request->allowlist_version,
            'objects' => $objects,
            'created_at' => EvidenceTime::format(now()),
        ];

        EvidenceSchema::validate($manifest);

        return CanonicalJson::encode($manifest);
    }
}
