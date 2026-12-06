<?php

namespace App\Models\Fireberry;

use App\Models\Partners\PartnerConnection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * The background-sync token for one Fireberry organization.
 *
 * A Fireberry API token carries its user's full permissions, so it is
 * encrypted at rest, hidden from every serialization, never returned to a
 * browser, and identified elsewhere only by its fingerprint and owner.
 */
class FireberryCredential extends Model
{
    public const STATUS_PENDING = 'pending';
    public const STATUS_VALID = 'valid';
    public const STATUS_INVALID = 'invalid';
    public const STATUS_REVOKED = 'revoked';

    protected $fillable = [
        'partner_connection_id',
        'token',
        'token_fingerprint',
        'owner_fireberry_user_id',
        'owner_name',
        'connected_by_identity_id',
        'credential_version',
        'status',
        'verified_at',
        'last_used_at',
        'last_error_at',
        'last_error_code',
        'revoked_at',
    ];

    protected $hidden = ['token', 'token_fingerprint'];

    protected $casts = [
        'token' => 'encrypted',
        'credential_version' => 'integer',
        'verified_at' => 'datetime',
        'last_used_at' => 'datetime',
        'last_error_at' => 'datetime',
        'revoked_at' => 'datetime',
    ];

    public static function fingerprint(string $token): string
    {
        return hash_hmac('sha256', trim($token), (string) config('app.key'));
    }

    public function connection(): BelongsTo
    {
        return $this->belongsTo(PartnerConnection::class, 'partner_connection_id');
    }

    public function isUsable(): bool
    {
        return $this->status === self::STATUS_VALID && is_string($this->token) && $this->token !== '';
    }
}
