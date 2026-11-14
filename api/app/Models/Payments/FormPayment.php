<?php

namespace App\Models\Payments;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * What one response owes, and whether it has been paid.
 *
 * The amount is computed on the server from the form and the answers when the
 * response is stored, and is never taken from the browser. The row outlives
 * the response (the foreign key nulls on delete), so the money trail stays
 * auditable.
 *
 * `completion_dispatched_at` is the at-most-once guard: the one caller whose
 * conditional update sets it, once the payment is paid, is the only one that
 * sends the response's notifications and deliveries (SubmissionCompletion).
 */
class FormPayment extends Model
{
    use HasFactory;

    public const STATUS_AWAITING = 'awaiting_payment';
    public const STATUS_PAID = 'paid';
    public const STATUS_EXPIRED = 'expired';
    public const STATUS_CANCELLED = 'cancelled';
    /** Money arrived but something about it needs a person (e.g. a second payment). */
    public const STATUS_NEEDS_REVIEW = 'needs_review';

    public const STATUSES = [
        self::STATUS_AWAITING,
        self::STATUS_PAID,
        self::STATUS_EXPIRED,
        self::STATUS_CANCELLED,
        self::STATUS_NEEDS_REVIEW,
    ];

    public const PAYER_RESPONDENT = 'respondent';

    public const DOCUMENT_NONE = 'none';
    /** The provider issues the receipt or invoice itself. */
    public const DOCUMENT_PROVIDER = 'provider';

    public const SOURCE_FIXED = 'fixed';
    public const SOURCE_OPTION_PRICES = 'option_prices';
    public const SOURCE_COMPUTED = 'computed';

    protected $table = 'form_payments';

    protected $fillable = [
        'workspace_id',
        'form_id',
        'form_submission_id',
        'payment_connection_id',
        'provider',
        'payer_role',
        'status',
        'review_reason',
        'amount_minor',
        'currency',
        'max_installments',
        'product_name',
        'document_mode',
        'amount_source',
        'amount_inputs',
        'resume_token_hash',
        'resume_token',
        'resume_expires_at',
        'paid_at',
        'paid_attempt_id',
        'completion_dispatched_at',
        'cancelled_at',
        'cancelled_by',
        'expired_at',
        'test_mode',
    ];

    protected $hidden = [
        'resume_token',
        'resume_token_hash',
    ];

    protected $attributes = [
        'payer_role' => self::PAYER_RESPONDENT,
        'status' => self::STATUS_AWAITING,
        'currency' => 'ILS',
        'max_installments' => 1,
        'document_mode' => self::DOCUMENT_NONE,
        'test_mode' => false,
    ];

    protected function casts(): array
    {
        return [
            'amount_minor' => 'integer',
            'max_installments' => 'integer',
            'amount_inputs' => 'array',
            'resume_token' => 'encrypted',
            'resume_expires_at' => 'datetime',
            'paid_at' => 'datetime',
            'completion_dispatched_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'expired_at' => 'datetime',
            'test_mode' => 'boolean',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $payment) {
            $payment->public_id ??= (string) Str::uuid();
        });
    }

    public static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }

    public static function findByResumeToken(string $token): ?self
    {
        if ($token === '' || strlen($token) > 128) {
            return null;
        }

        return self::query()->where('resume_token_hash', self::hashToken($token))->first();
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'form_submission_id');
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(PaymentConnection::class, 'payment_connection_id')->withTrashed();
    }

    public function attempts(): HasMany
    {
        return $this->hasMany(PaymentAttempt::class);
    }

    /**
     * Charges a person has to look at in the provider's own dashboard: a
     * second charge for a response already paid, or one that does not match.
     */
    public function issueAttempts(): HasMany
    {
        return $this->attempts()
            ->whereIn('status', PaymentAttempt::ISSUE_STATUSES)
            ->orderBy('id');
    }

    public function paidAttempt(): BelongsTo
    {
        return $this->belongsTo(PaymentAttempt::class, 'paid_attempt_id');
    }

    public function canceller(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cancelled_by');
    }

    public function isPaid(): bool
    {
        return $this->status === self::STATUS_PAID;
    }

    public function isAwaiting(): bool
    {
        return $this->status === self::STATUS_AWAITING;
    }

    /** Can the payer still open a payment page for this response? */
    public function isPayable(): bool
    {
        return $this->isAwaiting()
            && $this->resume_expires_at !== null
            && $this->resume_expires_at->isFuture();
    }
}
