<?php

namespace App\Models\Employees;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One hire's employee file (תיק עובד). Its status is derived from its items (see CaseStatus). */
class EmployeeCase extends Model
{
    public const STATUS_DRAFT = 'draft';             // טיוטה
    public const STATUS_SENT = 'sent';               // נשלח
    public const STATUS_IN_PROGRESS = 'in_progress'; // קליטה בתהליך
    public const STATUS_WAITING = 'waiting';         // ממתין למסמכים או לחתימות
    public const STATUS_REVIEW = 'review';           // ממתין לבדיקה ואישור
    public const STATUS_RETURNED = 'returned';       // הוחזר לתיקון
    public const STATUS_COMPLETED = 'completed';     // קליטה הושלמה

    /** Pipeline order, as the overview shows it. */
    public const STATUSES = [
        self::STATUS_DRAFT, self::STATUS_SENT, self::STATUS_IN_PROGRESS, self::STATUS_WAITING,
        self::STATUS_REVIEW, self::STATUS_RETURNED, self::STATUS_COMPLETED,
    ];

    protected $table = 'employee_cases';

    protected $guarded = ['id'];

    protected $casts = [
        'hourly_rate' => 'decimal:2',
        'start_date' => 'date',
        'extra' => 'array',
        'status_changed_at' => 'datetime',
        'sent_at' => 'datetime',
        'first_opened_at' => 'datetime',
        'last_hire_activity_at' => 'datetime',
        'last_reminded_at' => 'datetime',
        'completed_at' => 'datetime',
        'is_sample' => 'boolean',
        'archived_at' => 'datetime',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function contractType(): BelongsTo
    {
        return $this->belongsTo(EmployeeContractType::class, 'contract_type_id');
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_user_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function items(): HasMany
    {
        return $this->hasMany(EmployeeCaseItem::class, 'case_id');
    }

    public function files(): HasMany
    {
        return $this->hasMany(EmployeeFile::class, 'case_id');
    }

    public function pages(): HasMany
    {
        return $this->hasMany(EmployeeFilePage::class, 'case_id');
    }

    public function links(): HasMany
    {
        return $this->hasMany(EmployeePortalLink::class, 'case_id');
    }

    public function events(): HasMany
    {
        return $this->hasMany(EmployeeEvent::class, 'case_id');
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->whereNull('archived_at');
    }

    public function firstName(): string
    {
        return (string) (preg_split('/\s+/u', trim($this->full_name))[0] ?? '');
    }
}
