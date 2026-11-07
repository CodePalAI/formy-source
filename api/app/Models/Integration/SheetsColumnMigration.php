<?php

namespace App\Models\Integration;

use Illuminate\Database\Eloquent\Model;

class SheetsColumnMigration extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return ['plan' => 'array', 'generation' => 'integer', 'receipt_id' => 'integer', 'confirmed_at' => 'datetime'];
    }
}
