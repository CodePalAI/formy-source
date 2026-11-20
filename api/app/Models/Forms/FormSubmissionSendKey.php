<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * What one public send key (App\Service\Forms\Submissions\PublicSendKey)
 * stored: the response its tries wrote, whether it matched that response by
 * its values, the highest try seen, and the response revision it was made
 * against and left behind. Kept for seven days (`forms:prune-send-keys`).
 */
class FormSubmissionSendKey extends Model
{
    protected $fillable = ['form_id', 'send_key'];

    protected $casts = [
        'form_id' => 'integer',
        'form_submission_id' => 'integer',
        'matched' => 'boolean',
        'attempt' => 'integer',
        'base_revision' => 'integer',
        'result_revision' => 'integer',
    ];

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'form_submission_id');
    }
}
