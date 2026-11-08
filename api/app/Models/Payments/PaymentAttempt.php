<?php

namespace App\Models\Payments;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One hosted payment page Formy asked the provider for.
 *
 * `public_id` goes to the provider as the value it echoes back, and the
 * per-attempt webhook URL carries a separate random secret stored here only
 * as a hash. Neither is trusted on its own: an attempt becomes `paid` only
 * after Formy has asked the provider directly with the business's
 * credentials and every fact in the answer matched.
 */
class PaymentAttempt extends Model
{
    use HasFactory;

    public const STATUS_CREATING = 'creating';
    public const STATUS_OPEN = 'open';
    public const STATUS_PAID = 'paid';
    /** Card declined. Not final: the payer may retry on the same page. */
    public const STATUS_DECLINED = 'declined';
    public const STATUS_CANCELLED = 'cancelled';
    public const STATUS_EXPIRED = 'expired';
    /** The page could not be created or checked; retried until it expires. */
    public const STATUS_ERROR = 'error';
    /** The provider reported a charge that does not match what was asked. */
    public const STATUS_AMOUNT_MISMATCH = 'amount_mismatch';
    /** A second successful charge for a response that was already paid. */
    public const STATUS_DUPLICATE_PAID = 'duplicate_paid';

    /** Nothing more will change for these. */
    public const FINAL_STATUSES = [
        self::STATUS_PAID,
        self::STATUS_CANCELLED,
        self::STATUS_EXPIRED,
        self::STATUS_AMOUNT_MISMATCH,
        self::STATUS_DUPLICATE_PAID,
    ];

    /** Charges someone has to look at in the provider's dashboard. */
    public const ISSUE_STATUSES = [
        self::STATUS_DUPLICATE_PAID,
        self::STATUS_AMOUNT_MISMATCH,
    ];

    public const FLAG_INSTALLMENTS_ABOVE_MAX = 'installments_above_max';

    protected $table = 'payment_attempts';

    protected $fillable = [
        'public_id',
        'form_payment_id',
        'payment_connection_id',
        'provider',
        'provider_session_id',
        'webhook_token_hash',
        'status',
        'amount_minor',
        'currency',
        'max_installments',
        'expires_at',
        'next_verification_at',
        'verification_count',
        'last_verified_at',
        'last_provider_code',
        'last_provider_message',
        'webhook_received_at',
        'webhook_count',
        'transaction_id',
        'approval_number',
        'paid_amount_minor',
        'coin_id',
        'installments',
        'first_payment_minor',
        'const_payment_minor',
        'card_last4',
        'card_brand',
        'card_issuer',
        'is_foreign_card',
        'document_type',
        'document_number',
        'document_url',
        'provider_operation',
        'verified_at',
        'flags',
        'test_mode',
    ];

    protected $hidden = [
        'webhook_token_hash',
    ];

    protected $attributes = [
        'status' => self::STATUS_CREATING,
        'currency' => 'ILS',
        'max_installments' => 1,
        'verification_count' => 0,
        'webhook_count' => 0,
        'test_mode' => false,
    ];

    protected function casts(): array
    {
        return [
            'amount_minor' => 'integer',
            'max_installments' => 'integer',
            'expires_at' => 'datetime',
            'next_verification_at' => 'datetime',
            'verification_count' => 'integer',
            'last_verified_at' => 'datetime',
            'webhook_received_at' => 'datetime',
            'webhook_count' => 'integer',
            'paid_amount_minor' => 'integer',
            'coin_id' => 'integer',
            'installments' => 'integer',
            'first_payment_minor' => 'integer',
            'const_payment_minor' => 'integer',
            'is_foreign_card' => 'boolean',
            'verified_at' => 'datetime',
            'flags' => 'array',
            'test_mode' => 'boolean',
        ];
    }

    public static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }

    public function formPayment(): BelongsTo
    {
        return $this->belongsTo(FormPayment::class);
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(PaymentConnection::class, 'payment_connection_id')->withTrashed();
    }

    public function isFinal(): bool
    {
        return in_array($this->status, self::FINAL_STATUSES, true);
    }

    public function hasFlag(string $flag): bool
    {
        return in_array($flag, (array) ($this->flags ?? []), true);
    }
}
