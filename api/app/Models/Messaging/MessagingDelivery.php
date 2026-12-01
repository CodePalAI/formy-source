<?php

namespace App\Models\Messaging;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class MessagingDelivery extends Model
{
    protected $fillable = [
        'uuid', 'workspace_id', 'user_id', 'participant_id', 'form_id', 'submission_id',
        'provider', 'channel', 'purpose', 'recipient_masked', 'recipient_hash',
        'waba_id', 'sender_phone_number_id', 'provider_message_id', 'provider_message_key',
        'status', 'result_status', 'error_code', 'accepted_at', 'completed_at',
        'sent_at', 'delivered_at', 'read_at', 'failed_at', 'status_at',
    ];

    protected $attributes = [
        'status' => 'pending',
    ];

    protected function casts(): array
    {
        return [
            'accepted_at' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
            'sent_at' => 'immutable_datetime',
            'delivered_at' => 'immutable_datetime',
            'read_at' => 'immutable_datetime',
            'failed_at' => 'immutable_datetime',
            'status_at' => 'immutable_datetime',
        ];
    }

    public function events(): HasMany
    {
        return $this->hasMany(MessagingDeliveryEvent::class, 'delivery_id');
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    /** The account holder a platform message (the WhatsApp welcome) went to. */
    public function user(): BelongsTo
    {
        return $this->belongsTo(\App\Models\User::class);
    }

    public function participant(): BelongsTo
    {
        return $this->belongsTo(FormSubmissionParticipant::class, 'participant_id');
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'submission_id');
    }
}
