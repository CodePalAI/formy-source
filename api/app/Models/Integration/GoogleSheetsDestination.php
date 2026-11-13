<?php

namespace App\Models\Integration;

use Illuminate\Database\Eloquent\Model;

class GoogleSheetsDestination extends Model
{
    protected $fillable = [
        'workspace_id',
        'oauth_id',
        'spreadsheet_id',
        'spreadsheet_name',
    ];
}
