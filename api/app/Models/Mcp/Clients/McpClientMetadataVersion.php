<?php

namespace App\Models\Mcp\Clients;

use App\Models\Mcp\McpImmutableRecord;

final class McpClientMetadataVersion extends McpImmutableRecord
{
    protected $table = 'mcp_client_metadata_versions';

    protected $primaryKey = 'client_id';

    public $timestamps = false;

    protected function casts(): array
    {
        return ['version' => 'integer', 'snapshot' => 'array', 'created_at' => 'immutable_datetime'];
    }

    protected function immutableColumns(): array
    {
        return [
            'client_id', 'identity_id', 'version', 'issuer', 'protocol_client_id',
            'registration_mode', 'profile_id', 'profile_fingerprint', 'metadata_fingerprint', 'snapshot', 'created_at',
        ];
    }
}
