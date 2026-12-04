<?php

namespace App\Models\Mcp;

use App\Service\Mcp\Auth\McpRevocationService;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Laravel\Passport\Token;

class McpAccessToken extends Token
{
    protected $table = 'mcp_oauth_access_tokens';

    protected function casts(): array
    {
        return ['explicit_revoked_at' => 'immutable_datetime'];
    }

    public function revoke(): bool
    {
        if (! $this->exists) {
            return false;
        }
        app(McpRevocationService::class)->accessToken($this->id);
        try {
            $this->refresh();
        } catch (ModelNotFoundException) {
            // Source-token cleanup must not undo successful grant revocation.
            $this->exists = false;
            $this->revoked = true;
        }

        return true;
    }

    public function family(): BelongsTo
    {
        return $this->belongsTo(McpRefreshFamily::class, 'family_id');
    }
}
