<?php

namespace App\Models;

use App\Models\Forms\FormSubmission;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One document in a batch: one person, or, in a grouped batch, everyone who
 * signs that document in turn.
 *
 * A grouped document mirrors its first signer into `email`, `name` and `phone`
 * so everything that reads one address per row keeps working; the whole
 * signing order lives in `signers`, and `source_rows` points back at the sheet.
 *
 * Address and name are copied rather than joined to the contact. A contact
 * edited or deleted after the send must not change what this batch reports it
 * delivered — the same rule that makes a signing participant snapshot its
 * recipient instead of following a foreign key.
 */
class BulkSendRecipient extends Model
{
    use HasFactory;

    public const STATUS_PENDING = 'pending';
    public const STATUS_SENT = 'sent';
    public const STATUS_FAILED = 'failed';

    /**
     * Fill batches only: the link was opened but nothing was submitted yet.
     *
     * Worth its own state because it separates "never reached them" from
     * "reached them and they have not got round to it", which are the two
     * situations a sender chases in completely different ways.
     */
    public const STATUS_OPENED = 'opened';

    /** Fill batches only: their answers are in. */
    public const STATUS_COMPLETED = 'completed';

    /**
     * Deliberately not sent: the row check found a reason it could not be
     * (`error_code` says which, `error` says it in words). It never reached
     * anyone, so it is not charged and never retried.
     */
    public const STATUS_SKIPPED = 'skipped';

    /** States that still owe the sender something, and so may be reminded. */
    public const OUTSTANDING_STATUSES = [
        self::STATUS_SENT,
        self::STATUS_OPENED,
    ];

    protected $fillable = [
        'bulk_send_id',
        'form_submission_id',
        'invite_token_hash',
        'contact_id',
        'email',
        'name',
        'phone',
        'group_key',
        'signers',
        'source_rows',
        'dedupe_key',
        'prefill_data',
        'status',
        'error',
        'error_code',
        'sent_at',
        'opened_at',
        'completed_at',
        'last_reminded_at',
        'reminder_count',
        'phone_delivery',
    ];

    protected $attributes = [
        'status' => self::STATUS_PENDING,
    ];

    protected $hidden = [
        // The hash is a credential lookup key. It never needs to reach a
        // browser, and shipping it on the batch-detail payload would put one
        // half of the invite scheme in every admin's network log.
        'invite_token_hash',
    ];

    protected function casts(): array
    {
        return [
            'sent_at' => 'datetime',
            'opened_at' => 'datetime',
            'completed_at' => 'datetime',
            'last_reminded_at' => 'datetime',
            'prefill_data' => 'array',
            'phone_delivery' => 'array',
            'signers' => 'array',
            'source_rows' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $recipient): void {
            $recipient->dedupe_key ??= self::dedupeKeyFor($recipient->email, $recipient->group_key);
        });
    }

    /**
     * What makes a row unique within its batch: the address for a document
     * sent to one person, the group for a document several people sign.
     */
    public static function dedupeKeyFor(?string $email, ?string $groupKey = null): string
    {
        if ($groupKey !== null && trim($groupKey) !== '') {
            return 'g:'.self::normalizeGroupKey($groupKey);
        }

        return mb_strtolower(trim((string) $email));
    }

    /** Trimmed, inner whitespace collapsed, lower-cased: "Apt 4" and " apt  4" are one group. */
    public static function normalizeGroupKey(string $value): string
    {
        $value = preg_replace('/[\s\p{Z}]+/u', ' ', $value) ?? $value;

        return mb_substr(mb_strtolower(trim($value)), 0, 191);
    }

    public function bulkSend(): BelongsTo
    {
        return $this->belongsTo(BulkSend::class);
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'form_submission_id');
    }
}
