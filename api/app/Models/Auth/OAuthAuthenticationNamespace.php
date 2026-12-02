<?php

namespace App\Models\Auth;

use Illuminate\Database\Eloquent\Model;

final class OAuthAuthenticationNamespace extends Model
{
    protected $table = 'oauth_authentication_namespaces';

    protected $primaryKey = 'provider';

    public $incrementing = false;

    protected $keyType = 'string';

    public $timestamps = false;

    protected $guarded = ['*'];

    protected function casts(): array
    {
        return ['revision' => 'integer', 'enabled' => 'boolean'];
    }
}
