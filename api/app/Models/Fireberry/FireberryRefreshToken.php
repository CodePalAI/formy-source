<?php

namespace App\Models\Fireberry;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A refresh credential. Only the SHA-256 of the token is stored.
 */
class FireberryRefreshToken extends Model
{
    protected $fillable = [
        'fireberry_identity_id',
        'family_id',
        'token_hash',
        'expires_at',
        'rotated_at',
        'revoked_at',
        'last_used_at',
    ];

    protected $hidden = ['token_hash'];

    protected $casts = [
        'expires_at' => 'datetime',
        'rotated_at' => 'datetime',
        'revoked_at' => 'datetime',
        'last_used_at' => 'datetime',
    ];

    public static function hashToken(string $token): string
    {
        return hash('sha256', 'fireberry-refresh:' . $token);
    }

    public function identity(): BelongsTo
    {
        return $this->belongsTo(FireberryIdentity::class, 'fireberry_identity_id');
    }
}
