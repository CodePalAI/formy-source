<?php

namespace App\Models\Employees;

use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One entry of a workspace's document catalog (סוג מסמך), with its fixed index number. */
class EmployeeDocumentType extends Model
{
    public const KIND_FILL = 'fill';
    public const KIND_UPLOAD = 'upload';
    public const KIND_PENSION = 'pension';
    public const KIND_CONTRACT = 'contract';
    public const KINDS = [self::KIND_FILL, self::KIND_UPLOAD, self::KIND_PENSION, self::KIND_CONTRACT];

    public const SIGNATURE_NONE = 'none';
    public const SIGNATURE_CONFIRM = 'confirm';
    public const SIGNATURE_DRAW = 'draw';
    public const SIGNATURE_MODES = [self::SIGNATURE_NONE, self::SIGNATURE_CONFIRM, self::SIGNATURE_DRAW];

    public const REQUIRED_ALL = 'all';
    public const REQUIRED_CONTRACT_TYPES = 'contract_types';

    protected $table = 'employee_document_types';

    protected $guarded = ['id'];

    protected $casts = [
        'index_number' => 'integer',
        'requires_review' => 'boolean',
        'required_contract_type_ids' => 'array',
        'due_rule' => 'array',
        'parts' => 'array',
        'fields' => 'array',
        'import_completion_id' => 'integer',
        'position' => 'integer',
        'is_sample' => 'boolean',
        'archived_at' => 'datetime',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(EmployeeCaseItem::class, 'document_type_id');
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->whereNull('archived_at');
    }

    /** Whether a hire on this contract type needs this document. */
    public function requiredFor(?EmployeeContractType $contractType): bool
    {
        if ($this->archived_at !== null) {
            return false;
        }
        if ($this->required_for !== self::REQUIRED_CONTRACT_TYPES) {
            return true;
        }

        return $contractType !== null
            && in_array($contractType->id, array_map('intval', $this->required_contract_type_ids ?? []), true);
    }
}
