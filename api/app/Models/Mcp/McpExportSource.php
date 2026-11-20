<?php

namespace App\Models\Mcp;

final class McpExportSource extends McpImmutableRecord
{
    protected $primaryKey = 'operation_id';

    public $timestamps = false;

    protected $visible = ['operation_id'];

    protected function casts(): array
    {
        return [
            'workspace_id' => 'integer', 'form_id' => 'integer', 'definition_revision' => 'integer',
            'row_ids' => 'array', 'created_at' => 'immutable_datetime', 'next_check_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
        ];
    }

    protected function immutableColumns(): array
    {
        return ['operation_id', 'workspace_id', 'form_id', 'definition_revision', 'row_ids', 'created_at', 'expires_at'];
    }
}
