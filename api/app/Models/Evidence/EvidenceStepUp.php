<?php

namespace App\Models\Evidence;

use App\Models\AdminSecurityKey;
use App\Models\User;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class EvidenceStepUp extends EvidenceModel
{
    public const PURPOSE_PAUSE = 'pause';
    public const PURPOSE_RESUME = 'resume';
    public const PURPOSE_RETRY = 'retry';
    public const PURPOSE_CHANGE_APPROVE = 'change.approve';
    public const PURPOSE_CHANGE_EXECUTE = 'change.execute';
    public const PURPOSE_HOLD_PLACE = 'hold.place';
    public const PURPOSE_NOTICE_POST = 'notice.post';
    public const PURPOSE_NOTICE_CLEAR = 'notice.clear';
    public const PURPOSE_INCIDENT_MARK_SENT = 'incident.mark_sent';
    public const PURPOSE_SECURITY_KEY_DELETE = 'security_key.delete';
    public const PURPOSE_SECURITY_KEY_ADD = 'security_key.add';
    // Enterprise contracts: what a customer pays or gets, and what cannot be undone.
    public const PURPOSE_ENTERPRISE_MONEY = 'enterprise.money';
    public const PURPOSE_ENTERPRISE_DESTRUCTIVE = 'enterprise.destructive';

    public const PURPOSES = [
        self::PURPOSE_PAUSE,
        self::PURPOSE_RESUME,
        self::PURPOSE_RETRY,
        self::PURPOSE_CHANGE_APPROVE,
        self::PURPOSE_CHANGE_EXECUTE,
        self::PURPOSE_HOLD_PLACE,
        self::PURPOSE_NOTICE_POST,
        self::PURPOSE_NOTICE_CLEAR,
        self::PURPOSE_INCIDENT_MARK_SENT,
        self::PURPOSE_SECURITY_KEY_DELETE,
        self::PURPOSE_SECURITY_KEY_ADD,
        self::PURPOSE_ENTERPRISE_MONEY,
        self::PURPOSE_ENTERPRISE_DESTRUCTIVE,
    ];

    /**
     * What a key may approve while it is still in its cooling-off period
     * (evidence.security_keys.cooling_off_hours, G09 review F2). These only add
     * protection, retry stuck work, or add another key. Everything else waits until
     * the key is old enough, so a key added by someone who stole the password and a
     * two-factor code can't be used at once to resume, release or remove anything.
     */
    public const NEW_KEY_PURPOSES = [
        self::PURPOSE_PAUSE,
        self::PURPOSE_HOLD_PLACE,
        self::PURPOSE_RETRY,
        self::PURPOSE_SECURITY_KEY_ADD,
    ];

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'verified_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
            'consumed_at' => 'immutable_datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function securityKey(): BelongsTo
    {
        return $this->belongsTo(AdminSecurityKey::class, 'admin_security_key_id');
    }
}
