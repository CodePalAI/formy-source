<?php

namespace App\Models\Traits;

use App\Models\User;
use App\Service\Auth\AuthorizationRevision;
use App\Service\Auth\UserAuthorizationLock;
use Closure;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Laragear\TwoFactor\Contracts\TwoFactorTotp;
use Laragear\TwoFactor\TwoFactorAuthentication;
use SensitiveParameter;

/** Serialize native security mutations even before the polymorphic MFA row exists. */
trait SerializesTwoFactorAuthentication
{
    use TwoFactorAuthentication {
        createTwoFactorAuth as private createTwoFactorAuthWithoutLock;
        enableTwoFactorAuth as private enableTwoFactorAuthWithoutLock;
        disableTwoFactorAuth as private disableTwoFactorAuthWithoutLock;
        confirmTwoFactorAuth as private confirmTwoFactorAuthWithoutLock;
        validateTwoFactorCode as private validateTwoFactorCodeWithoutLock;
        generateRecoveryCodes as private generateRecoveryCodesWithoutLock;
    }
    private int $twoFactorLockDepth = 0;

    public function createTwoFactorAuth(): TwoFactorTotp
    {
        return $this->withTwoFactorLock(fn () => $this->createTwoFactorAuthWithoutLock());
    }

    public function enableTwoFactorAuth(): void
    {
        $this->withTwoFactorLock(fn () => $this->enableTwoFactorAuthWithoutLock());
    }

    public function disableTwoFactorAuth(): void
    {
        $this->withTwoFactorLock(fn () => $this->disableTwoFactorAuthWithoutLock());
    }

    public function confirmTwoFactorAuth(#[SensitiveParameter] string $code): bool
    {
        return $this->withTwoFactorLock(fn () => $this->confirmTwoFactorAuthWithoutLock($code));
    }

    public function validateTwoFactorCode(#[SensitiveParameter] ?string $code = null, bool $useRecoveryCodes = true): bool
    {
        return $this->withTwoFactorLock(fn () => $this->validateTwoFactorCodeWithoutLock($code, $useRecoveryCodes));
    }

    public function generateRecoveryCodes(): Collection
    {
        return $this->withTwoFactorLock(fn () => $this->generateRecoveryCodesWithoutLock());
    }

    private function withTwoFactorLock(Closure $callback): mixed
    {
        if ($this->twoFactorLockDepth > 0) {
            return $callback();
        }
        $id = $this->getKey();
        if (! $this->exists || ! is_int($id) || $id < 1) {
            throw (new ModelNotFoundException())->setModel(User::class);
        }

        return DB::transaction(function () use ($id, $callback): mixed {
            $current = app(UserAuthorizationLock::class)->acquire($id);
            $this->unsetRelation('twoFactorAuth');
            $before = $this->twoFactorSecurityState();
            $this->twoFactorLockDepth++;
            try {
                $result = $callback();
                $after = $this->twoFactorSecurityState();
                if ($before !== $after) {
                    $revision = AuthorizationRevision::next($current->security_revision);
                    User::whereKey($id)->update(['security_revision' => $revision]);
                    $this->security_revision = $revision;
                    $this->syncOriginalAttribute('security_revision');
                }

                return $result;
            } finally {
                $this->twoFactorLockDepth--;
            }
        });
    }

    private function twoFactorSecurityState(): array
    {
        $model = $this->twoFactorAuth;

        return [
            'exists' => $model->exists,
            'id' => $model->getKey(),
            'shared_secret' => $model->getRawOriginal('shared_secret'),
            'enabled_at' => $model->getRawOriginal('enabled_at'),
            'recovery_codes_generated_at' => $model->getRawOriginal('recovery_codes_generated_at'),
            'recovery_codes' => $model->recovery_codes?->map(fn (array $code) => $code['code'] ?? null)->all(),
        ];
    }
}
