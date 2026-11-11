<?php

namespace App\Models\Mcp\Clients;

use Illuminate\Database\Eloquent\Model;

final class McpClientIdentity extends Model
{
    protected $table = 'mcp_client_identities';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $guarded = ['*'];

    protected $hidden = ['issuer', 'protocol_client_id'];

    protected function casts(): array
    {
        return ['version' => 'integer', 'fresh_until' => 'immutable_datetime'];
    }
}
