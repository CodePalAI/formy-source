<?php

namespace App\Jobs\Auth;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Password;

/**
 * Sends a password reset link out of band.
 *
 * The point is not throughput, it is silence. `ForgotPasswordController` answers
 * every request identically, so the only remaining way to learn whether an
 * address is registered would be to time the response: looking the user up,
 * minting a token and handing an email to SMTP takes noticeably longer than
 * finding nothing. Moving the whole lookup off the request removes that signal —
 * the caller is answered before any of it happens, whoever they are.
 *
 * It also means a slow or broken mail provider can no longer hang the reset
 * form, which is the moment a locked-out user is least willing to wait.
 *
 * The address arrives already normalized (trimmed, lowercased) because the
 * broker compares it against a column Postgres matches case-sensitively.
 */
class SendPasswordResetLink implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 3;

    /** @var array<int, int> */
    public array $backoff = [10, 60];

    public function __construct(public string $email)
    {
    }

    public function handle(): void
    {
        $status = Password::broker()->sendResetLink([
            'email' => $this->email,
        ]);

        // Never surfaced to the caller, but an operator staring at "users say
        // the email never arrives" needs to be able to tell a missing account
        // from a refused SMTP handshake.
        if ($status !== Password::RESET_LINK_SENT) {
            Log::info('Password reset link not sent.', [
                'status' => $status,
                'email' => $this->email,
            ]);
        }
    }
}
