<?php

namespace App\Models\Enterprise;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One piece of development work against the hours bank: written estimate,
 * the customer's approval, then the actual time in half hours.
 *
 * Legacy entries keep their original treatment; new support is allocated to
 * its own allowance or explicitly approved additional work.
 */
class EnterpriseHoursEntry extends Model
{
    public const CATEGORIES = ['feature', 'customization', 'integration', 'bugfix', 'support', 'onboarding', 'training', 'additional_onboarding', 'additional_training'];

    /** Work the quote says is never taken from the bank. */
    public const FREE_CATEGORIES = ['bugfix', 'onboarding', 'training'];
    public const LEGACY_FREE_CATEGORIES = ['bugfix', 'support', 'onboarding', 'training'];

    public const STATUS_ESTIMATE = 'estimate';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_IN_PROGRESS = 'in_progress';
    public const STATUS_DONE = 'done';
    public const STATUS_CANCELLED = 'cancelled';

    public const STATUSES = [
        self::STATUS_ESTIMATE,
        self::STATUS_APPROVED,
        self::STATUS_IN_PROGRESS,
        self::STATUS_DONE,
        self::STATUS_CANCELLED,
    ];

    public const DEDUCT_BANK = 'bank';
    public const DEDUCT_OVERAGE = 'overage';
    public const DEDUCT_NONE = 'none';
    public const DEDUCT_SUPPORT = 'support';

    public const DEDUCT_FROM = [self::DEDUCT_BANK, self::DEDUCT_OVERAGE, self::DEDUCT_NONE, self::DEDUCT_SUPPORT];

    protected $table = 'enterprise_hours_entries';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'estimate_half_hours' => 'integer',
            'actual_half_hours' => 'integer',
            'approved_half_hours' => 'integer',
            'approved_hour_rate_agorot' => 'integer',
            'legacy_overage_half_hours' => 'integer',
            'accounting_version' => 'integer',
            'history' => 'array',
            'estimated_at' => 'immutable_datetime',
            'approved_at' => 'immutable_datetime',
            'started_at' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(EnterpriseContract::class, 'enterprise_contract_id');
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class, 'workspace_id');
    }

    public function approvalDocument(): BelongsTo
    {
        return $this->belongsTo(EnterpriseContractDocument::class, 'approval_document_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_id');
    }

    public function estimateHours(): ?float
    {
        return $this->estimate_half_hours === null ? null : $this->estimate_half_hours / 2;
    }

    public function actualHours(): ?float
    {
        return $this->actual_half_hours === null ? null : $this->actual_half_hours / 2;
    }

    public function isDeductible(): bool
    {
        $free = ($this->accounting_version ?? 1) < 2 ? self::LEGACY_FREE_CATEGORIES : self::FREE_CATEGORIES;

        return ! in_array($this->category, $free, true)
            && in_array($this->deduct_from, [self::DEDUCT_BANK, self::DEDUCT_OVERAGE], true);
    }

    public function usesSupportAllowance(): bool
    {
        return ($this->accounting_version ?? 1) >= 2
            && $this->category === 'support'
            && $this->deduct_from === self::DEDUCT_SUPPORT;
    }

    public function usesLegacyApproval(): bool
    {
        return ($this->accounting_version ?? 1) < 2 && $this->approved_half_hours === null;
    }

    public function approvedHours(): ?float
    {
        return $this->approved_half_hours === null ? null : $this->approved_half_hours / 2;
    }

    public function approvedRateAgorot(): ?int
    {
        return $this->usesLegacyApproval() ? null : $this->approved_hour_rate_agorot;
    }

    public function approvalScope(): string
    {
        return hash('sha256', json_encode([
            $this->id, $this->title, $this->description, $this->category,
            $this->workspace_id, $this->estimate_half_hours, $this->deduct_from,
            $this->link, $this->contract->hour_rate_agorot,
        ], JSON_THROW_ON_ERROR));
    }
}
