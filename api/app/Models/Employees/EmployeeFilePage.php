<?php

namespace App\Models\Employees;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One page of an uploaded file, filed under one item of the employee file (or still unfiled). */
class EmployeeFilePage extends Model
{
    public const SOURCE_AI = 'ai';
    public const SOURCE_TEXT = 'text';
    public const SOURCE_DECLARED = 'declared';
    public const SOURCE_MANUAL = 'manual';

    protected $table = 'employee_file_pages';

    protected $guarded = ['id'];

    protected $casts = [
        'page_number' => 'integer',
        'width' => 'integer',
        'height' => 'integer',
        'classification' => 'array',
        'extracted' => 'array',
        'warnings' => 'array',
        'ignored' => 'boolean',
        'confirmed_at' => 'datetime',
    ];

    public function file(): BelongsTo
    {
        return $this->belongsTo(EmployeeFile::class, 'file_id');
    }

    public function case(): BelongsTo
    {
        return $this->belongsTo(EmployeeCase::class, 'case_id');
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(EmployeeCaseItem::class, 'item_id');
    }

    public function confirmer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'confirmed_by');
    }
}
