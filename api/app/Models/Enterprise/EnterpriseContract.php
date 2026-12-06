<?php

namespace App\Models\Enterprise;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * One signed term of an enterprise customer: what was sold, for how long, and
 * at what price.
 *
 * `status` is administrative (a draft, a signed contract, a cancelled one).
 * Where a signed contract stands is read from its dates, never stored, so a
 * missed scheduler run cannot leave a contract running past its end:
 *
 *   scheduled    signed, not started yet
 *   active       the term: every promise in the quote holds
 *   grace        `grace_days` after the end; everything keeps working
 *   export_only  `export_days` more; the owners' own plan applies, Studio is
 *                read-only, and the library can still be downloaded
 *   closed       over
 *
 * Usage is pooled per contract year, counted from `starts_at`. Grace belongs
 * to the last year.
 */
class EnterpriseContract extends Model
{
    public const STATUS_DRAFT = 'draft';
    public const STATUS_ACTIVE = 'active';
    public const STATUS_CANCELLED = 'cancelled';

    public const STATUSES = [self::STATUS_DRAFT, self::STATUS_ACTIVE, self::STATUS_CANCELLED];

    public const PHASE_DRAFT = 'draft';
    public const PHASE_SCHEDULED = 'scheduled';
    public const PHASE_ACTIVE = 'active';
    public const PHASE_GRACE = 'grace';
    public const PHASE_EXPORT_ONLY = 'export_only';
    public const PHASE_CLOSED = 'closed';

    public const METRIC_AI = 'ai_units';
    public const METRIC_MESSAGES = 'messages';

    public const POOLED_METRICS = [self::METRIC_AI, self::METRIC_MESSAGES];

    public const OVERAGE_PAUSE = 'pause';
    public const OVERAGE_ALLOW = 'allow';

    public const FEATURES = ['document_studio', 'sms', 'whatsapp', 'activity_log'];

    public const READINESS_VERSION = 1;

    protected $table = 'enterprise_contracts';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'starts_at' => 'immutable_datetime',
            'ends_at' => 'immutable_datetime',
            'activated_at' => 'immutable_datetime',
            'cancelled_at' => 'immutable_datetime',
            'invoiced_at' => 'immutable_datetime',
            'paid_at' => 'immutable_datetime',
            'ai_paused_at' => 'immutable_datetime',
            'auto_renew' => 'boolean',
            'auto_link_new_workspaces' => 'boolean',
            'features' => 'array',
            'quotas' => 'array',
            'ai_weights' => 'array',
            'price_agorot' => 'integer',
            'vat_bp' => 'integer',
            'ai_pack_units' => 'integer',
            'ai_pack_price_agorot' => 'integer',
            'hour_rate_agorot' => 'integer',
            'renewal_notice_days' => 'integer',
            'grace_days' => 'integer',
            'export_days' => 'integer',
            'revision' => 'integer',
            'readiness_version' => 'integer',
            'readiness' => 'array',
            'activation_readiness' => 'array',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(EnterpriseCustomer::class, 'enterprise_customer_id');
    }

    public function renewedFrom(): BelongsTo
    {
        return $this->belongsTo(self::class, 'renewed_from_id');
    }

    public function counters(): HasMany
    {
        return $this->hasMany(EnterpriseUsageCounter::class, 'enterprise_contract_id');
    }

    public function ledger(): HasMany
    {
        return $this->hasMany(EnterpriseUsageLedgerEntry::class, 'enterprise_contract_id');
    }

    public function grants(): HasMany
    {
        return $this->hasMany(EnterpriseQuotaGrant::class, 'enterprise_contract_id');
    }

    public function hoursEntries(): HasMany
    {
        return $this->hasMany(EnterpriseHoursEntry::class, 'enterprise_contract_id');
    }

    public function alerts(): HasMany
    {
        return $this->hasMany(EnterpriseAlert::class, 'enterprise_contract_id');
    }

    public function reports(): HasMany
    {
        return $this->hasMany(EnterpriseReport::class, 'enterprise_contract_id');
    }

    public function documents(): HasMany
    {
        return $this->hasMany(EnterpriseContractDocument::class, 'enterprise_contract_id');
    }

    public function phaseAt(?CarbonInterface $at = null): string
    {
        $at = CarbonImmutable::instance($at ?? now());

        if ($this->status === self::STATUS_CANCELLED) {
            return self::PHASE_CLOSED;
        }
        if ($this->status !== self::STATUS_ACTIVE || $this->starts_at === null || $this->ends_at === null) {
            return self::PHASE_DRAFT;
        }
        if ($at->lt($this->starts_at)) {
            return self::PHASE_SCHEDULED;
        }
        if ($at->lt($this->ends_at)) {
            return self::PHASE_ACTIVE;
        }
        if ($at->lt($this->graceEndsAt())) {
            return self::PHASE_GRACE;
        }
        if ($at->lt($this->exportEndsAt())) {
            return self::PHASE_EXPORT_ONLY;
        }

        return self::PHASE_CLOSED;
    }

    public function phase(): string
    {
        return $this->phaseAt(now());
    }

    /** The quote's promises hold: the tier, the features, the pooled quotas. */
    public function entitlesAt(?CarbonInterface $at = null): bool
    {
        return in_array($this->phaseAt($at), [self::PHASE_ACTIVE, self::PHASE_GRACE], true);
    }

    /** The library can still be downloaded, and Studio read. */
    public function allowsExportAt(?CarbonInterface $at = null): bool
    {
        return in_array($this->phaseAt($at), [self::PHASE_ACTIVE, self::PHASE_GRACE, self::PHASE_EXPORT_ONLY], true);
    }

    public function graceEndsAt(): ?CarbonImmutable
    {
        return $this->ends_at?->addDays(max(0, (int) $this->grace_days));
    }

    public function exportEndsAt(): ?CarbonImmutable
    {
        return $this->graceEndsAt()?->addDays(max(0, (int) $this->export_days));
    }

    /**
     * The moments the contract's phase changes, in order. A cache or a sealed
     * entitlement must not outlive the next one.
     *
     * @return list<CarbonImmutable>
     */
    public function boundaries(): array
    {
        if ($this->status !== self::STATUS_ACTIVE || $this->starts_at === null || $this->ends_at === null) {
            return [];
        }

        return [$this->starts_at, $this->ends_at, $this->graceEndsAt(), $this->exportEndsAt()];
    }

    public function nextBoundaryAfter(?CarbonInterface $at = null): ?CarbonImmutable
    {
        $at = CarbonImmutable::instance($at ?? now());

        foreach ($this->boundaries() as $boundary) {
            if ($boundary->gt($at)) {
                return $boundary;
            }
        }

        return null;
    }

    /**
     * The contract year `$at` falls in: [start, end). Before the start this is
     * the first year; from the end on (grace) it is the last.
     *
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    public function periodFor(?CarbonInterface $at = null): array
    {
        $at = CarbonImmutable::instance($at ?? now());
        $start = $this->starts_at ?? CarbonImmutable::instance(now())->startOfDay();
        $end = $this->ends_at ?? $start->addYearNoOverflow();

        $periodStart = $start;
        for ($year = 0; $year < 50; $year++) {
            $periodEnd = $start->addYearsNoOverflow($year + 1);
            if ($periodEnd->gte($end)) {
                return [$periodStart, $end];
            }
            if ($at->lt($periodEnd)) {
                return [$periodStart, $periodEnd];
            }
            $periodStart = $periodEnd;
        }

        return [$periodStart, $end];
    }

    /** @return list<array{0: CarbonImmutable, 1: CarbonImmutable}> */
    public function periods(): array
    {
        if ($this->starts_at === null || $this->ends_at === null) {
            return [$this->periodFor()];
        }

        $periods = [];
        $cursor = $this->starts_at;
        while ($cursor->lt($this->ends_at) && count($periods) < 50) {
            $period = $this->periodFor($cursor);
            $periods[] = $period;
            $cursor = $period[1];
        }

        return $periods;
    }

    /** The year's base quota for a metric, or null when it is not limited. */
    public function quota(string $metric): ?int
    {
        $quotas = is_array($this->quotas) ? $this->quotas : [];
        $value = $quotas[$metric] ?? null;

        return is_numeric($value) ? max(0, (int) $value) : null;
    }

    public function hasFeature(string $feature): bool
    {
        $features = is_array($this->features) ? $this->features : [];

        return (bool) ($features[$feature] ?? false);
    }

    public function weight(string $operation): int
    {
        $weights = is_array($this->ai_weights) ? $this->ai_weights : [];
        $value = $weights[$operation] ?? config('enterprise.ai_weights.' . $operation);

        return is_numeric($value) ? max(0, (int) $value) : 1;
    }

    public function pausesAiWhenExhausted(): bool
    {
        return $this->ai_overage_policy !== self::OVERAGE_ALLOW;
    }

    public function aiPausedManually(): bool
    {
        return $this->ai_paused_at !== null;
    }

    public function vatAgorot(): int
    {
        return self::vatOn((int) $this->price_agorot, (int) $this->vat_bp);
    }

    public function totalAgorot(): int
    {
        return (int) $this->price_agorot + $this->vatAgorot();
    }

    public static function vatOn(int $agorot, int $vatBp): int
    {
        return intdiv($agorot * $vatBp + 5000, 10000);
    }

    public function daysUntilEnd(?CarbonInterface $at = null): ?int
    {
        if ($this->ends_at === null) {
            return null;
        }

        return (int) floor(CarbonImmutable::instance($at ?? now())->diffInDays($this->ends_at, false));
    }
}
