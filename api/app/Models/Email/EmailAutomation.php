<?php

namespace App\Models\Email;

use App\Models\User;
use App\Service\Email\Recovery\RecoveryPurpose;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * A journey: what to send, to whom, in what order, and when to stop.
 */
class EmailAutomation extends Model
{
    use HasFactory;
    use SoftDeletes;

    public const STATUS_DRAFT = 'draft';

    /**
     * Enrols, evaluates and records — but hands nothing to the mailer.
     *
     * The state that makes replacing an external system survivable. An
     * automation in shadow produces a list of who *would* have been emailed,
     * which can be diffed against what the old system actually sent. Without
     * it, the cutover's first real test is a customer's inbox.
     */
    public const STATUS_SHADOW = 'shadow';

    public const STATUS_ACTIVE = 'active';
    public const STATUS_PAUSED = 'paused';

    public const STATUSES = [
        self::STATUS_DRAFT,
        self::STATUS_SHADOW,
        self::STATUS_ACTIVE,
        self::STATUS_PAUSED,
    ];

    /** One run per subject, ever. */
    public const REENTRY_ONCE = 'once';

    /** A new run may open once the previous one has finished. */
    public const REENTRY_AFTER_COMPLETION = 'after_completion';

    /** Always a new run. For triggers that describe an occurrence, not a state. */
    public const REENTRY_ALWAYS = 'always';

    public const REENTRY_POLICIES = [
        self::REENTRY_ONCE,
        self::REENTRY_AFTER_COMPLETION,
        self::REENTRY_ALWAYS,
    ];

    protected $fillable = [
        'key',
        'name',
        'description',
        'trigger_event',
        'trigger_filters',
        'recovery_purpose',
        'exit_events',
        'goal_event',
        'goal_window_hours',
        'reentry_policy',
        'quiet_hours',
        'status',
        'is_system',
        'created_by',
        'customized_at',
        'customized_by',
    ];

    protected $casts = [
        'trigger_filters' => 'array',
        'exit_events' => 'array',
        'goal_window_hours' => 'integer',
        'quiet_hours' => 'array',
        'is_system' => 'boolean',
        'customized_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $automation) {
            $automation->uuid ??= (string) Str::uuid();
        });
    }

    public function steps(): HasMany
    {
        return $this->hasMany(EmailAutomationStep::class)->orderBy('position');
    }

    public function runs(): HasMany
    {
        return $this->hasMany(EmailAutomationRun::class);
    }

    /**
     * Which stuck-user slot this journey fills, or null for every journey that
     * predates recovery.
     *
     * Null is not "unknown" — it is a positive statement that the recovery
     * rules do not apply. Slot accounting, contact ceilings and the
     * manual-send handshake all key off this, so a journey without one behaves
     * exactly as it did before recovery existed.
     */
    public function recoveryPurpose(): ?RecoveryPurpose
    {
        return RecoveryPurpose::tryFromValue($this->recovery_purpose);
    }

    public function isRecovery(): bool
    {
        return $this->recoveryPurpose() !== null;
    }

    public function scopeRecovery(Builder $query): Builder
    {
        return $query->whereNotNull('recovery_purpose');
    }

    /**
     * Positional cursors must keep the definition they started with. A no-op
     * save preserves step IDs; failed runs are protected because they can retry.
     */
    public function replaceSteps(array $steps, bool $dryRun = false): void
    {
        DB::transaction(function () use ($steps, $dryRun) {
            self::withTrashed()->whereKey($this->id)->lockForUpdate()->firstOrFail();

            $normalise = static fn (array $step) => [
                'position' => (int) $step['position'],
                'type' => $step['type'],
                'template_key' => $step['template_key'] ?? null,
                'wait_minutes' => isset($step['wait_minutes']) ? (int) $step['wait_minutes'] : null,
                'conditions' => $step['conditions'] ?? [],
            ];
            $definitions = collect($steps)->map($normalise)->sortBy('position')->values();
            $existing = $this->steps()->get()
                ->map(fn (EmailAutomationStep $step) => $normalise($step->toArray()));

            if ($definitions->all() === $existing->all()) {
                return;
            }

            if ($this->runs()->whereIn('status', [
                EmailAutomationRun::STATUS_ACTIVE,
                EmailAutomationRun::STATUS_FAILED,
            ])->exists()) {
                throw ValidationException::withMessages([
                    'steps' => __('Steps cannot be changed while active or failed runs exist. Pausing does not end runs. Let active runs finish and retry failed runs, or create a new automation.'),
                ]);
            }

            if (! $dryRun) {
                $this->steps()->delete();
                $this->steps()->createMany($definitions->all());
                $this->unsetRelation('steps');
            }
        });
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function customizer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'customized_by');
    }

    /**
     * Has an admin edited this away from its shipped definition?
     *
     * Only meaningful for `is_system` journeys — the importer never touches
     * anything else, so nothing else needs protecting from it.
     */
    public function isCustomized(): bool
    {
        return $this->is_system && $this->customized_at !== null;
    }

    /**
     * Automations a trigger should consider.
     *
     * Shadow is included alongside active on purpose: a shadow automation that
     * did not enrol would produce an empty comparison and look like agreement.
     */
    public function scopeEnrolling(Builder $query): Builder
    {
        return $query->whereIn('status', [self::STATUS_ACTIVE, self::STATUS_SHADOW]);
    }

    public function sends(): bool
    {
        return $this->status === self::STATUS_ACTIVE;
    }

    /**
     * Does an event's payload match this automation's filters?
     *
     * Equality only, and deliberately so. Filters exist to split one trigger
     * into the two or three emails it really is (`reason=didnt_verify` versus
     * `reason=didnt_create_form`); anything that needs more than that is a
     * condition on a step, where it gets re-evaluated at send time instead of
     * being frozen at enrolment.
     */
    public function matches(array $payload): bool
    {
        foreach ($this->trigger_filters ?? [] as $path => $expected) {
            $actual = data_get($payload, $path);

            $matched = is_array($expected)
                ? in_array($actual, $expected, false)
                : $actual == $expected;

            if (! $matched) {
                return false;
            }
        }

        return true;
    }

    public function exitsOn(string $event): bool
    {
        return in_array($event, $this->exit_events ?? [], true);
    }
}
