<?php

namespace App\Services\Evidence\Processing;

use App\Models\Evidence\EvidenceObject;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use Illuminate\Support\Facades\Storage;

final class StagedObjectReader
{
    public function bytes(EvidenceRequest $request, EvidenceObject $object): string
    {
        if (! Storage::disk($object->disk)->exists($object->path)) {
            throw ProcessingFailure::nonRetryable('staged_object_missing', ['request_id' => $request->id, 'role' => $object->role, 'digest' => $object->digest]);
        }

        $bytes = Storage::disk($object->disk)->get($object->path);
        if (Digest::of($bytes) !== $object->digest || strlen($bytes) !== (int) $object->bytes) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::DIGEST_MISMATCH, ['request_id' => $request->id, 'role' => $object->role, 'digest' => $object->digest]);
        }

        $expected = match ($object->role) {
            'approval_input' => $request->approval_input_digest,
            'definition' => $request->definition_digest,
            'consent_event' => $request->consent_event_digest,
            default => null,
        };
        if ($expected !== null && $object->digest !== $expected) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::DIGEST_MISMATCH, ['request_id' => $request->id, 'role' => $object->role, 'digest' => $object->digest]);
        }

        return $bytes;
    }

    public function roleBytes(EvidenceRequest $request, string $role): string
    {
        $request->loadMissing('objects');
        $object = $request->objects->firstWhere('role', $role);
        if ($object === null) {
            throw ProcessingFailure::nonRetryable('staged_object_missing', ['request_id' => $request->id, 'role' => $role]);
        }

        return $this->bytes($request, $object);
    }

    public function roleObject(EvidenceRequest $request, string $role): array
    {
        return $this->normalize(CanonicalJson::decodeCanonical($this->roleBytes($request, $role)));
    }

    public function normalize(mixed $value): mixed
    {
        if (is_object($value) && method_exists($value, 'toArray')) {
            $value = $value->toArray();
        }
        if (is_array($value)) {
            return array_map(fn ($item) => $this->normalize($item), $value);
        }

        return $value;
    }
}
