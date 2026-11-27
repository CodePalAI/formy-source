<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Model;

class FormDocumentSource extends Model
{
    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['id', 'form_id', 'disk', 'byte_length'];

    protected function casts(): array
    {
        return ['form_id' => 'integer', 'byte_length' => 'integer'];
    }
}
