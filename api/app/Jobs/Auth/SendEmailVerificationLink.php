<?php

namespace App\Jobs\Auth;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Re-sends the verification email for an address, out of band.
 *
 * `POST /email/resend` is public and answers every caller the same way, so
 * whether the address has an account, and whether it is verified, must not
 * show in the response or in its timing. The lookup and the send happen here,
 * after the caller has been answered (see {@see SendPasswordResetLink}).
 *
 * At most five sends an hour reach one address, however many IPs ask, so the
 * endpoint cannot be used to flood an unverified person's inbox.
 */
class SendEmailVerificationLink implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public const PER_ADDRESS_PER_HOUR = 5;

    public int $tries = 3;

    /** @var array<int, int> */
    public array $backoff = [10, 60];

    public function __construct(public string $email, public string $source)
    {
    }

    public static function addressKey(string $email): string
    {
        return 'email-verification-resend:hour:email:' . hash('sha256', $email);
    }

    public function handle(): void
    {
        $user = User::where('email', $this->email)->first();
        if ($user === null || $user->hasVerifiedEmail()) {
            return;
        }

        $key = self::addressKey($this->email);
        if (RateLimiter::tooManyAttempts($key, self::PER_ADDRESS_PER_HOUR)) {
            return;
        }
        RateLimiter::hit($key, 3600);

        $user->sendEmailVerificationNotification($this->source);
    }
}
