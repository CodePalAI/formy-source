<?php

namespace App\Service\Mcp\Approvals;

use App\Models\User;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Support\Facades\Hash;
use SensitiveParameter;

final class FreshApprovalVerification
{
    public function verify(User $user, #[SensitiveParameter] ?string $password, #[SensitiveParameter] ?string $twoFactorCode): ?OperationFailure
    {
        if (! is_string($user->password) || $user->password === '' || $password === null
            || strlen($password) > 1024 || ! Hash::check($password, $user->password)) {
            return OperationFailure::ReauthenticationRequired;
        }
        $user->unsetRelation('twoFactorAuth');
        if ($user->hasTwoFactorEnabled()
            && ($twoFactorCode === null || ! preg_match('/\A(?:[0-9]{6}|[A-Za-z0-9]{8})\z/', $twoFactorCode)
                || ! $user->validateTwoFactorCode($twoFactorCode))) {
            return OperationFailure::ReauthenticationRequired;
        }

        return null;
    }
}
