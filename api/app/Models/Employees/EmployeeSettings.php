<?php

namespace App\Models\Employees;

use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A workspace's employee-onboarding settings: one row per workspace, created on first open. */
class EmployeeSettings extends Model
{
    protected $table = 'employee_settings';

    protected $guarded = ['id'];

    protected $casts = [
        'summary_fields' => 'array',
        'message_templates' => 'array',
        'link_ttl_days' => 'integer',
        'stall_days' => 'integer',
        'catalog_seeded_at' => 'datetime',
        'setup_completed_at' => 'datetime',
        'sample_loaded_at' => 'datetime',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public static function forWorkspace(Workspace|int $workspace): self
    {
        $id = $workspace instanceof Workspace ? $workspace->id : $workspace;

        return self::query()->firstOrCreate(['workspace_id' => $id], [
            'link_ttl_days' => (int) config('employees.portal.link_ttl_days', 30),
            'stall_days' => (int) config('employees.attention.stall_days', 5),
        ]);
    }
}
