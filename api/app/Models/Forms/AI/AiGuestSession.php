<?php

namespace App\Models\Forms\AI;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * The capability behind one guest conversion: the hash of the token that reads
 * it, how long it reads it for, and the hashed IP and device the guest's daily
 * limits were charged to. Never the token itself, never a raw address.
 *
 * @see \App\Service\AI\Guest\GuestAiCapabilities
 */
class AiGuestSession extends Model
{
    protected $table = 'ai_guest_sessions';

    protected $fillable = [
        'ai_form_completion_id',
        'token_hash',
        'device_hash',
        'ip_hash',
        'consent_version',
        'charged_on',
        'expires_at',
        'claimable_until',
        'claimed_by_user_id',
        'claimed_at',
    ];

    protected $hidden = [
        'token_hash',
        'device_hash',
        'ip_hash',
    ];

    protected function casts(): array
    {
        return [
            'charged_on' => 'date',
            'expires_at' => 'datetime',
            'claimable_until' => 'datetime',
            'claimed_at' => 'datetime',
        ];
    }

    public function completion(): BelongsTo
    {
        return $this->belongsTo(AiFormCompletion::class, 'ai_form_completion_id');
    }

    public function claimedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'claimed_by_user_id');
    }

    /** Whether the guest may still read the result. */
    public function previewOpen(): bool
    {
        return $this->claimed_at === null && $this->expires_at->isFuture();
    }

    /** Whether the result may still be claimed into an account. */
    public function claimOpen(): bool
    {
        return $this->claimable_until->isFuture();
    }
}
