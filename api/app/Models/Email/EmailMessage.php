<?php

namespace App\Models\Email;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\Relations\MorphTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * One email Formy handed to a transport.
 *
 * @see \App\Models\Email\EmailMessageEvent for the per-message timeline.
 */
class EmailMessage extends Model
{
    use HasFactory;

    public const STATUS_QUEUED = 'queued';
    public const STATUS_SENDING = 'sending';
    public const STATUS_SENT = 'sent';
    public const STATUS_DELIVERED = 'delivered';
    public const STATUS_BOUNCED = 'bounced';
    public const STATUS_COMPLAINED = 'complained';
    public const STATUS_FAILED = 'failed';

    /** Blocked before it reached a transport — suppression list or preference. */
    public const STATUS_SUPPRESSED = 'suppressed';

    /**
     * Rendered and logged but deliberately not sent.
     *
     * Used to run a new automation alongside the system it replaces and compare
     * what each *would* send, before anything reaches a customer.
     */
    public const STATUS_SHADOW = 'shadow';

    public const STATUS_CANCELLED = 'cancelled';

    public const CATEGORY_TRANSACTIONAL = 'transactional';
    public const CATEGORY_LIFECYCLE = 'lifecycle';
    public const CATEGORY_MARKETING = 'marketing';

    /** Operator mail — abuse reports, integrity alerts. Never sent to customers. */
    public const CATEGORY_OPERATIONAL = 'operational';

    public const CATEGORIES = [
        self::CATEGORY_TRANSACTIONAL,
        self::CATEGORY_LIFECYCLE,
        self::CATEGORY_MARKETING,
        self::CATEGORY_OPERATIONAL,
    ];

    /**
     * The only categories that can be a דבר פרסומת and so may carry the
     * "פרסומת" subject label. Transactional, lifecycle (account and onboarding
     * mail) and operational messages are never labelled, whatever the config
     * says: the label belongs to marketing campaigns, newsletters and promos.
     */
    public const ADVERTISING_CATEGORIES = [
        self::CATEGORY_MARKETING,
    ];

    /*
    |--------------------------------------------------------------------------
    | Initiation
    |--------------------------------------------------------------------------
    |
    | Who decided this email should exist. A separate axis from `category`,
    | which answers a different question — whether an unsubscribe stops it.
    |
    | The two were conflated for a long time and mostly agreed, which is why it
    | took a specific case to show they are not the same axis. A verification
    | *reminder* has to reach somebody who opted out of marketing, so it is
    | transactional; and it is still us deciding to interrupt them, so it must
    | spend budget and wait out Shabbat. One column cannot say both.
    |
    | Every send states its initiation. Budget and quiet hours read this column;
    | consent, tracking and unsubscribe headers read `category`.
    |
    */

    /** They asked for it seconds ago — a reset link, a verification code. */
    public const INITIATION_REQUESTED = 'requested';

    /**
     * An answer to something they just did.
     *
     * A welcome, "your form is live", "you got your first response". Not held
     * and not counted: holding one back to protect a volume budget makes the
     * product look broken at the exact moment somebody is paying attention to
     * it, and counting it would let a person whose form is going well spend
     * their whole budget on congratulations.
     */
    public const INITIATION_REACTIVE = 'reactive';

    /** We decided to interrupt them. Spends budget, respects quiet hours. */
    public const INITIATION_PROACTIVE = 'proactive';

    public const INITIATIONS = [
        self::INITIATION_REQUESTED,
        self::INITIATION_REACTIVE,
        self::INITIATION_PROACTIVE,
    ];

    /**
     * Every status a row can hold, in lifecycle order.
     *
     * Ordered rather than alphabetical because it drives the console's filter
     * options and its per-status counters, and both read as a funnel.
     */
    public const STATUSES = [
        self::STATUS_QUEUED,
        self::STATUS_SENDING,
        self::STATUS_SENT,
        self::STATUS_DELIVERED,
        self::STATUS_BOUNCED,
        self::STATUS_COMPLAINED,
        self::STATUS_FAILED,
        self::STATUS_SUPPRESSED,
        self::STATUS_SHADOW,
        self::STATUS_CANCELLED,
    ];

    /**
     * How far through its life a status is.
     *
     * Provider events are at-least-once *and* unordered: a `delivered` webhook
     * can land after the `bounced` one for the same message, and SES will
     * happily redeliver either. Ranking the statuses means a late event records
     * its row in the timeline without dragging the message's summary status
     * backwards.
     *
     * `complained` outranks `delivered` because a spam complaint necessarily
     * happens *after* delivery, and it is the more consequential fact — it is
     * what costs us the sending domain.
     */
    private const STATUS_RANK = [
        self::STATUS_QUEUED => 10,
        self::STATUS_SHADOW => 10,
        self::STATUS_CANCELLED => 15,
        self::STATUS_SUPPRESSED => 15,
        self::STATUS_SENDING => 20,
        self::STATUS_SENT => 30,
        self::STATUS_DELIVERED => 40,
        self::STATUS_FAILED => 50,
        self::STATUS_BOUNCED => 50,
        self::STATUS_COMPLAINED => 60,
    ];

    protected $fillable = [
        'uuid',
        'dedupe_key',
        'template_key',
        'mailable_class',
        'source_type',
        'source_id',
        // Both writers — the MessageSending listener and the shadow recorder —
        // mass-assign this. Leaving it out of the fillable list did not fail;
        // it silently dropped the link, so every automation email landed in the
        // ledger unattached to its run and every funnel reported zero sends.
        'email_automation_run_id',
        'user_id',
        'to_email',
        'to_name',
        'subject',
        'category',
        'initiation',
        'status',
        'provider',
        'provider_message_id',
        'mailer',
        'locale',
        'queued_at',
        'sent_at',
        'delivered_at',
        'first_opened_at',
        'first_clicked_at',
        'converted_at',
        'bounced_at',
        'complained_at',
        'failed_at',
        'suppressed_at',
        'open_count',
        'click_count',
        'error',
        'suppression_reason',
        'metadata',
    ];

    protected function casts(): array
    {
        return [
            'metadata' => 'array',
            'queued_at' => 'datetime',
            'sent_at' => 'datetime',
            'delivered_at' => 'datetime',
            'first_opened_at' => 'datetime',
            'first_clicked_at' => 'datetime',
        'converted_at' => 'datetime',
            'bounced_at' => 'datetime',
            'complained_at' => 'datetime',
            'failed_at' => 'datetime',
            'suppressed_at' => 'datetime',
            'open_count' => 'integer',
            'click_count' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $message) {
            $message->uuid ??= (string) Str::uuid();
            $message->queued_at ??= Carbon::now();
        });
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function source(): MorphTo
    {
        return $this->morphTo();
    }

    public function events(): HasMany
    {
        return $this->hasMany(EmailMessageEvent::class);
    }

    /**
     * What the message said, when the ledger was configured to keep it.
     *
     * A separate row rather than columns here, and never eager-loaded by the
     * list: the log renders a hundred of these at a time and wants none of it.
     */
    public function body(): HasOne
    {
        return $this->hasOne(EmailMessageBody::class);
    }

    /**
     * Addresses are matched case-insensitively everywhere else in this system —
     * suppression above all — so they are stored in one canonical form rather
     * than lowercased at each of the call sites that compare them.
     */
    public function setToEmailAttribute(?string $value): void
    {
        $this->attributes['to_email'] = $value === null ? null : Str::lower(trim($value));
    }

    public function scopeForRecipient(Builder $query, string $email): Builder
    {
        return $query->where('to_email', Str::lower(trim($email)));
    }

    /**
     * Reached a transport, whatever happened afterwards.
     *
     * The denominator for every delivery-rate figure: a message blocked by the
     * consent gate was never a delivery opportunity, and counting it as a
     * failure would make a correctly working suppression list look like an
     * outage.
     */
    public function scopeAttempted(Builder $query): Builder
    {
        return $query->whereNotIn('status', [
            self::STATUS_SUPPRESSED,
            self::STATUS_SHADOW,
            self::STATUS_CANCELLED,
        ]);
    }

    /**
     * Mail we chose to send, as opposed to mail they asked for or earned.
     *
     * The budget's whole population. A row predating the initiation column has
     * been backfilled, so a null here means a writer that did not state its
     * initiation — treated as outside the budget rather than inside it, on the
     * same reasoning as `default_category`: over-counting silences somebody.
     */
    public function scopeProactive(Builder $query): Builder
    {
        return $query->where('initiation', self::INITIATION_PROACTIVE);
    }

    public function isTerminal(): bool
    {
        return in_array($this->status, [
            self::STATUS_DELIVERED,
            self::STATUS_BOUNCED,
            self::STATUS_COMPLAINED,
            self::STATUS_FAILED,
            self::STATUS_SUPPRESSED,
            self::STATUS_CANCELLED,
        ], true);
    }

    /**
     * Move the summary status forward, never backwards.
     *
     * Returns whether the status actually changed, so callers can avoid a write
     * when a redelivered provider event tells us nothing new.
     */
    public function advanceStatus(string $status): bool
    {
        $incoming = self::STATUS_RANK[$status] ?? 0;
        $current = self::STATUS_RANK[$this->status] ?? 0;

        if ($incoming <= $current) {
            return false;
        }

        $this->status = $status;

        return true;
    }
}
