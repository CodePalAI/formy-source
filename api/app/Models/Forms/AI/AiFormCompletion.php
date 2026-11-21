<?php

namespace App\Models\Forms\AI;

use App\Jobs\Form\GenerateAiForm;
use App\Jobs\Form\GenerateAiFormChat;
use App\Jobs\Form\GenerateAiFormFields;
use App\Jobs\Form\GenerateAiFormula;
use App\Jobs\Form\GenerateGuestAiForm;
use App\Jobs\Form\ReadAiFormDocument;
use App\Models\Forms\Form;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class AiFormCompletion extends Model
{
    use HasFactory;

    public const STATUS_PENDING = 'pending';
    public const STATUS_PROCESSING = 'processing';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_FAILED = 'failed';

    /** The generation failed on our side, so the charge was given back. */
    public const REFUND_REASON_FAILURE = 'failure';
    /** The turn answered in words and left the form exactly as it was. */
    public const REFUND_REASON_NO_CHANGE = 'no_change';

    public const TYPE_FORM = 'form';
    public const TYPE_FIELDS = 'fields';
    public const TYPE_FORMULA = 'formula';
    /** One turn of the editor's "chat with your form" conversation. */
    public const TYPE_FORM_CHAT = 'form_chat';
    /** A vision pass that reads an uploaded paper form into a field list. */
    public const TYPE_FORM_DOCUMENT = 'form_document';

    /**
     * Every type the `type` column will accept.
     *
     * `type` is an enum, which Postgres backs with a CHECK constraint that is
     * widened by hand in a migration each time a type is added. That list and
     * the constants above are two copies of the same fact, and when they drifted
     * production answered with a 500:
     *
     *   SQLSTATE[23514]: Check violation: new row for relation
     *   "ai_form_completions" violates check constraint
     *   "ai_form_completions_type_check"
     *
     * — because the code was already writing `form_document` while the database
     * still only permitted four types. The failure surfaces at insert time, on a
     * user's request, rather than at deploy time.
     *
     * This is the canonical list. `AiFormCompletionTypeTest` asserts the database
     * constraint matches it exactly, so adding a constant without the matching
     * migration fails CI instead of production.
     *
     * @return list<string>
     */
    public static function types(): array
    {
        return [
            self::TYPE_FORM,
            self::TYPE_FIELDS,
            self::TYPE_FORMULA,
            self::TYPE_FORM_CHAT,
            self::TYPE_FORM_DOCUMENT,
        ];
    }

    protected $table = 'ai_form_completions';

    protected $fillable = [
        'form_prompt',
        'status',
        'result',
        'ip',
        'error',
        'error_code',
        'type',
        'context',
        'generation_params',
        'user_id',
        'form_id',
        'source_completion_id',
        'refunded_at',
        'refund_reason',
        'attachments_expire_at',
        'guest',
    ];

    protected $attributes = [
        'status' => self::STATUS_PENDING,
        'type' => self::TYPE_FORM,
    ];

    protected function casts()
    {
        return [
            'context' => 'array',
            'generation_params' => 'array',
            'refunded_at' => 'datetime',
            'attachments_expire_at' => 'datetime',
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
            'guest' => 'boolean',
        ];
    }

    /**
     * Stamp when the work started and when it ended, on the status change
     * itself, so every path that moves a completion along records it - the
     * jobs, their failure handlers and the acceptance service's compensation.
     * The first stamp stands: a status written twice does not move it.
     */
    protected static function booted(): void
    {
        static::saving(function (self $completion): void {
            if (! $completion->isDirty('status')) {
                return;
            }

            if ($completion->status === self::STATUS_PROCESSING && $completion->started_at === null) {
                $completion->started_at = now();
            }

            if (in_array($completion->status, [self::STATUS_COMPLETED, self::STATUS_FAILED], true)
                && $completion->finished_at === null) {
                $completion->finished_at = now();
            }
        });
    }

    /**
     * Build the queue job for this completion.
     *
     * Dispatch is deliberately explicit rather than a `created` model event.
     * The acceptance service must commit the quota charge and completion row
     * together, then compensate both if queue dispatch fails.
     */
    public function generationJob(): object
    {
        // A guest conversion queues behind every author's work and keeps
        // nothing past the read; see GenerateGuestAiForm.
        if ($this->guest) {
            if ($this->type !== self::TYPE_FORM) {
                throw new \LogicException('A guest may only convert a document into a form.');
            }

            return (new GenerateGuestAiForm($this))->onQueue((string) config('formy.guest_ai.queue', 'ai-guest'));
        }

        return match ($this->type) {
            self::TYPE_FORM => new GenerateAiForm($this),
            self::TYPE_FIELDS => new GenerateAiFormFields($this),
            self::TYPE_FORMULA => new GenerateAiFormula($this),
            self::TYPE_FORM_CHAT => new GenerateAiFormChat($this),
            self::TYPE_FORM_DOCUMENT => new ReadAiFormDocument($this),
            default => throw new \LogicException('Unsupported AI completion type.'),
        };
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(\App\Models\User::class);
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    /**
     * The capability a guest conversion is read and claimed with, until its
     * claim window closes.
     */
    public function guestSession(): HasOne
    {
        return $this->hasOne(AiGuestSession::class, 'ai_form_completion_id');
    }

    /**
     * The document read this generation was built from, when it was built from
     * one.
     */
    public function sourceCompletion(): BelongsTo
    {
        return $this->belongsTo(self::class, 'source_completion_id');
    }

    /**
     * Whether this completion cost the author a generation.
     *
     * A generation built from a document read rides on the charge that read
     * already took, so there is nothing behind it to give back. A guest
     * conversion is paid from the guest budget, not from anyone's plan.
     * Everything else was charged when it was accepted.
     */
    public function wasCharged(): bool
    {
        return ! $this->guest && $this->source_completion_id === null;
    }

    /**
     * Whether this generation was already given back.
     *
     * Read before every refund. A job that is retried is a new object, so an
     * in-memory flag cannot carry this across attempts — only the row can.
     */
    public function wasRefunded(): bool
    {
        return $this->refunded_at !== null;
    }

    /**
     * Whether this account may read the completion through the authoring
     * routes.
     *
     * Identity only. Matching the IP a request came from - the rule for the
     * anonymous generator OpnForm used to ship - let anyone behind the same
     * carrier NAT or office router read a completion with no owner: the rows
     * written before completions were attributed, and every row whose owner
     * has since been deleted. Every completion Formy writes for an account
     * carries its id (AiCompletionAcceptance takes a User; in local actor mode
     * ResolveActor supplies one or refuses the request), and a guest's is read
     * only with its capability, through GuestAiFormController.
     */
    public function isReadableBy(?\App\Models\User $user): bool
    {
        return $this->user_id !== null && $user !== null && $user->id === $this->user_id;
    }
}
