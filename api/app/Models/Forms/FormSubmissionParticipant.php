<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One person's turn in one pass of one submission's signing flow.
 *
 * Instance-level counterpart to {@see FormSigningStep}. Rows are immutable
 * history once terminal: a changes-requested cycle supersedes the current set
 * and inserts a fresh one at the next revision rather than resetting these in
 * place, so the record of what each signer approved survives the next pass.
 */
class FormSubmissionParticipant extends Model
{
    use HasFactory;

    /** Created, not yet emailed. */
    public const STATUS_PENDING = 'pending';

    /** Invitation sent, not yet opened. */
    public const STATUS_NOTIFIED = 'notified';

    /** Opened the signing page, has not decided. */
    public const STATUS_VIEWED = 'viewed';

    /** Signed, approved or acknowledged. Advances the chain. */
    public const STATUS_COMPLETED = 'completed';

    /** Refused. Terminates the whole flow. */
    public const STATUS_DECLINED = 'declined';

    /** Ran out of time. Terminates the whole flow. */
    public const STATUS_EXPIRED = 'expired';

    /**
     * The invitation hard-bounced. A first-class state rather than a log line:
     * a chain stalled on an unreachable address looks identical to one merely
     * waiting, and that ambiguity is this feature's worst failure mode.
     */
    public const STATUS_BOUNCED = 'bounced';

    /** Replaced by a newer revision after changes were requested. */
    public const STATUS_SUPERSEDED = 'superseded';

    /**
     * Sent the document back for correction and is waiting for it to return.
     *
     * Distinct from `completed` on purpose. Someone who sends a document back
     * has not approved anything, and treating that as a completed step would
     * push the document *forward* to the next signer — the exact opposite of
     * what they asked for, with their name recorded as having agreed.
     */
    public const STATUS_CHANGES_REQUESTED = 'changes_requested';

    public const DECISION_APPROVED = 'approved';
    public const DECISION_CHANGES_REQUESTED = 'changes_requested';
    public const DECISION_DECLINED = 'declined';

    /**
     * The respondent — the person who filled the form — is modelled as a
     * participant at order 0 so the timeline reads as one chain rather than a
     * submission plus a list of other people.
     */
    public const RESPONDENT_ROUTING_ORDER = 0;

    protected $fillable = [
        'form_submission_id',
        'form_signing_step_id',
        'revision',
        'routing_order',
        'action',
        'status',
        'email',
        'name',
        'label',
        'locale',
        'delivery_channel',
        'phone',
        'access_token_hash',
        'token_expires_at',
        'invited_at',
        'first_viewed_at',
        'completed_at',
        'last_reminded_at',
        'reminder_count',
        'decision',
        'decision_comment',
        'signature',
        'signature_kind',
        'content_hash',
        'evidence_chain_tip',
        'evidence_seq',
        'snapshot',
        'meta',
    ];

    /**
     * Mirror the column defaults in memory — see the same note on
     * {@see FormSubmission::$attributes}. `status` matters most: a participant
     * created without one would fail every `isActionable()` check until the
     * row was reloaded.
     */
    protected $attributes = [
        'revision' => 0,
        'status' => self::STATUS_PENDING,
        'reminder_count' => 0,
        // Matches the column default. Declared here too so a freshly built
        // model reads the same as a reloaded one — code that branches on the
        // channel should not depend on whether the row has been refreshed.
        // Borrows the step's vocabulary rather than restating it: two lists of
        // channel names would eventually disagree.
        'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
    ];

    protected function casts(): array
    {
        return [
            'revision' => 'integer',
            'routing_order' => 'integer',
            'reminder_count' => 'integer',
            'token_expires_at' => 'datetime',
            'invited_at' => 'datetime',
            'first_viewed_at' => 'datetime',
            'completed_at' => 'datetime',
            'last_reminded_at' => 'datetime',
            'snapshot' => 'array',
            'meta' => 'array',
        ];
    }

    /**
     * The raw access token is never persisted, so it must never be readable
     * from a serialized model either.
     */
    protected $hidden = [
        'access_token_hash',
    ];

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'form_submission_id');
    }

    public function step(): BelongsTo
    {
        return $this->belongsTo(FormSigningStep::class, 'form_signing_step_id');
    }

    /**
     * Has this participant finished in a way that lets the chain move on?
     *
     * Deliberately narrower than "is terminal": declined, expired, bounced and
     * superseded are all terminal, but none of them advance anything. Only a
     * positive completion does.
     */
    public function isTerminalPositive(): bool
    {
        return $this->status === self::STATUS_COMPLETED;
    }

    /**
     * Is this participant finished, for any reason?
     */
    public function isTerminal(): bool
    {
        return in_array($this->status, [
            self::STATUS_COMPLETED,
            self::STATUS_DECLINED,
            self::STATUS_EXPIRED,
            self::STATUS_BOUNCED,
            self::STATUS_SUPERSEDED,
        ], true);
    }

    /**
     * Statuses that hand a reserved signature back to the workspace's quota.
     *
     * Everything else — including still-pending and bounced participants —
     * keeps holding its reservation. A signature that has been promised to
     * someone is spent from the owner's point of view until the chain either
     * collects it or gives up on it; releasing it earlier would let a second
     * chain be admitted against credits the first one is still relying on.
     */
    public const QUOTA_RELEASING_STATUSES = [
        self::STATUS_DECLINED,
        self::STATUS_EXPIRED,
        self::STATUS_SUPERSEDED,
    ];

    /**
     * Participants that currently consume signed-submission quota: real
     * signatures which have not been released. Approvals, acknowledgements
     * and cc copies are free, which is what makes a three-manager approval
     * chain affordable on a mid tier while a three-signature chain is not.
     */
    public function scopeConsumingQuota(Builder $query): Builder
    {
        return $query
            ->where('action', FormSigningStep::ACTION_SIGN)
            ->whereNotIn('status', self::QUOTA_RELEASING_STATUSES);
    }

    /**
     * Must the chain wait for this participant before moving on?
     *
     * `cc` recipients are informational — they are emailed a copy and are
     * never asked for anything. Treating them as ordinary participants would
     * park the flow on someone who has nothing to do and no button to press,
     * which reads to the owner as an unexplained stall.
     */
    public function blocksAdvancement(): bool
    {
        if ($this->action === FormSigningStep::ACTION_CC) {
            return false;
        }

        return ! $this->isTerminalPositive();
    }

    /**
     * Stash the raw signing link for the current request only.
     *
     * The token exists exactly once, on its way into an email. It is never
     * persisted and never serialized — only its SHA-256 reaches the database —
     * so this is the sole window in which the invitation mail can read it.
     */
    public function setRawSigningToken(string $token): void
    {
        $this->rawSigningToken = $token;
    }

    /**
     * Discard any link held for this request.
     *
     * Used when an owner reassigns or reminds: the stored hash is cleared so a
     * fresh link is minted, and the in-memory copy has to go with it or the
     * new invitation would carry the *old* recipient's token.
     */
    public function forgetRawSigningToken(): void
    {
        $this->rawSigningToken = null;
    }

    public function rawSigningToken(): ?string
    {
        return $this->rawSigningToken;
    }

    private ?string $rawSigningToken = null;

    /**
     * Is this participant still able to act — not finished, not timed out?
     */
    public function isActionable(): bool
    {
        if ($this->isTerminal()) {
            return false;
        }

        return ! $this->hasExpired();
    }

    public function hasExpired(): bool
    {
        return $this->token_expires_at !== null
            && $this->token_expires_at->isPast();
    }

    public function isRespondent(): bool
    {
        return $this->routing_order === self::RESPONDENT_ROUTING_ORDER;
    }
}
