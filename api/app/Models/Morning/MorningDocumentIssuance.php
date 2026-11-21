<?php

namespace App\Models\Morning;

use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * One attempt to put a submission on a Morning document.
 *
 * The state machine is intentionally asymmetric. Moving *forward* is easy;
 * moving back into a state that would re-issue is impossible by construction,
 * because `claim()` only transitions out of `pending`, and nothing transitions
 * anything back into `pending` except an explicit, human-initiated retry from
 * `failed_safe` — the one state where Formy knows for certain that no document
 * was created.
 */
class MorningDocumentIssuance extends Model
{
    use HasFactory;

    /** Row exists, nothing has been sent. */
    public const STATE_PENDING = 'pending';

    /** A worker holds the claim and may call the provider. */
    public const STATE_PROCESSING = 'processing';

    /** A document exists and is recorded. Terminal. */
    public const STATE_SUCCEEDED = 'succeeded';

    /** The provider definitively refused before creating anything. Retryable. */
    public const STATE_FAILED_SAFE = 'failed_safe';

    /**
     * The outcome is unknown: a document may exist. Never retried
     * automatically, and never offered a plain "retry" action.
     */
    public const STATE_UNCERTAIN = 'uncertain';

    /** A human must decide (ambiguous client, unresolvable reconciliation). */
    public const STATE_REVIEW_REQUIRED = 'review_required';

    /** The integration's logic said no. Recorded for traceability only. */
    public const STATE_SKIPPED_LOGIC = 'skipped_logic';

    /** The workspace lost the entitlement. Kept so it can be reprocessed. */
    public const STATE_SKIPPED_PLAN = 'skipped_plan';

    protected $table = 'morning_document_issuances';

    protected $fillable = [
        'form_integration_id',
        'form_submission_id',
        'workspace_id',
        'morning_connection_id',
        'state',
        'attempts',
        'claimed_at',
        'claim_token',
        'credential_version',
        'environment',
        'reference',
        'request_hash',
        'config_snapshot',
        'client_match',
        'morning_client_id',
        'document_id',
        'document_number',
        'document_type',
        'document_url',
        'tax_authority_initiated',
        'tax_authority_last_error',
        'allocation_number',
        'error_code',
        'error_message',
        'review_reason',
        'reviewed_at',
        'reviewed_by',
        'issued_at',
    ];

    protected $attributes = [
        'state' => self::STATE_PENDING,
        'attempts' => 0,
    ];

    protected function casts(): array
    {
        return [
            'config_snapshot' => 'array',
            'claimed_at' => 'datetime',
            'reviewed_at' => 'datetime',
            'issued_at' => 'datetime',
            'tax_authority_initiated' => 'boolean',
            'tax_authority_last_error' => 'integer',
        ];
    }

    public function formIntegration(): BelongsTo
    {
        return $this->belongsTo(FormIntegration::class)->withTrashed();
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'form_submission_id');
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(MorningConnection::class, 'morning_connection_id')->withTrashed();
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }

    /**
     * Take exclusive ownership of this row.
     *
     * A conditional UPDATE, not a read-then-write: two workers delivering the
     * same event concurrently must not both believe they may issue. Only the
     * update that actually changed a row wins, and it carries a token so a
     * worker that lost its claim (timeout, redelivery) cannot later write
     * results over the winner's.
     */
    public function claim(): ?string
    {
        $token = (string) Str::uuid();

        $claimed = static::query()
            ->whereKey($this->getKey())
            ->where('state', self::STATE_PENDING)
            ->update([
                'state' => self::STATE_PROCESSING,
                'claim_token' => $token,
                'claimed_at' => now(),
                'attempts' => $this->attempts + 1,
                'updated_at' => now(),
            ]);

        if ($claimed !== 1) {
            return null;
        }

        $this->refresh();

        return $token;
    }

    /**
     * Write a terminal result, but only if this worker still holds the claim.
     *
     * @param array<string, mixed> $attributes
     */
    public function finish(string $token, string $state, array $attributes = []): bool
    {
        $updated = static::query()
            ->whereKey($this->getKey())
            ->where('claim_token', $token)
            ->where('state', self::STATE_PROCESSING)
            ->update(array_merge($attributes, [
                'state' => $state,
                'claim_token' => null,
                'updated_at' => now(),
            ]));

        if ($updated === 1) {
            $this->refresh();
        }

        return $updated === 1;
    }

    /**
     * Whether a human may ask for another attempt.
     *
     * Only `failed_safe` qualifies. `uncertain` deliberately does not: a
     * document may already exist, and offering a retry there is exactly how a
     * customer ends up with two tax invoices for one sale.
     */
    public function isRetryable(): bool
    {
        return $this->state === self::STATE_FAILED_SAFE;
    }

    public function isTerminal(): bool
    {
        return in_array($this->state, [
            self::STATE_SUCCEEDED,
            self::STATE_SKIPPED_LOGIC,
        ], true);
    }

    public function needsReview(): bool
    {
        return in_array($this->state, [self::STATE_UNCERTAIN, self::STATE_REVIEW_REQUIRED], true);
    }

    /**
     * Put a retryable row back in line. Refuses anything else.
     */
    public function requeue(): bool
    {
        return static::query()
            ->whereKey($this->getKey())
            ->whereIn('state', [self::STATE_FAILED_SAFE, self::STATE_SKIPPED_PLAN])
            ->update([
                'state' => self::STATE_PENDING,
                'claim_token' => null,
                'claimed_at' => null,
                'error_code' => null,
                'error_message' => null,
                'updated_at' => now(),
            ]) === 1;
    }
}
