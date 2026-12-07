<?php

namespace App\Models;

use App\Models\Forms\Form;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * One document, many recipients.
 *
 * Each recipient gets an ordinary submission and an ordinary signing chain, so
 * a bulk recipient's evidence is indistinguishable from someone who was sent
 * the form by hand. This row tracks only what a per-recipient row cannot: the
 * quota reserved before the batch started, and how far it has got.
 */
class BulkSend extends Model
{
    use HasFactory;

    public const STATUS_DRAFT = 'draft';
    /**
     * Prepared, and waiting for a clock rather than for a person.
     *
     * Distinct from `queued`: a queued batch is one the sender has released
     * and which the system will pick up as soon as it can, whereas a scheduled
     * batch must *not* go out yet however much capacity is free. Collapsing
     * the two would make "send it on Sunday morning" indistinguishable from
     * "send it now", which is the whole feature.
     */
    public const STATUS_SCHEDULED = 'scheduled';
    public const STATUS_QUEUED = 'queued';
    public const STATUS_SENDING = 'sending';
    public const STATUS_PAUSED = 'paused';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_FAILED = 'failed';
    public const STATUS_CANCELLED = 'cancelled';

    /**
     * One prepared document, sent to many people to sign.
     *
     * The submission is created and completed here, on the sender's behalf;
     * the recipient's only act is signing it. This is the standard-agreement
     * case — one contract, one wording, a customer list.
     */
    public const MODE_SIGN = 'sign';

    /**
     * One form, sent to many people to fill in themselves.
     *
     * Nothing is submitted up front. Each recipient gets a personal link to
     * the ordinary public form and supplies their own answers, so the batch
     * collects data rather than distributing a finished document — health
     * declarations, consent slips, employee details, onboarding packs. Never
     * Form 101; BulkSendService says why.
     */
    public const MODE_FILL = 'fill';

    public const MODES = [
        self::MODE_SIGN,
        self::MODE_FILL,
    ];

    /**
     * Why a paused batch stopped, written to `failure_reason`.
     *
     * That column carries "why did this batch stop", and a pause is a stop.
     * It is never ambiguous because it is only ever read alongside `status`:
     * a failure carries an exception message, a pause carries this code.
     */
    public const PAUSE_INVITE_CAP = 'invite_cap';

    protected $fillable = [
        'workspace_id',
        'form_id',
        'form_revision',
        'created_by',
        'name',
        'mode',
        'status',
        'signature_cost',
        'total_recipients',
        'sent_count',
        'failed_count',
        'started_at',
        'finished_at',
        'scheduled_at',
        'failure_reason',
        'origin',
        'origin_context',
        'delivery_channel',
        'group_by_label',
        'grouped_form_revision',
    ];

    protected $attributes = [
        'status' => self::STATUS_DRAFT,
        'mode' => self::MODE_SIGN,
    ];

    protected function casts(): array
    {
        return [
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
            'scheduled_at' => 'datetime',
            'form_revision' => 'integer',
            'grouped_form_revision' => 'integer',
            'origin_context' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::updating(function (self $batch): void {
            if ($batch->isDirty(['workspace_id', 'form_id', 'form_revision', 'grouped_form_revision', 'created_by'])) {
                throw new \LogicException('A prepared batch cannot change its admitted form or creator.');
            }
        });
    }

    /**
     * The form revision this batch was prepared and checked against.
     *
     * A grouped batch keeps it in `grouped_form_revision`, never in
     * `form_revision`. Code from before grouping reads only `form_revision`
     * and refuses a batch without one, which stops it from sending a grouped
     * document with every signer slot addressed to the first signer. See the
     * migration that adds grouping.
     */
    public function admittedFormRevision(): ?int
    {
        return $this->form_revision ?? $this->grouped_form_revision;
    }

    /** Started by an integration (CashCow's after-purchase sends) rather than on the Bulk Send screen. */
    public const ORIGIN_CASHCOW = 'cashcow';

    public const DELIVERY_SMS = 'sms';

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    /**
     * Who pressed send. Used as the display name and Reply-To on the invite,
     * so a recipient can answer a real person rather than a no-reply address.
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function recipients(): HasMany
    {
        return $this->hasMany(BulkSendRecipient::class);
    }

    /** @param Builder<self> $query */
    public function scopeForWorkspace(Builder $query, int $workspaceId): Builder
    {
        return $query->where('workspace_id', $workspaceId);
    }

    /**
     * Batches whose moment has arrived.
     *
     * `<=` rather than `<` because the release command runs on a minute
     * boundary and a batch scheduled for exactly that minute is due, not
     * pending. Ordered oldest-first so a backlog after an outage drains in the
     * order the senders intended.
     *
     * @param Builder<self> $query
     */
    public function scopeDueForRelease(Builder $query, ?\DateTimeInterface $now = null): Builder
    {
        return $query->where('status', self::STATUS_SCHEDULED)
            ->whereNotNull('scheduled_at')
            ->where('scheduled_at', '<=', $now ?? now())
            ->orderBy('scheduled_at');
    }

    public function isScheduled(): bool
    {
        return $this->status === self::STATUS_SCHEDULED;
    }

    public function isFill(): bool
    {
        return $this->mode === self::MODE_FILL;
    }

    /**
     * How many recipients have actually come back.
     *
     * Only meaningful for a fill batch: a sign batch's progress is the signing
     * chain's, and asking this of one would report zero for a document
     * everybody had already signed.
     */
    public function completedCount(): int
    {
        return $this->recipients()
            ->where('status', BulkSendRecipient::STATUS_COMPLETED)
            ->count();
    }

    /**
     * Still moving, so the UI should keep polling and the owner should not be
     * offered a second send of the same batch.
     *
     * Time-bounded on purpose. A process killed outright — OOM, a deploy
     * mid-send, the container going away — leaves the row reading "sending"
     * with no PHP left running to correct it. Treating that as in-flight
     * forever would refuse every retry and brick the batch permanently, so
     * after the grace period it is considered abandoned and can be sent again.
     * Retrying is safe because only recipients still marked pending are
     * processed, so nobody is sent the document twice.
     */
    public function isInFlight(): bool
    {
        if (! in_array($this->status, [self::STATUS_QUEUED, self::STATUS_SENDING], true)) {
            return false;
        }

        $startedAt = $this->started_at;

        if ($startedAt === null) {
            return true;
        }

        return $startedAt->greaterThan(
            now()->subMinutes((int) config('bulk_send.stale_after_minutes', 30))
        );
    }
}
