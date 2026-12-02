<?php

namespace App\Models\Email;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * An address we may not send to.
 *
 * @property string $email
 * @property string $scope
 * @property string $reason
 */
class EmailSuppression extends Model
{
    use HasFactory;

    /** Blocks every category, including transactional. */
    public const SCOPE_ALL = 'all';

    /** Blocks lifecycle and marketing; leaves transactional and operational. */
    public const SCOPE_OPTIONAL = 'optional';

    public const SCOPES = [
        self::SCOPE_ALL,
        self::SCOPE_OPTIONAL,
        EmailMessage::CATEGORY_TRANSACTIONAL,
        EmailMessage::CATEGORY_LIFECYCLE,
        EmailMessage::CATEGORY_MARKETING,
        EmailMessage::CATEGORY_OPERATIONAL,
    ];

    public const REASON_HARD_BOUNCE = 'hard_bounce';
    public const REASON_COMPLAINT = 'complaint';
    public const REASON_UNSUBSCRIBE = 'unsubscribe';
    public const REASON_MANUAL = 'manual';
    public const REASON_INVALID = 'invalid';

    public const REASONS = [
        self::REASON_HARD_BOUNCE,
        self::REASON_COMPLAINT,
        self::REASON_UNSUBSCRIBE,
        self::REASON_MANUAL,
        self::REASON_INVALID,
    ];

    /**
     * The categories each scope blocks.
     *
     * Held here rather than computed in the gate so "what does this row stop"
     * is answerable from the row, which is what the admin screen shows.
     */
    public const SCOPE_BLOCKS = [
        self::SCOPE_ALL => EmailMessage::CATEGORIES,
        self::SCOPE_OPTIONAL => [
            EmailMessage::CATEGORY_LIFECYCLE,
            EmailMessage::CATEGORY_MARKETING,
        ],
    ];

    protected $fillable = [
        'email',
        'scope',
        'reason',
        'source',
        'expires_at',
        'created_by',
        'email_message_id',
        'note',
    ];

    protected $casts = [
        'expires_at' => 'datetime',
    ];

    /**
     * Addresses are compared case-insensitively everywhere else in the world,
     * so normalising on write is what keeps a lookup from silently missing.
     */
    public function setEmailAttribute(?string $value): void
    {
        $this->attributes['email'] = $value === null ? null : mb_strtolower(trim($value));
    }

    public static function normalize(?string $email): string
    {
        return mb_strtolower(trim((string) $email));
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->where(function ($inner) {
            $inner->whereNull('expires_at')->orWhere('expires_at', '>', now());
        });
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function message(): BelongsTo
    {
        return $this->belongsTo(EmailMessage::class, 'email_message_id');
    }

    /**
     * Does this row stop mail of the given category?
     */
    public function blocks(?string $category): bool
    {
        if ($category === null) {
            return true;
        }

        return in_array($category, self::SCOPE_BLOCKS[$this->scope] ?? [$this->scope], true);
    }
}
