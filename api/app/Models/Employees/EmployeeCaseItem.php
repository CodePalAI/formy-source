<?php

namespace App\Models\Employees;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One required (or optional) document in a hire's file, and its state. */
class EmployeeCaseItem extends Model
{
    public const STATE_MISSING = 'missing';     // חסר
    public const STATE_SUBMITTED = 'submitted'; // הוגש (no review needed)
    public const STATE_REVIEW = 'review';       // ממתין לבדיקה
    public const STATE_APPROVED = 'approved';   // אושר
    public const STATE_REJECTED = 'rejected';   // נדחה

    public const STATES = [self::STATE_MISSING, self::STATE_SUBMITTED, self::STATE_REVIEW, self::STATE_APPROVED, self::STATE_REJECTED];

    protected $table = 'employee_case_items';

    protected $guarded = ['id'];

    protected $casts = [
        'required' => 'boolean',
        'due_date' => 'date',
        'data' => 'array',
        'draft' => 'array',
        'signed_at' => 'datetime',
        'confirmed_at' => 'datetime',
        'submitted_at' => 'datetime',
        'reviewed_at' => 'datetime',
        'rejection_count' => 'integer',
    ];

    public function case(): BelongsTo
    {
        return $this->belongsTo(EmployeeCase::class, 'case_id');
    }

    public function documentType(): BelongsTo
    {
        return $this->belongsTo(EmployeeDocumentType::class, 'document_type_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }

    public function pages(): HasMany
    {
        return $this->hasMany(EmployeeFilePage::class, 'item_id');
    }

    public function files(): HasMany
    {
        return $this->hasMany(EmployeeFile::class, 'item_id');
    }

    /** Counts as done for the hire: approved, or submitted where no review is needed. */
    public function isDone(): bool
    {
        return $this->state === self::STATE_APPROVED || $this->state === self::STATE_SUBMITTED;
    }
}
