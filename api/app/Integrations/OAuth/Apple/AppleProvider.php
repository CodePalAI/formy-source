<?php

namespace App\Integrations\OAuth\Apple;

use SocialiteProviders\Apple\Provider;
use SocialiteProviders\Manager\OAuth2\User;

/**
 * socialiteproviders/apple, with two inputs taken out of its hands.
 *
 * The client secret comes from AppleClientSecret. The package can sign one
 * itself, but only from a key given as a path or PEM text, afresh on every
 * request, and it writes the result back into global config.
 *
 * The name comes from the OAuth driver. Apple posts it, on the first
 * authorization only, to App\Service\OAuth\AppleFormPostBridge, which cleans it
 * and keeps it for the driver. The package would instead read a `user` field
 * off whatever request completes the sign-in, which on the API callback is
 * whatever the caller chose to send, so only the identity token's verified
 * claims are mapped here.
 */
class AppleProvider extends Provider
{
    protected function getClientSecret()
    {
        return $this->clientSecret = app(AppleClientSecret::class)->token();
    }

    protected function getTokenFields($code)
    {
        return array_merge(parent::getTokenFields($code), ['client_secret' => $this->getClientSecret()]);
    }

    protected function mapUserToObject(array $user)
    {
        return (new User())->setRaw($user)->map([
            'id' => $user['sub'],
            'name' => null,
            'email' => $user['email'] ?? null,
        ]);
    }
}
