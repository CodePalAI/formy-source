<?php

namespace App\Integrations\OAuth\Drivers\Contracts;

use Laravel\Socialite\Contracts\User;

interface OAuthDriver
{
    public function getRedirectUrl(): string;
    public function setRedirectUrl(string $url): self;
    public function setScopes(array $scopes): self;
    public function setState(string $state): self;
    public function getUser(): User;
    public function canCreateUser(): bool;

    /**
     * Get the appropriate scopes for a given intent (auth or integration).
     */
    public function getScopesForIntent(string $intent): array;

    /**
     * Whether this provider vouches that the address it just returned is
     * controlled by the person signing in.
     *
     * This governs two security decisions downstream: whether an OAuth arrival
     * may be linked into an account that already exists under the same address
     * (App\Service\OAuth\OAuthUserService::resolveExistingUser) and whether a
     * newly created account starts out email-verified. It therefore has to be
     * answered per provider, because providers disagree about how — and
     * whether — they say it:
     *
     * - Google states it explicitly, as `email_verified` on the userinfo
     *   response / ID token.
     * - Facebook states nothing. Its Graph response simply omits any address
     *   the account has not confirmed, so presence is the assertion.
     *
     * That distinction used to live inline in OAuthUserDataService as a read of
     * Google's field name, which quietly answered "no" for every other
     * provider. Asking the driver keeps the knowledge next to the API it
     * describes, and keeps the guard closed by default for drivers that have
     * no opinion.
     *
     * @param array $rawUser The provider's unmapped user payload
     *                       (Laravel\Socialite\Two\User::$user).
     */
    public function assertsVerifiedEmail(array $rawUser): bool;
}
