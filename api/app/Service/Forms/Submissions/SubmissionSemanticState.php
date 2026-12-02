<?php

namespace App\Service\Forms\Submissions;

use App\Models\Forms\FormSubmission;
use Illuminate\Support\Arr;

final class SubmissionSemanticState
{
    public const COLUMNS = [
        'data', 'status', 'completion_time', 'completed_at', 'is_signed', 'meta',
        'routing_status', 'current_routing_order', 'revision', 'routing_started_at',
        'routing_completed_at', 'evidence_chain_heads', 'form_structure_hash',
    ];

    public const IDENTITY = ['id', 'form_id', 'public_id', 'created_at'];

    public const OPERATIONAL_META = [
        'ip_address', 'signed_pdf_artifacts', 'signed_pdf_artifacts_superseded', 'signature_evidence.seal',
    ];

    public static function changed(FormSubmission $submission): bool
    {
        foreach (array_intersect(array_keys($submission->getDirty()), self::COLUMNS) as $key) {
            $before = $submission->getOriginal($key);
            $after = $submission->getAttribute($key);
            if ($key === 'meta') {
                $before = self::materialMeta($before);
                $after = self::materialMeta($after);
            }
            if (self::canonical($before) !== self::canonical($after)) {
                return true;
            }
        }

        return false;
    }

    public static function materialMeta(?array $meta): array
    {
        $meta ??= [];
        foreach (self::OPERATIONAL_META as $path) {
            Arr::forget($meta, $path);
        }

        return $meta;
    }

    public static function canonical(mixed $value): mixed
    {
        if (!is_array($value)) {
            return $value;
        }
        if (!array_is_list($value)) {
            ksort($value);
        }

        return array_map(self::canonical(...), $value);
    }
}
