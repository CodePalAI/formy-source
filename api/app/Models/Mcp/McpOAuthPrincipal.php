<?php

namespace App\Models\Mcp;

use App\Models\User;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Passport\Contracts\OAuthenticatable;
use Laravel\Passport\HasApiTokens;

class McpOAuthPrincipal extends Authenticatable implements OAuthenticatable
{
    use HasApiTokens;
    use HasUuids;

    public const PROVIDER = 'mcp_principals';

    protected $table = 'mcp_oauth_principals';

    protected $guarded = ['id'];

    protected $casts = ['revoked_at' => 'immutable_datetime'];

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(McpConnection::class, 'connection_id');
    }

    public function consent(): BelongsTo
    {
        return $this->belongsTo(McpConsent::class, 'consent_id');
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(McpOAuthClient::class, 'client_id');
    }

    public function getProviderName(): string
    {
        return self::PROVIDER;
    }
}
