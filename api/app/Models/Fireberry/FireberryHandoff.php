<?php

namespace App\Models\Fireberry;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A single-use, short-lived sign-in from a Fireberry component to
 * formy.co.il, for owners and editors (open a form in the editor, upgrade).
 */
class FireberryHandoff extends Model
{
    protected $fillable = [
        'user_id',
        'fireberry_identity_id',
        'token_hash',
        'next_path',
        'expires_at',
        'used_at',
    ];

    protected $hidden = ['token_hash'];

    protected $casts = [
        'expires_at' => 'datetime',
        'used_at' => 'datetime',
    ];

    public static function hashToken(string $token): string
    {
        return hash('sha256', 'fireberry-handoff:' . $token);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
