<?php

namespace App\Models\Integration;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DriveSubmissionFile extends Model
{
    public const STATE_PENDING = 'pending';
    public const STATE_UPLOADING = 'uploading';
    public const STATE_VERIFIED = 'verified';
    public const STATE_MISSING = 'missing';
    public const STATE_FAILED = 'failed';
    public const STATE_UNCERTAIN = 'uncertain';

    protected $guarded = ['id'];

    protected $hidden = ['storage_disk', 'storage_path', 'identity_marker', 'content_md5'];

    protected $attributes = ['state' => self::STATE_PENDING, 'attempts' => 0];

    protected function casts(): array
    {
        return [
            'attempts' => 'integer',
            'position' => 'integer',
            'size' => 'integer',
            'verified_at' => 'datetime',
        ];
    }

    public function delivery(): BelongsTo
    {
        return $this->belongsTo(DriveSubmissionDelivery::class, 'drive_submission_delivery_id');
    }
}
