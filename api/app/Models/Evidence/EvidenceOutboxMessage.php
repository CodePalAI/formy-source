<?php

namespace App\Models\Evidence;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class EvidenceOutboxMessage extends EvidenceModel
{
    protected $table = 'evidence_outbox';

    protected $guarded = [];

    /**
     * The outbox keeps an auto-increment key so rows drain in insertion order.
     */
    public function uniqueIds(): array
    {
        return [];
    }

    public static function markProcessed(int $id): void
    {
        static::query()->whereKey($id)->whereNull('processed_at')->update([
            'processed_at' => now(),
            'locked_until' => null,
            'last_error' => null,
        ]);
    }

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'attempts' => 'integer',
            'available_at' => 'immutable_datetime',
            'locked_until' => 'immutable_datetime',
            'processed_at' => 'immutable_datetime',
        ];
    }

    public function evidenceRequest(): BelongsTo
    {
        return $this->belongsTo(EvidenceRequest::class);
    }
}
