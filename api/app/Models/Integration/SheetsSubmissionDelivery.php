<?php

namespace App\Models\Integration;

use App\Models\Forms\FormSubmission;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\DB;
use App\Service\Integrations\Sheets\SheetsProtocol;

/**
 * One delivery of one response to one Sheets connection that writes a row per
 * line item.
 *
 * The state machine only moves forward. Nothing returns a row to `pending`
 * except an explicit request from a state where Formy knows for certain that
 * no rows were appended, because a spreadsheet append cannot be taken back and
 * a second attempt against a landed write leaves a duplicate set of amounts in
 * someone's books.
 */
class SheetsSubmissionDelivery extends Model
{
    use HasFactory;

    /** The intent is recorded; nothing has been sent. */
    /**
     * The envelope format of `payload`.
     *
     * Bump this only when the stored shape changes in a way an older reader
     * would misread. A reader that does not recognise the version must refuse
     * the payload, not interpret it optimistically.
     */
    public const PAYLOAD_VERSION = 1;
    public const RECEIPT_PAYLOAD_VERSION = 2;
    public const ATTACHMENT_PAYLOAD_VERSION = 3;

    public const STATE_PENDING = 'pending';

    /**
     * A prerequisite needs attention — the destination is still being
     * prepared, Google access lapsed, the connection was paused. Nothing was
     * sent, and nothing will be until the cause is cleared.
     */
    public const STATE_BLOCKED = 'blocked';

    /** A worker holds the claim and may call Google. */
    public const STATE_PROCESSING = 'processing';

    /** The rows are in the sheet. Terminal. */
    public const STATE_SUCCEEDED = 'succeeded';

    /** Google refused before writing anything. Safe to try again. */
    public const STATE_FAILED_SAFE = 'failed_safe';

    /**
     * The outcome is unknown: rows may exist. Never retried, only rechecked
     * by reading the sheet.
     */
    public const STATE_UNCERTAIN = 'uncertain';

    /** The connection's conditions excluded this response. Terminal. */
    public const STATE_SKIPPED = 'skipped';

    /** The form, connection, or response went away. Terminal. */
    public const STATE_CANCELLED = 'cancelled';

    protected $table = 'sheets_submission_deliveries';

    protected $fillable = [
        'form_integration_id',
        'form_submission_id',
        'workspace_id',
        'state',
        'attempts',
        'claimed_at',
        'claim_token',
        'response_ref',
        'config_version',
        'payload',
        'payload_cleared_at',
        'expected_rows',
        'confirmed_rows',
        'request_hash',
        'error_code',
        'error_message',
        'review_reason',
        'delivered_at',
        'protocol_version',
        'layout_generation',
        'destination_spreadsheet_id',
        'destination_sheet_id',
        'receipt_id',
        'attachment_projection',
        'attachment_projection_prepared_at',
    ];

    protected $hidden = ['payload', 'attachment_projection'];

    protected $attributes = [
        'state' => self::STATE_PENDING,
        'attempts' => 0,
        'protocol_version' => 1,
        'layout_generation' => 1,
    ];

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'attachment_projection' => 'array',
            'attachment_projection_prepared_at' => 'datetime',
            'claimed_at' => 'datetime',
            'payload_cleared_at' => 'datetime',
            'delivered_at' => 'datetime',
            'protocol_version' => 'integer',
            'layout_generation' => 'integer',
            'destination_sheet_id' => 'integer',
            'receipt_id' => 'integer',
            'expected_rows' => 'integer',
            'confirmed_rows' => 'integer',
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

    /**
     * The reference written on every row of one delivery.
     *
     * Derived from the response id rather than random, so the same response
     * reaching two connections carries one identity an owner can follow across
     * sheets, exports, and the response list.
     */
    public static function referenceFor(int|string $submissionId): string
    {
        return 'R-' . $submissionId;
    }

    /**
     * Take exclusive ownership.
     *
     * A conditional UPDATE, not a read-then-write: two workers handling the
     * same response concurrently must not both believe they may append. Only
     * the update that changed a row wins, and it carries a token so a worker
     * that has since lost its claim cannot write results over the winner's.
     */
    public function claim(): ?string
    {
        return DB::transaction(function (): ?string {
            $integration = FormIntegration::query()->whereKey($this->form_integration_id)->lockForUpdate()->first();
            if ($integration && SheetsProtocol::fenced($integration)) {
                return null;
            }

            return $this->claimPending();
        });
    }

    private function claimPending(): ?string
    {
        $token = (string) Str::uuid();

        $claimed = static::query()
            ->whereKey($this->getKey())
            ->where('state', self::STATE_PENDING)
            ->update([
                'state' => self::STATE_PROCESSING,
                'claim_token' => $token,
                'claimed_at' => now(),
                'attempts' => DB::raw('attempts + 1'),
                'updated_at' => now(),
            ]);

        if ($claimed !== 1) {
            return null;
        }

        $this->refresh();

        return $token;
    }

    /**
     * Record an outcome, but only if this worker still holds the claim.
     *
     * @param array<string, mixed> $attributes
     */
    public function finish(string $token, string $state, array $attributes = []): bool
    {
        return DB::transaction(function () use ($token, $state, $attributes): bool {
            FormIntegration::query()->whereKey($this->form_integration_id)->lockForUpdate()->first();
            $current = static::query()->whereKey($this->getKey())->where('claim_token', $token)
                ->where('state', self::STATE_PROCESSING)->lockForUpdate()->first();
            if (!$current) {
                return false;
            }
            $receipt = $current->receipt_id ? SheetsMetadataReservation::find($current->receipt_id) : null;
            if (($receipt?->state === 'sending' && $state !== self::STATE_UNCERTAIN)
                || ($current->protocol_version === SheetsProtocol::VERSION && $state === self::STATE_SUCCEEDED
                    && !in_array($receipt?->state, ['committed', 'cleaned'], true))) {
                $state = self::STATE_UNCERTAIN;
                $attributes['error_code'] = 'receipt_unconfirmed';
                $attributes['review_reason'] = 'receipt_unconfirmed';
            }
            if ($receipt?->state === 'reserved' && $receipt->sent_at === null) {
                app(\App\Service\Integrations\Sheets\SheetsReceiptWriter::class)->reject($receipt);
            }
            $updated = static::query()->whereKey($this->getKey())->where('claim_token', $token)
                ->where('state', self::STATE_PROCESSING)->update(array_merge($attributes, [
                    'state' => $state, 'claim_token' => null, 'updated_at' => now(),
                ]));

            if ($updated === 1) {
                $this->refresh();
            }

            return $updated === 1;
        });
    }

    /**
     * Whether another attempt may be offered.
     *
     * Only the two states that carry evidence nothing was written. `uncertain`
     * deliberately does not qualify: rows may already be there, and offering a
     * retry is exactly how one invoice becomes six budget lines.
     */
    public function isRetryable(): bool
    {
        return in_array($this->state, [self::STATE_FAILED_SAFE, self::STATE_BLOCKED], true);
    }

    /**
     * Whether the only safe action is to read the sheet and compare.
     */
    public function needsRecheck(): bool
    {
        return $this->state === self::STATE_UNCERTAIN;
    }

    public function isTerminal(): bool
    {
        return in_array($this->state, [
            self::STATE_SUCCEEDED,
            self::STATE_SKIPPED,
            self::STATE_CANCELLED,
        ], true);
    }

    /**
     * Whether a retry would still have the original answers to send.
     *
     * Once the payload is cleared there is nothing left to deliver, so the
     * recovery UI must stop offering an action it cannot honour.
     */
    public function canStillDeliver(): bool
    {
        return $this->payload !== null && $this->payload !== [];
    }

    /**
     * The answers this delivery froze, taken back out of their envelope.
     *
     * The payload is a versioned wrapper so a retry days later can tell what
     * it is holding. Everything downstream reads answers by field id at the
     * top level and has no idea the wrapper exists, so handing the wrapper on
     * unopened is not a type error anywhere — every lookup simply misses, the
     * group comes back empty, and a three-line invoice appends one blank row
     * that is then recorded as a success. Opening the envelope is therefore
     * the caller's obligation, and it lives here so there is one answer to
     * what the format is rather than one per reader.
     *
     * An envelope this build does not recognise returns null rather than
     * guessing. During a rolling deploy an older worker can pick up a newer
     * payload, and refusing it leaves the answers intact for the worker that
     * does understand them. Writing what it could salvage would be worse than
     * writing nothing: an append cannot be taken back.
     *
     * @return array<string, mixed>|null
     */
    public function frozenAnswers(): ?array
    {
        $payload = $this->payload;

        if (!is_array($payload) || !in_array($payload['version'] ?? null, [
            self::PAYLOAD_VERSION, self::RECEIPT_PAYLOAD_VERSION, self::ATTACHMENT_PAYLOAD_VERSION,
        ], true)) {
            return null;
        }

        $answers = $payload['answers'] ?? null;

        return is_array($answers) ? $answers : null;
    }

    /**
     * Put a row that definitely wrote nothing back in line.
     *
     * Refuses every other state, and refuses a row whose frozen answers have
     * been cleared: re-sending would mean re-deriving them from a response
     * that may have changed since, which is precisely what freezing prevents.
     */
    public function requeue(): bool
    {
        if (!$this->canStillDeliver()) {
            return false;
        }

        return DB::transaction(function (): bool {
            $integration = FormIntegration::query()->whereKey($this->form_integration_id)->lockForUpdate()->first();
            if ($integration && SheetsProtocol::fenced($integration)) {
                return false;
            }
            $current = static::query()->whereKey($this->getKey())->lockForUpdate()->first();
            if (!$current || !$current->isRetryable() || !$current->canStillDeliver()) {
                return false;
            }
            $receipt = $current?->receipt_id ? SheetsMetadataReservation::find($current->receipt_id) : null;
            if ($receipt && (!in_array($receipt->state, ['reserved', 'rejected'], true)
                || ($receipt->state === 'reserved' && $receipt->sent_at !== null))) {
                return false;
            }
            if ($receipt?->state === 'reserved') {
                app(\App\Service\Integrations\Sheets\SheetsReceiptWriter::class)->reject($receipt);
            }

            return $this->requeueUnsent();
        });
    }

    private function requeueUnsent(): bool
    {
        return static::query()
            ->whereKey($this->getKey())
            ->whereIn('state', [self::STATE_FAILED_SAFE, self::STATE_BLOCKED])
            ->whereNotNull('payload')
            ->update([
                'state' => self::STATE_PENDING,
                'claim_token' => null,
                'claimed_at' => null,
                'error_code' => null,
                'error_message' => null,
                'review_reason' => null,
                'updated_at' => now(),
            ]) === 1;
    }

    /**
     * Drop the frozen answers, keeping the evidence.
     *
     * What remains — reference, counts, outcome, timings — is what an owner
     * needs to understand what happened and what deduplication needs to stay
     * effective. The answers themselves are only there to make a retry
     * faithful, so they go as soon as no retry can use them.
     */
    public function clearPayload(): void
    {
        if ($this->payload === null && $this->payload_cleared_at !== null) {
            return;
        }

        $this->forceFill([
            'payload' => null,
            'attachment_projection' => null,
            'payload_cleared_at' => now(),
        ])->save();
    }

    public function clearStalePayload(\DateTimeInterface $cutoff): bool
    {
        if (in_array($this->state, [self::STATE_PENDING, self::STATE_PROCESSING], true)
            || in_array($this->error_code, ['sheets_drive_waiting', 'sheets_drive_disabled'], true)) {
            return false;
        }
        $updated = self::query()->whereKey($this->id)->where('state', $this->state)
            ->where('updated_at', $this->getRawOriginal('updated_at'))->where('updated_at', '<', $cutoff)
            ->whereNotNull('payload')->update([
                'payload' => null, 'attachment_projection' => null, 'payload_cleared_at' => now(),
            ]);
        if ($updated === 1) {
            $this->refresh();
        }

        return $updated === 1;
    }
}
