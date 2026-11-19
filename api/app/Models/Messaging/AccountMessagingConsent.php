<?php

namespace App\Models\Messaging;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AccountMessagingConsent extends Model
{
    public const PURPOSE_ACCOUNT_WELCOME = 'account_welcome';

    public const SOURCE_REGISTER = 'register';

    public const SOURCE_PHONE_STEP = 'phone_step';

    public const SOURCE_SETTINGS = 'settings';

    public const SOURCE_ADMIN_TEST = 'admin_test';

    public const SOURCES = [
        self::SOURCE_REGISTER,
        self::SOURCE_PHONE_STEP,
        self::SOURCE_SETTINGS,
        self::SOURCE_ADMIN_TEST,
    ];

    protected $fillable = [
        'user_id', 'channel', 'purpose', 'recipient_hash', 'notice_version', 'source',
        'ip', 'user_agent', 'granted_at', 'revoked_at', 'revoked_reason',
    ];

    protected function casts(): array
    {
        return ['granted_at' => 'immutable_datetime', 'revoked_at' => 'immutable_datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->whereNull('revoked_at')->where('granted_at', '<=', now());
    }
}
