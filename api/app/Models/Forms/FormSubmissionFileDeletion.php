<?php

namespace App\Models\Forms;

use App\Service\Forms\SubmissionFileDeletionKind;
use Illuminate\Database\Eloquent\Model;

/**
 * A storage object that should no longer exist.
 *
 * The row is the durable record of intent; it is deleted only once the object
 * is confirmed gone from the disk. `attempts` and `last_error` make a
 * permanently failing deletion visible rather than silent.
 */
class FormSubmissionFileDeletion extends Model
{
    protected $attributes = ['kind' => 'file'];

    protected $fillable = [
        'kind',
        'path',
        'disk',
        'workspace_id',
        'attempts',
        'last_error',
        'next_attempt_at',
        'inventory_id',
        'inventory_generation',
        'inventory_cleanup_due_at',
    ];

    protected function casts(): array
    {
        return [
            'kind' => SubmissionFileDeletionKind::class,
            'attempts' => 'integer',
            'workspace_id' => 'integer',
            'next_attempt_at' => 'datetime',
            'inventory_cleanup_due_at' => 'immutable_datetime',
        ];
    }
}
