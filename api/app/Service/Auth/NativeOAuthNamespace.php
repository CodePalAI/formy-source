<?php

namespace App\Service\Auth;

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\Auth\OAuthAuthenticationNamespace;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use LogicException;

final class NativeOAuthNamespace
{
    public const CONTEXT_KEY = 'native_oauth_namespace';

    public function capture(OAuthProviderService $method): ?NativeOAuthNamespaceSnapshot
    {
        if (! in_array($method, [OAuthProviderService::Google, OAuthProviderService::GoogleOneTap, OAuthProviderService::Facebook, OAuthProviderService::Apple], true)) {
            return null;
        }
        $provider = $method->getDatabaseProvider();
        $revision = $this->configuredRevision($provider);
        if ($revision === null) {
            return null;
        }
        $row = OAuthAuthenticationNamespace::query()->find($provider);
        if ($row === null || ! $row->enabled) {
            return null;
        }
        $snapshot = $this->configured($method, $revision);
        $this->assertRow($row, $snapshot);

        return $snapshot;
    }

    public function fromContext(array $context, OAuthProviderService $method): ?NativeOAuthNamespaceSnapshot
    {
        if (! array_key_exists(self::CONTEXT_KEY, $context)) {
            return null;
        }
        $value = $context[self::CONTEXT_KEY];
        if (! is_array($value) || array_keys($value) !== ['method', 'provider', 'authority', 'client_id', 'revision', 'config_key']
            || $value['method'] !== $method->value || ! is_int($value['revision'])) {
            throw new NativeOAuthLoginException();
        }
        $snapshot = $this->capture($method);
        if ($snapshot === null || $snapshot->context() !== $value) {
            throw new NativeOAuthLoginException();
        }

        return $snapshot;
    }

    public function lock(NativeOAuthNamespaceSnapshot $snapshot): void
    {
        if (DB::transactionLevel() < 1) {
            throw new LogicException('Native OAuth namespace consumers require an actor transaction.');
        }
        $row = OAuthAuthenticationNamespace::query()->whereKey($snapshot->provider)->sharedLock()->first();
        $revision = $this->configuredRevision($snapshot->provider);
        if ($row === null || $revision === null
            || $this->configured($snapshot->method, $revision)->context() !== $snapshot->context()) {
            throw new NativeOAuthLoginException();
        }
        $this->assertRow($row, $snapshot);
    }

    public function change(string $provider, int $expectedRevision, bool $enabled): OAuthAuthenticationNamespace
    {
        if (DB::transactionLevel() !== 0) {
            throw new LogicException('Native OAuth namespace transitions require a namespace-only outermost transaction.');
        }
        if (! in_array($provider, ['google', 'facebook', 'apple'], true)
            || $expectedRevision < 0 || $expectedRevision >= AuthorizationRevision::MAX) {
            throw new InvalidArgumentException('Invalid native OAuth namespace transition.');
        }
        $snapshot = $this->configured(OAuthProviderService::from($provider), $expectedRevision + 1);

        return DB::transaction(function () use ($snapshot, $expectedRevision, $enabled): OAuthAuthenticationNamespace {
            if ($expectedRevision === 0) {
                $inserted = DB::table('oauth_authentication_namespaces')->insertOrIgnore([
                    'provider' => $snapshot->provider,
                    'authority' => $snapshot->authority,
                    'client_id' => $snapshot->clientId,
                    'config_key' => $snapshot->configKey,
                    'revision' => 1,
                    'enabled' => $enabled,
                ]);
                if ($inserted !== 1) {
                    throw new NativeOAuthLoginException('oauth_namespace_conflict');
                }
            } else {
                $row = OAuthAuthenticationNamespace::query()->whereKey($snapshot->provider)->lockForUpdate()->first();
                if ($row === null || $row->revision !== $expectedRevision) {
                    throw new NativeOAuthLoginException('oauth_namespace_conflict');
                }
                DB::table('oauth_authentication_namespaces')->where('provider', $snapshot->provider)->update([
                    'authority' => $snapshot->authority,
                    'client_id' => $snapshot->clientId,
                    'config_key' => $snapshot->configKey,
                    'revision' => AuthorizationRevision::next($row->revision),
                    'enabled' => $enabled,
                ]);
            }

            return OAuthAuthenticationNamespace::query()->findOrFail($snapshot->provider);
        });
    }

    private function configured(OAuthProviderService $method, int $revision): NativeOAuthNamespaceSnapshot
    {
        $provider = $method->getDatabaseProvider();
        $authority = match ($provider) {
            'google' => 'https://accounts.google.com',
            'facebook' => 'https://graph.facebook.com',
            'apple' => 'https://appleid.apple.com',
            default => throw new NativeOAuthLoginException(),
        };
        $clientId = config("services.{$provider}.client_id");
        if (! is_string($clientId) || $clientId === '' || strlen($clientId) > 255
            || preg_match('/[^\x21-\x7e]/', $clientId) || ! AuthorizationRevision::valid($revision)) {
            throw new NativeOAuthLoginException('oauth_namespace_unavailable');
        }
        $policy = $provider === 'facebook' ? ['trust_email' => (bool) config('services.facebook.trust_email', false)] : [];
        $key = hash('sha256', json_encode(['native-oauth-namespace/v1', $provider, $authority, $clientId, $policy], JSON_THROW_ON_ERROR));

        return new NativeOAuthNamespaceSnapshot($method, $provider, $authority, $clientId, $revision, $key);
    }

    private function configuredRevision(string $provider): ?int
    {
        $value = config("services.{$provider}.authentication_namespace_revision");
        if ($value === null || $value === '') {
            return null;
        }
        if (is_string($value) && preg_match('/^[1-9][0-9]{0,9}$/D', $value)) {
            $value = (int) $value;
        }
        if (! AuthorizationRevision::valid($value)) {
            throw new NativeOAuthLoginException('oauth_namespace_unavailable');
        }

        return $value;
    }

    private function assertRow(OAuthAuthenticationNamespace $row, NativeOAuthNamespaceSnapshot $snapshot): void
    {
        if (! $row->enabled || $row->provider !== $snapshot->provider || $row->revision !== $snapshot->revision
            || $row->authority !== $snapshot->authority || $row->client_id !== $snapshot->clientId
            || ! hash_equals($row->config_key, $snapshot->configKey)) {
            throw new NativeOAuthLoginException();
        }
    }
}
