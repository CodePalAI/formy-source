<?php

namespace App\Models\Employees;

use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A contract type (סוג חוזה): role, default hourly rate, the org's own contract file and its fill-in spots. */
class EmployeeContractType extends Model
{
    public const STATUS_PROCESSING = 'processing';
    public const STATUS_NEEDS_REVIEW = 'needs_review';
    public const STATUS_READY = 'ready';
    public const STATUS_FAILED = 'failed';

    protected $table = 'employee_contract_types';

    protected $guarded = ['id'];

    protected $casts = [
        'hourly_rate' => 'decimal:2',
        'file_size' => 'integer',
        'page_count' => 'integer',
        'fields' => 'array',
        'summary_fields' => 'array',
        'extra_document_type_ids' => 'array',
        'proposed' => 'array',
        'pages' => 'array',
        'position' => 'integer',
        'is_sample' => 'boolean',
        'archived_at' => 'datetime',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function cases(): HasMany
    {
        return $this->hasMany(EmployeeCase::class, 'contract_type_id');
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->whereNull('archived_at');
    }
}
