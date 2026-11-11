<?php

namespace App\Models\BatchFill;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * The roster a form's batch fill runs from: which fields differ per row, and
 * the rows themselves. One per form.
 */
class BatchFillList extends Model
{
    protected $table = 'batch_fill_lists';

    protected $fillable = [
        'workspace_id',
        'form_id',
        'columns',
        'version',
        'created_by',
        'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'columns' => 'array',
            'version' => 'integer',
        ];
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function rows(): HasMany
    {
        return $this->hasMany(BatchFillRow::class, 'list_id')->orderBy('position');
    }

    public function updatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    /** @return array<int, string> */
    public function columnIds(): array
    {
        return array_values(array_filter((array) $this->columns, 'is_string'));
    }
}
