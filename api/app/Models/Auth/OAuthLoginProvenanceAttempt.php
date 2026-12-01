<?php

namespace App\Models\Auth;

use Illuminate\Database\Eloquent\Model;

final class OAuthLoginProvenanceAttempt extends Model
{
    protected $table = 'oauth_login_provenance_attempts';

    public $incrementing = false;

    protected $keyType = 'string';

    public $timestamps = false;

    protected $guarded = ['*'];

    protected $hidden = ['pending_token_hash'];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'oauth_provider_id' => 'integer',
            'namespace_revision' => 'integer',
            'actor_security_revision' => 'integer',
            'mfa_required' => 'boolean',
            'created_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
            'consumed_at' => 'immutable_datetime',
        ];
    }
}
