<?php

namespace App\Models\Integration;

use Illuminate\Database\Eloquent\Model;

/**
 * An at-most-once claim, not a queue of messages to retry. Kept independently
 * of the short-lived event history so cleaning that history cannot resend SMS.
 */
class FormSmsNotificationRun extends Model
{
    protected $fillable = [
        'workspace_id', 'form_integration_id', 'form_submission_id', 'event_id', 'status', 'data',
    ];

    protected function casts(): array
    {
        return ['data' => 'array'];
    }
}
