<?php

namespace App\Models\Employees;

use App\Models\User;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A file a hire or HR uploaded into an employee file, split into pages. */
class EmployeeFile extends Model
{
    use HasUuids;

    public const SOURCE_HIRE = 'hire';
    public const SOURCE_HR = 'hr';
    public const SOURCE_SAMPLE = 'sample';

    public const STATUS_PROCESSING = 'processing';
    public const STATUS_FILED = 'filed';
    public const STATUS_FAILED = 'failed';

    protected $table = 'employee_files';

    protected $guarded = [];

    protected $casts = [
        'size' => 'integer',
        'page_count' => 'integer',
        'filed_at' => 'datetime',
    ];

    public function case(): BelongsTo
    {
        return $this->belongsTo(EmployeeCase::class, 'case_id');
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(EmployeeCaseItem::class, 'item_id');
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }

    public function pages(): HasMany
    {
        return $this->hasMany(EmployeeFilePage::class, 'file_id')->orderBy('page_number');
    }
}
