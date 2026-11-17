<?php

namespace App\Service\Auth;

use App\Integrations\OAuth\OAuthProviderService as Method;
use App\Models\Auth\OAuthLoginProvenanceAttempt;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Service\OAuth\OAuthProviderService;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use LogicException;
use RuntimeException;
use SensitiveParameter;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class OAuthAuthenticationProvenance
{
    public const RETENTION_HOURS = 24;

    public function __construct(
        private UserAuthorizationLock $actors,
        private OAuthIdentityMutex $identities,
        private NativeOAuthNamespace $namespaces,
        private OAuthProviderService $providers,
        private TwoFactorAuthService $twoFactor,
    ) {
    }

    public function beginNativeLogin(
        User $observed,
        Method $method,
        #[SensitiveParameter] array $userData,
        ?NativeOAuthNamespaceSnapshot $namespace,
    ): ?NativeOAuthLoginAttempt {
        if ($namespace === null) {
            $this->providers->createOrUpdateProvider($observed, $method, $userData, signIn: true);

            return null;
        }
        if ($namespace->method !== $method) {
            throw new NativeOAuthLoginException();
        }

        return DB::transaction(function () use ($observed, $method, $userData, $namespace): NativeOAuthLoginAttempt {
            $actor = $this->actors->acquire($observed->id);
            $this->assertActor($actor);
            $this->namespaces->lock($namespace);
            $provider = $this->providers->createOrUpdateProvider($actor, $method, $userData, signIn: true);
            $requiresMfa = $this->requiresMfa($actor);
            $reference = new NativeOAuthLoginAttempt((string) Str::uuid(), $actor->id, $method);
            DB::table('oauth_login_provenance_attempts')->insert([
                'id' => $reference->id,
                'user_id' => $actor->id,
                'oauth_provider_id' => $provider->id,
                'method' => $method->value,
                'identity_key' => $provider->identity_key,
                'namespace_provider' => $namespace->provider,
                'namespace_revision' => $namespace->revision,
                'namespace_key' => $namespace->configKey,
                'actor_security_revision' => $actor->security_revision,
                'mfa_required' => $requiresMfa,
                'created_at' => now(),
                'expires_at' => now()->addMinutes(10),
            ]);

            return $reference;
        });
    }

    /** @return array{user: User, token_data: ?array, pending_token: ?string} */
    public function startLogin(NativeOAuthLoginAttempt $reference, array $context, Closure $issueJwt): array
    {
        $this->assertCompletionEntry();
        if (($context['method'] ?? null) !== 'oauth' || ($context['provider'] ?? null) !== $reference->method->value) {
            throw new NativeOAuthLoginException();
        }

        return $this->withAttempt($reference, function (User $actor, OAuthProvider $provider, OAuthLoginProvenanceAttempt $attempt) use ($reference, $context, $issueJwt): array {
            if ($attempt->pending_token_hash !== null) {
                throw new NativeOAuthLoginException();
            }
            if ($attempt->mfa_required) {
                $pendingToken = $this->twoFactor->storePendingAuth($actor, $context, $reference, $attempt->expires_at);
                $this->updateAttempt($attempt, ['pending_token_hash' => hash('sha256', $pendingToken)]);

                return ['user' => $actor, 'token_data' => null, 'pending_token' => $pendingToken];
            }
            $this->enrollAndConsume($actor, $provider, $attempt);

            return ['user' => $actor, 'token_data' => $issueJwt($actor), 'pending_token' => null];
        });
    }

    /** @return array{user: User, token_data: array} */
    public function completeMfa(
        array $pendingAuth,
        #[SensitiveParameter] string $pendingToken,
        #[SensitiveParameter] string $code,
        Closure $issueJwt,
    ): array {
        $this->assertCompletionEntry();
        $reference = NativeOAuthLoginAttempt::fromPendingAuth($pendingAuth);

        return $this->withAttempt($reference, function (User $actor, OAuthProvider $provider, OAuthLoginProvenanceAttempt $attempt) use ($pendingToken, $code, $issueJwt): array {
            if (! $attempt->mfa_required || $attempt->pending_token_hash === null
                || ! hash_equals($attempt->pending_token_hash, hash('sha256', $pendingToken))) {
                throw new NativeOAuthLoginException();
            }
            if (! $actor->validateTwoFactorCode($code)) {
                throw ValidationException::withMessages(['code' => [trans('messages.two_factor.code_invalid')]]);
            }
            $this->enrollAndConsume($actor, $provider, $attempt);

            return ['user' => $actor, 'token_data' => $issueJwt($actor)];
        });
    }

    public function deleteProvider(OAuthProvider $observed, Closure $delete, ?int $requestActorId = null): ?bool
    {
        if ($requestActorId !== null && $requestActorId !== (int) $observed->user_id) {
            abort(403);
        }

        return DB::transaction(function () use ($observed, $delete, $requestActorId): ?bool {
            $actor = $this->actors->acquire((int) $observed->user_id);
            $providerName = $observed->getRawOriginal('provider');
            $subject = $this->identities->subject($observed->provider_user_id);
            $this->identities->lock($this->identities->key($providerName, $subject));
            $provider = OAuthProvider::query()->whereKey($observed->id)->lockForUpdate()->firstOrFail();
            if ((int) $provider->user_id !== $actor->id || $provider->getRawOriginal('provider') !== $providerName
                || $this->identities->subject($provider->provider_user_id) !== $subject) {
                throw new NativeOAuthLoginException();
            }
            if ($requestActorId !== null) {
                Gate::forUser($actor)->authorize('delete', $provider);
            }
            if ($this->hasEnrollment($provider)) {
                $this->advanceSecurityRevision($actor);
            }
            $observed->setRawAttributes($provider->getAttributes(), true);
            $result = $delete();
            if ($result !== true) {
                throw new RuntimeException('Native OAuth provider deletion was cancelled.');
            }

            return $result;
        });
    }

    public function deleteForUserLocked(User $user): void
    {
        if (DB::transactionLevel() < 1) {
            throw new LogicException('Native OAuth account cleanup requires the existing user-deletion transaction.');
        }
        $this->actors->acquire($user->id);
        $keys = OAuthProvider::query()->where('user_id', $user->id)->get(['provider', 'provider_user_id'])
            ->map(fn (OAuthProvider $provider) => $this->identities->key($provider->getRawOriginal('provider'), $this->identities->subject($provider->provider_user_id)))
            ->unique()->sort()->values();
        foreach ($keys as $key) {
            $this->identities->lock($key);
        }
        DB::table('oauth_providers')->where('user_id', $user->id)->delete();
    }

    public function prune(int $limit): int
    {
        if ($limit < 1 || $limit > 1000) {
            throw new \InvalidArgumentException('Native OAuth login pruning limit must be between 1 and 1000.');
        }
        $cutoff = now()->subHours(self::RETENTION_HOURS);
        $ids = DB::table('oauth_login_provenance_attempts')->where('expires_at', '<=', $cutoff)
            ->orderBy('expires_at')->orderBy('id')->limit($limit)->pluck('id');

        return DB::table('oauth_login_provenance_attempts')->whereIn('id', $ids)->where('expires_at', '<=', $cutoff)->delete();
    }

    private function withAttempt(NativeOAuthLoginAttempt $reference, Closure $callback): array
    {
        return DB::transaction(function () use ($reference, $callback): array {
            $actor = $this->actors->acquire($reference->userId);
            $this->assertActor($actor);
            $observed = OAuthLoginProvenanceAttempt::query()->find($reference->id);
            $this->assertAttempt($observed, $reference, $actor);
            $namespace = $this->namespaces->capture($reference->method);
            if ($namespace === null || $namespace->provider !== $observed->namespace_provider
                || $namespace->revision !== $observed->namespace_revision || ! hash_equals($namespace->configKey, $observed->namespace_key)) {
                throw new NativeOAuthLoginException();
            }
            $this->namespaces->lock($namespace);
            $this->identities->lock($observed->identity_key);
            $provider = OAuthProvider::query()->whereKey($observed->oauth_provider_id)->lockForUpdate()->first();
            if ($provider === null || (int) $provider->user_id !== $actor->id
                || $provider->getRawOriginal('provider') !== $reference->method->getDatabaseProvider()
                || $provider->identity_key !== $observed->identity_key
                || $this->identities->key($provider->getRawOriginal('provider'), $this->identities->subject($provider->provider_user_id)) !== $observed->identity_key
                || $this->identities->sole($provider->getRawOriginal('provider'), $this->identities->subject($provider->provider_user_id))?->id !== $provider->id) {
                throw new NativeOAuthLoginException();
            }
            $attempt = OAuthLoginProvenanceAttempt::query()->whereKey($reference->id)->lockForUpdate()->first();
            $this->assertAttempt($attempt, $reference, $actor);
            if ($attempt->getAttributes() !== $observed->getAttributes() || $this->requiresMfa($actor) !== $attempt->mfa_required) {
                throw new NativeOAuthLoginException();
            }

            $result = $callback($actor, $provider, $attempt);
            if ($attempt->expires_at->lte(now())) {
                throw new NativeOAuthLoginException();
            }

            return $result;
        });
    }

    private function assertAttempt(?OAuthLoginProvenanceAttempt $attempt, NativeOAuthLoginAttempt $reference, User $actor): void
    {
        if ($attempt === null || $attempt->user_id !== $actor->id || $attempt->method !== $reference->method->value
            || $attempt->actor_security_revision !== $actor->security_revision || $attempt->consumed_at !== null
            || $attempt->expires_at->lte(now()) || ! AuthorizationRevision::valid($attempt->actor_security_revision)) {
            throw new NativeOAuthLoginException();
        }
    }

    private function requiresMfa(User $actor): bool
    {
        $rows = $actor->twoFactorAuth()->limit(2)->get(['id', 'enabled_at']);
        if ($rows->count() > 1) {
            throw new NativeOAuthLoginException('oauth_mfa_ambiguous');
        }
        $actor->unsetRelation('twoFactorAuth');

        return $rows->first()?->isEnabled() ?? false;
    }

    private function enrollAndConsume(User $actor, OAuthProvider $provider, OAuthLoginProvenanceAttempt $attempt): void
    {
        if (! $this->hasEnrollment($provider) || $provider->authentication_namespace_revision !== $attempt->namespace_revision
            || ! hash_equals($provider->authentication_namespace_key, $attempt->namespace_key)) {
            $this->advanceSecurityRevision($actor);
            $updated = DB::table('oauth_providers')->where('id', $provider->id)->where('user_id', $actor->id)->update([
                'authentication_binding_id' => (string) Str::uuid(),
                'authentication_namespace_revision' => $attempt->namespace_revision,
                'authentication_namespace_key' => $attempt->namespace_key,
                'authentication_enrolled_at' => now(),
            ]);
            if ($updated !== 1) {
                throw new NativeOAuthLoginException();
            }
        }
        $this->updateAttempt($attempt, ['consumed_at' => now()]);
    }

    private function hasEnrollment(OAuthProvider $provider): bool
    {
        $values = [$provider->authentication_binding_id, $provider->authentication_namespace_revision,
            $provider->authentication_namespace_key, $provider->authentication_enrolled_at];
        if (count(array_filter($values, fn ($value) => $value !== null)) === 0) {
            return false;
        }
        if (! is_string($provider->authentication_binding_id) || ! Str::isUuid($provider->authentication_binding_id)
            || ! AuthorizationRevision::valid($provider->authentication_namespace_revision)
            || ! is_string($provider->authentication_namespace_key) || ! preg_match('/^[a-f0-9]{64}$/D', $provider->authentication_namespace_key)
            || $provider->authentication_enrolled_at === null || $provider->identity_key === null) {
            throw new NativeOAuthLoginException();
        }

        return true;
    }

    private function advanceSecurityRevision(User $actor): void
    {
        // Factor verification may just have consumed a recovery code and advanced history.
        $current = $this->actors->acquire($actor->id);
        $next = AuthorizationRevision::next($current->security_revision);
        if (DB::table('users')->where('id', $actor->id)->where('security_revision', $current->security_revision)
            ->update(['security_revision' => $next]) !== 1) {
            throw new NativeOAuthLoginException();
        }
        $actor->security_revision = $next;
        $actor->syncOriginalAttribute('security_revision');
    }

    private function updateAttempt(OAuthLoginProvenanceAttempt $attempt, array $values): void
    {
        if (DB::table('oauth_login_provenance_attempts')->where('id', $attempt->id)->whereNull('consumed_at')
            ->where('expires_at', '>', now())->update($values) !== 1) {
            throw new NativeOAuthLoginException();
        }
    }

    private function assertActor(User $actor): void
    {
        if ($actor->is_blocked) {
            throw new HttpException(403, __('messages.middleware.account_blocked'));
        }
        if (! AuthorizationRevision::valid($actor->security_revision)) {
            throw new NativeOAuthLoginException();
        }
    }

    private function assertCompletionEntry(): void
    {
        if (DB::transactionLevel() !== 0) {
            throw new LogicException('Native OAuth token completion requires an outermost transaction.');
        }
    }
}
