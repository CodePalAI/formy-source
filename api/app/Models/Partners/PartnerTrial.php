<?php

namespace App\Models\Partners;

use App\Models\Billing\ProGrantOffer;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One partner trial per partner organization, ever. See
 * 2026_10_24_200300_create_partner_trials_table.
 */
class PartnerTrial extends Model
{
    protected $fillable = [
        'partner',
        'external_org_id',
        'partner_connection_id',
        'workspace_id',
        'user_id',
        'email_hash',
        'pro_grant_offer_id',
        'started_at',
        'ends_at',
        'sms_allowance',
        'sms_used',
        'recap_10_sent_at',
        'recap_13_sent_at',
    ];

    protected $casts = [
        'started_at' => 'datetime',
        'ends_at' => 'datetime',
        'sms_allowance' => 'integer',
        'sms_used' => 'integer',
        'recap_10_sent_at' => 'datetime',
        'recap_13_sent_at' => 'datetime',
    ];

    public static function hashEmail(string $email): string
    {
        return hash('sha256', 'partner-trial:' . strtolower(trim($email)));
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(PartnerConnection::class, 'partner_connection_id');
    }

    public function offer(): BelongsTo
    {
        return $this->belongsTo(ProGrantOffer::class, 'pro_grant_offer_id');
    }

    public function isRunning(): bool
    {
        return $this->ends_at !== null && $this->ends_at->isFuture();
    }

    public function smsLeft(): int
    {
        return max(0, (int) $this->sms_allowance - (int) $this->sms_used);
    }
}
