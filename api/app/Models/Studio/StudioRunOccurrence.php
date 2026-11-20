<?php

namespace App\Models\Studio;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One place in the selection where a rename needs judgment, with the model's
 * suggestion and the person's decision. Protected rows (law citations and
 * the rule's exceptions) are shown and never changed.
 */
class StudioRunOccurrence extends Model
{
    use HasUuids;

    public const UPDATED_AT = null;

    public const KIND_NAME = 'name';
    public const KIND_VARIANT = 'variant';
    public const KIND_AMBIGUOUS = 'ambiguous';
    public const KIND_EXCEPTION = 'exception';

    public const BRAND_REFERENCE = 'brand_reference';
    public const LEGAL_INSTRUMENT = 'legal_instrument';
    public const LAW_CITATION = 'law_citation';
    public const OTHER_ENTITY = 'other_entity';

    public const CLASSES = [self::BRAND_REFERENCE, self::LEGAL_INSTRUMENT, self::LAW_CITATION, self::OTHER_ENTITY];

    protected $table = 'studio_run_occurrences';

    protected $guarded = ['id'];

    protected $casts = [
        'suggestion' => 'array',
        'protected' => 'boolean',
        'needs_review' => 'boolean',
        'ordinal' => 'integer',
        'page' => 'integer',
    ];

    public function run(): BelongsTo
    {
        return $this->belongsTo(StudioRun::class, 'run_id');
    }

    public function document(): BelongsTo
    {
        return $this->belongsTo(StudioDocument::class, 'document_id')->withTrashed();
    }

    /** What the run will do here: the person's decision, else the suggestion's. */
    public function effectiveDecision(): ?string
    {
        if ($this->protected) {
            return 'keep';
        }

        return $this->decision ?? ($this->suggestion['decision'] ?? null);
    }
}
