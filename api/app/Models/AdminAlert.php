<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One item on the moderation queue rendered by `/admin/alerts`.
 *
 * Written by {@see \App\Service\Admin\AdminAlertService}, which is the only
 * thing that should create these — it owns the de-duplication window and the
 * outbound email, and a row inserted around it is a row nobody was told about.
 *
 * An alert describes something a detector *wants* done, never something it did.
 * Acting on it (blocking the account, unpublishing a form) stays a deliberate
 * admin action through the existing moderation endpoints.
 */
class AdminAlert extends Model
{
    use HasFactory;

    /** The detector would have blocked the account on its own. */
    public const SEVERITY_CRITICAL = 'critical';
    /** Flagged for a human to look at; no action was ever going to be taken. */
    public const SEVERITY_WARNING = 'warning';
    public const SEVERITY_INFO = 'info';

    public const TYPE_SPAM_FORM = 'spam.form';
    public const TYPE_SPAM_EMAIL_INTEGRATION = 'spam.email_integration';

    /**
     * A new subscription carries the nonprofit / student discount but its
     * owner was never approved for it.
     */
    public const TYPE_DISCOUNT_UNVERIFIED = 'billing.discount_unverified';

    /**
     * An approved nonprofit or student pays without the discount: the
     * subscription started without it, or lost it.
     */
    public const TYPE_DISCOUNT_MISSING = 'billing.discount_missing';

    /** An enterprise contract's AI pool reached 80% or 100% of the year. */
    public const TYPE_ENTERPRISE_AI_QUOTA = 'enterprise.ai_quota';

    /** An enterprise contract's SMS and WhatsApp pool reached 80% or 100%. */
    public const TYPE_ENTERPRISE_MESSAGING_QUOTA = 'enterprise.messaging_quota';

    /** An enterprise contract's development hours bank reached 80% or 100%. */
    public const TYPE_ENTERPRISE_HOURS_BANK = 'enterprise.hours_bank';

    /** An enterprise customer's public responses passed the month's coordination threshold. */
    public const TYPE_ENTERPRISE_RESPONSES = 'enterprise.responses';

    /** An enterprise contract is coming to its end, or has ended. */
    public const TYPE_ENTERPRISE_RENEWAL = 'enterprise.renewal';

    /**
     * A brand-new account's email notifications to outside recipients are
     * held back by the anti-phishing limit (EmailIntegration::riskLimitReached).
     */
    public const TYPE_EMAIL_RISK_LIMIT = 'email.risk_limit';

    /**
     * A vendor Formy pays (OpenAI, AWS, Micropay...) needs a top-up, is near a
     * quota, or its cost check is failing; or it recovered. See /admin/costs.
     */
    public const TYPE_COSTS_PROVIDER = 'costs.provider';

    protected $fillable = [
        'type',
        'severity',
        'user_id',
        'user_name',
        'user_email',
        'target_type',
        'target_id',
        'title',
        'reason',
        'meta',
        'acknowledged_at',
        'acknowledged_by',
    ];

    protected function casts(): array
    {
        return [
            'meta' => 'array',
            'acknowledged_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function acknowledger(): BelongsTo
    {
        return $this->belongsTo(User::class, 'acknowledged_by');
    }

    public function scopeUnacknowledged(Builder $query): Builder
    {
        return $query->whereNull('acknowledged_at');
    }

    public function scopeAcknowledged(Builder $query): Builder
    {
        return $query->whereNotNull('acknowledged_at');
    }

    public function isAcknowledged(): bool
    {
        return $this->acknowledged_at !== null;
    }

    /**
     * @return array<int, string>
     */
    public static function severities(): array
    {
        return [self::SEVERITY_CRITICAL, self::SEVERITY_WARNING, self::SEVERITY_INFO];
    }

    /**
     * @return array<int, string>
     */
    public static function types(): array
    {
        return [
            self::TYPE_SPAM_FORM,
            self::TYPE_SPAM_EMAIL_INTEGRATION,
            self::TYPE_DISCOUNT_UNVERIFIED,
            self::TYPE_DISCOUNT_MISSING,
            self::TYPE_ENTERPRISE_AI_QUOTA,
            self::TYPE_ENTERPRISE_MESSAGING_QUOTA,
            self::TYPE_ENTERPRISE_HOURS_BANK,
            self::TYPE_ENTERPRISE_RESPONSES,
            self::TYPE_ENTERPRISE_RENEWAL,
            self::TYPE_COSTS_PROVIDER,
            self::TYPE_EMAIL_RISK_LIMIT,
        ];
    }
}
