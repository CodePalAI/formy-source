<?php

namespace App\Models\Forms;

use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use App\Service\Forms\Submissions\Files\SubmissionFilePrincipalKind;
use App\Service\Forms\Submissions\Files\SubmissionFileSourceKind;
use App\Service\Forms\Submissions\Files\SubmissionFileState;
use Illuminate\Database\Eloquent\Model;
use LogicException;

final class SubmissionFileObject extends Model
{
    public $incrementing = false;
    protected $keyType = 'string';
    protected $guarded = ['*'];

    public const IDENTITY = [
        'id', 'generation', 'backend_binding', 'workspace_id', 'form_id', 'field_id',
        'principal_kind', 'actor_id', 'form_revision', 'submission_id', 'submission_revision',
        'intent_binding', 'source_kind', 'disk', 'path', 'reference', 'reserved_bytes',
        'expires_at', 'cleanup_seconds', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'workspace_id' => 'integer', 'form_id' => 'integer', 'actor_id' => 'integer',
            'form_revision' => 'integer', 'submission_id' => 'integer', 'submission_revision' => 'integer',
            'reserved_bytes' => 'integer', 'bytes' => 'integer', 'adopted_submission_id' => 'integer',
            'principal_kind' => SubmissionFilePrincipalKind::class,
            'source_kind' => SubmissionFileSourceKind::class, 'state' => SubmissionFileState::class,
            'expires_at' => 'immutable_datetime', 'cleanup_seconds' => 'integer',
            'erased_at' => 'immutable_datetime',
        ];
    }

    public function save(array $options = [])
    {
        if ($this->exists) {
            if ($this->isDirty(self::IDENTITY)
                || !$this->getOriginal('state')->permits($this->state)
                || ($this->getOriginal('state') !== SubmissionFileState::Writing
                    && $this->isDirty(['bytes', 'digest', 'mime_type', 'name']))
                || ($this->getOriginal('adopted_submission_id') !== null && $this->isDirty('adopted_submission_id'))) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
            }
        }
        if (!parent::save($options)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }

        return true;
    }

    public function delete()
    {
        throw new LogicException('Native file generations retain their terminal inventory record.');
    }
}
