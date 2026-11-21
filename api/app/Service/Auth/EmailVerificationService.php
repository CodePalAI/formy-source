<?php

namespace App\Service\Auth;

use App\Models\User;
use Illuminate\Auth\Events\Verified;
use Illuminate\Support\Facades\DB;

class EmailVerificationService
{
    public function verify(User $user): bool
    {
        $changed = DB::transaction(function () use ($user): bool {
            $current = app(UserAuthorizationLock::class)->acquire($user->id);
            if ($current->email_verified_at !== null) {
                return false;
            }

            return $current->forceFill(['email_verified_at' => now()])->save();
        });

        $user->refresh();

        if ($changed) {
            event(new Verified($user));
        }

        return $changed;
    }
}
