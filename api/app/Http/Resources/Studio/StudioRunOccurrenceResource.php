<?php

namespace App\Http\Resources\Studio;

use App\Models\Studio\StudioRunOccurrence;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin StudioRunOccurrence
 */
class StudioRunOccurrenceResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        /** @var StudioRunOccurrence $occurrence */
        $occurrence = $this->resource;
        $suggestion = (array) ($occurrence->suggestion ?? []);
        $document = $occurrence->relationLoaded('document') ? $occurrence->document : null;

        return [
            'id' => $occurrence->id,
            'rule_id' => $occurrence->rule_id,
            'kind' => $occurrence->kind,
            'pattern' => $occurrence->pattern,
            'document' => $document === null ? ['id' => $occurrence->document_id] : [
                'id' => $document->id,
                'title' => $document->title,
                'form_code' => $document->form_code,
            ],
            'page' => $occurrence->page,
            'before' => $occurrence->before,
            'match' => $occurrence->match,
            'after' => $occurrence->after,
            'context_class' => $occurrence->context_class,
            'suggestion' => $suggestion === [] ? null : [
                'decision' => $suggestion['decision'] ?? null,
                'replacement' => $suggestion['replacement'] ?? null,
                'confidence' => $suggestion['confidence'] ?? null,
                'reason_he' => $suggestion['reason_he'] ?? null,
                'needs_review' => (bool) ($suggestion['needs_review'] ?? false),
            ],
            'decision' => $occurrence->decision,
            'protected' => (bool) $occurrence->protected,
        ];
    }
}
