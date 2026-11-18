<?php

namespace App\Models\Review;

use App\Models\User;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One problem found in a proposal, pinned to a page.
 *
 * `bbox` is [x0, y0, x1, y1] in 0..1000 of the displayed page, origin top
 * left; `locations` lists every place the finding applies to when there is
 * more than one (the first is `page`/`bbox`); `number` is its tag, 1..N in
 * reading order, blocking and review findings first, then notes.
 * `severity`: `blocking` (לא להגשה), `review` (a person must confirm before
 * submitting) or `note` (הערה: never changes the verdict). `verified` means
 * a zoomed second look confirmed it ("אומת בהגדלה").
 */
class ReviewFinding extends Model
{
    use HasUuids;

    public const SEVERITY_BLOCKING = 'blocking';
    public const SEVERITY_REVIEW = 'review';
    public const SEVERITY_NOTE = 'note';

    public const SEVERITIES = [self::SEVERITY_BLOCKING, self::SEVERITY_REVIEW, self::SEVERITY_NOTE];

    public const CATEGORIES = [
        'signature', 'missing_field', 'unanswered', 'questionnaire', 'needs', 'payment', 'id_number',
        'name_format', 'cross_page', 'consistency', 'attachment', 'other',
    ];

    public const OWNERS = ['agent', 'client', 'office'];

    public const STATUS_OPEN = 'open';
    public const STATUS_DISMISSED = 'dismissed';

    protected $fillable = [
        'document_id', 'workspace_id', 'number', 'rule_id', 'severity', 'category', 'title_he', 'detail_he', 'fix_he',
        'owner', 'person_he', 'section_he', 'page', 'bbox', 'locations', 'related', 'verified', 'verification', 'confidence',
        'source', 'status', 'dismissed_reason', 'dismissed_by', 'dismissed_at', 'seen_at',
    ];

    protected function casts(): array
    {
        return [
            'bbox' => 'array',
            'locations' => 'array',
            'related' => 'array',
            'verification' => 'array',
            'verified' => 'boolean',
            'confidence' => 'float',
            'number' => 'integer',
            'page' => 'integer',
            'dismissed_at' => 'datetime',
            'seen_at' => 'datetime',
        ];
    }

    public function document(): BelongsTo
    {
        return $this->belongsTo(ReviewDocument::class, 'document_id');
    }

    public function dismisser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dismissed_by');
    }

    public function isOpen(): bool
    {
        return $this->status === self::STATUS_OPEN;
    }
}
