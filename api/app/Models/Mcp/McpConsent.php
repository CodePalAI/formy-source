<?php

namespace App\Models\Mcp;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use LogicException;

class McpConsent extends Model
{
    use HasUuids;

    public const UPDATED_AT = null;

    protected $guarded = ['id'];

    protected $hidden = ['actor_security_stamp'];

    protected $casts = [
        'version' => 'integer',
        'policy_version' => 'integer',
        'authority' => 'array',
        'created_at' => 'immutable_datetime',
        'expires_at' => 'immutable_datetime',
    ];

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException('MCP consent is immutable; create a new version.'));
        static::deleting(fn () => throw new LogicException('MCP consent cannot be deleted independently of its owner.'));
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(McpConnection::class, 'connection_id');
    }
}
