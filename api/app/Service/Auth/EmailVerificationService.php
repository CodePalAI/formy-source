<?php

namespace App\Service\Auth;

use App\Models\User;
use Illuminate\Auth\Events\Verified;
use Illuminate\Support\Facades\DB;

class EmailVerificationService
{
    /**
     * Mark the address the caller proved as verified.
     *
     * `$provenEmail` is the address the link, the code or the admin console
     * proved. It is compared with the account's address under the user lock,
     * so an email change that lands between the proof and this write is
     * refused rather than verified.
     *
     * @return bool true when this call verified the address, false when it already was
     *
     * @throws EmailChangedDuringVerificationException when the account's address is no longer the proven one
     */
    public function verify(User $user, string $provenEmail): bool
    {
        $changed = DB::transaction(function () use ($user, $provenEmail): bool {
            $current = app(UserAuthorizationLock::class)->acquire($user->id);
            if (! hash_equals((string) $current->email, $provenEmail)) {
                throw new EmailChangedDuringVerificationException();
            }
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
