<?php

namespace App\Service\Auth;

use App\Integrations\OAuth\OAuthProviderService;
use Illuminate\Support\Str;

final readonly class NativeOAuthLoginAttempt
{
    public const CACHE_KEY = 'native_oauth_attempt';

    public function __construct(public string $id, public int $userId, public OAuthProviderService $method)
    {
        if (! Str::isUuid($id) || $userId < 1
            || ! in_array($method, [OAuthProviderService::Google, OAuthProviderService::GoogleOneTap, OAuthProviderService::Facebook, OAuthProviderService::Apple], true)) {
            throw new NativeOAuthLoginException();
        }
    }

    public function cacheReference(): array
    {
        return ['id' => $this->id, 'user_id' => $this->userId, 'method' => $this->method->value];
    }

    public static function fromPendingAuth(array $pending): self
    {
        $value = $pending[self::CACHE_KEY] ?? null;
        if (! is_array($value) || array_keys($value) !== ['id', 'user_id', 'method']
            || ! is_string($value['id']) || ! is_int($value['user_id']) || ! is_string($value['method'])
            || ($pending['user_id'] ?? null) !== $value['user_id'] || ($pending['method'] ?? null) !== 'oauth'
            || ($pending['context']['provider'] ?? null) !== $value['method']) {
            throw new NativeOAuthLoginException();
        }
        $method = OAuthProviderService::tryFrom($value['method']);
        if ($method === null) {
            throw new NativeOAuthLoginException();
        }

        return new self($value['id'], $value['user_id'], $method);
    }
}
