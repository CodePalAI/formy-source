<?php

namespace App\Models;

use App\Models\Forms\Form;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Dashboard redesign — workspace-scoped form folder.
 *
 * A lightweight container used to organise forms in the dashboard. Forms
 * reference a folder via the nullable `forms.folder_id` FK; deleting a folder
 * nulls that FK (the forms survive, just become "unfiled").
 */
class Folder extends Model
{
    use HasFactory;

    protected $fillable = [
        'workspace_id',
        'name',
        'color',
        'position',
    ];

    protected function casts(): array
    {
        return [
            'position' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        // Unfile (never delete) this folder's forms whenever it is removed, by
        // any path. The `forms.folder_id` FK is declared `nullOnDelete` for
        // production, but a foreign key added to an existing table via
        // ALTER TABLE is not enforced on SQLite, so we do it explicitly here
        // to keep the behaviour identical across every driver.
        static::deleting(function (Folder $folder) {
            $folder->forms()->update(['folder_id' => null]);
        });
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function forms(): HasMany
    {
        return $this->hasMany(Form::class);
    }
}
