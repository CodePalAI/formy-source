<?php

namespace App\Models;

use App\Integrations\OAuth\OAuthProviderService;
use App\Service\Auth\OAuthAuthenticationProvenance;
use App\Service\Auth\OAuthIdentityMutex;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class OAuthProvider extends Model
{
    use HasFactory;

    /**
     * The table associated with the model.
     *
     * @var string
     */
    protected $table = 'oauth_providers';

    /**
     * The attributes that aren't mass assignable.
     *
     * @var array
     */
    protected $guarded = [
        'id', 'identity_key', 'authentication_binding_id', 'authentication_namespace_revision',
        'authentication_namespace_key', 'authentication_enrolled_at',
    ];

    /**
     * The attributes that should be hidden for arrays.
     *
     * @var array
     */
    protected $hidden = [
        'access_token',
        'refresh_token',
        'identity_key',
        'authentication_binding_id',
        'authentication_namespace_revision',
        'authentication_namespace_key',
        'authentication_enrolled_at',
    ];

    protected function casts()
    {
        return [
            'provider' => OAuthProviderService::class,
            'token_expires_at' => 'datetime',
            'scopes' => 'array',
            'authentication_namespace_revision' => 'integer',
            'authentication_enrolled_at' => 'immutable_datetime',
        ];
    }

    public function save(array $options = [])
    {
        if (($this->exists && $this->isDirty(['user_id', 'provider', 'provider_user_id']))
            || $this->isDirty(['authentication_binding_id', 'authentication_namespace_revision', 'authentication_namespace_key', 'authentication_enrolled_at'])) {
            throw new \LogicException('Native OAuth identity and authentication provenance require their canonical writer.');
        }
        if ($this->isDirty('identity_key')) {
            $identities = app(OAuthIdentityMutex::class);
            if (($this->exists && $this->getRawOriginal('identity_key') !== null)
                || $this->identity_key !== $identities->key($this->provider->getDatabaseProvider(), $identities->subject($this->provider_user_id))) {
                throw new \LogicException('Invalid native OAuth identity key mutation.');
            }
        }

        return parent::save($options);
    }

    public function delete()
    {
        if (! $this->exists) {
            return parent::delete();
        }

        return app(OAuthAuthenticationProvenance::class)->deleteProvider($this, fn () => parent::delete());
    }

    public function deleteAuthorized(User $actor): ?bool
    {
        return app(OAuthAuthenticationProvenance::class)->deleteProvider($this, fn () => parent::delete(), $actor->id);
    }

    /**
     * @return \Illuminate\Database\Eloquent\Relations\BelongsTo
     */
    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
