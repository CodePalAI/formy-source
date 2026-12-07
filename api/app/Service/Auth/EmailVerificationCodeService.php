<?php

namespace App\Service\Auth;

use App\Mail\EmailVerificationCodeMail;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;

/**
 * A short numeric code that verifies a user's own email address.
 *
 * Formy already verifies by signed link, and the link is still the primary
 * path — it arrives with registration and works from any device. This exists
 * for the one moment the link is the wrong shape: the author has just pressed
 * Publish, they are looking at Formy, and the link asks them to leave, find a
 * mail client, and come back. That round trip is where first forms were lost.
 * A code they can read and retype keeps them on the page they are already on.
 *
 * The two paths are equivalent and interchangeable — both end at
 * {@see EmailVerificationService::verify()} — so a user who gives up on the
 * code and clicks the link half an hour later is simply verified, and the
 * modal notices.
 *
 * Security properties are deliberately copied from
 * {@see \App\Services\Signature\SignerIdentityVerifier}, which solves the same
 * problem for signers:
 *
 *  - the code is never stored, only an HMAC digest, compared in constant time;
 *  - a wrong-guess counter invalidates the code, so a 6-digit number cannot be
 *    walked;
 *  - the expiry is pinned at issue rather than left to the cache TTL, because
 *    recording an attempt rewrites the entry and would otherwise extend the
 *    window a guesser has;
 *  - a resend cooldown rate-limits issuance per user, on top of the per-IP
 *    route throttle, so this cannot be used to bomb an inbox;
 *  - cache keys hash the address, so the cache never holds a raw email.
 */
class EmailVerificationCodeService
{
    public const REASON_COOLDOWN = 'cooldown';
    public const REASON_EXPIRED = 'expired';
    public const REASON_INVALID = 'invalid';
    public const REASON_TOO_MANY_ATTEMPTS = 'too_many_attempts';

    /** A live code with less time than this left is replaced rather than kept. */
    private const KEEP_LIVE_MIN_SECONDS = 300;

    /**
     * Issue a code and mail it.
     *
     * @return array{expires_in:int}
     *
     * @throws EmailVerificationCodeException when asked again too soon
     */
    public function requestCode(User $user, bool $keepLiveCode = false): array
    {
        // The publish gate opens with this. A code mailed with the welcome
        // email is valid for a day, and replacing it there would leave the
        // author holding an email whose code no longer works. So a live code is kept,
        // and the author is told to look for the one already sent; the gate's
        // own "send a new code" button asks without this flag.
        if ($keepLiveCode) {
            $entry = Cache::get($this->codeKey($user));
            $remaining = is_array($entry) ? $this->secondsRemaining($entry) : 0;

            if ($remaining >= self::KEEP_LIVE_MIN_SECONDS) {
                return ['expires_in' => $remaining, 'reused' => true];
            }
        }

        $cooldownSeconds = (int) config('formy.email_verification_code.resend_cooldown_seconds', 30);
        $cooldownKey = $this->cooldownKey($user);

        // `add` is set-if-absent and returns whether it won, which makes the
        // cooldown a single atomic claim. A `get` then `put` is a read-then-
        // write: two overlapping requests both pass the guard, both send mail,
        // and the second overwrites the first code — leaving the author holding
        // two emails of which only the newer works, and burning an attempt when
        // they type the older one.
        if ($cooldownSeconds > 0 && ! Cache::add($cooldownKey, true, $cooldownSeconds)) {
            throw new EmailVerificationCodeException(self::REASON_COOLDOWN, retryAfter: $cooldownSeconds);
        }

        $ttlSeconds = (int) config('formy.email_verification_code.ttl_seconds', 900);
        $code = $this->issueCode($user, $ttlSeconds);

        Mail::to($user)->send(new EmailVerificationCodeMail(
            owner: $user,
            code: $code,
            ttlMinutes: (int) ceil($ttlSeconds / 60),
        ));

        return ['expires_in' => $ttlSeconds];
    }

    /**
     * Issue a code for the verification email ({@see \App\Notifications\VerifyEmail}),
     * which carries it beside its link. Every verification email then speaks
     * of the same six digits the app asks for, and the welcome email's code
     * can be typed whenever the author first publishes. It lives as long as
     * that email's link does.
     */
    public function issueMailCode(User $user): string
    {
        return $this->issueCode($user, self::mailTtlSeconds());
    }

    public static function mailTtlSeconds(): int
    {
        return max(60, (int) config('formy.email_verification_code.mail_ttl_seconds', 86400));
    }

    private function issueCode(User $user, int $ttlSeconds): string
    {
        $code = $this->generateCode();

        // Written once and never rewritten. Recording an attempt used to
        // re-`put` this entry, which meant the deadline had to be carried
        // inside the value or a wrong guess would take a fresh cache TTL and
        // extend the guesser's own window. Counting in a separate key removes
        // that hazard by construction — this row is immutable for its lifetime.
        Cache::put($this->codeKey($user), [
            'code_hash' => $this->hashCode($code),
            'expires_at' => now()->addSeconds($ttlSeconds)->toIso8601String(),
        ], $ttlSeconds);

        // Deliberately NOT reset here. Per-code attempts start fresh, but the
        // cumulative counter below survives re-issue: otherwise asking for a
        // new code would clear the lockout, and "request, guess five times,
        // repeat" would be unbounded.
        Cache::put($this->attemptsKey($user), 0, $ttlSeconds);

        return $code;
    }

    /**
     * Confirm a code and verify the address.
     *
     * @throws EmailVerificationCodeException on a wrong, stale or exhausted code
     * @throws EmailChangedDuringVerificationException when the address changed before the write
     */
    public function confirmCode(User $user, string $code): void
    {
        // The code is keyed on this address, so this is the address it proves.
        $provenEmail = (string) $user->email;
        $codeKey = $this->codeKey($user);
        $entry = Cache::get($codeKey);

        if (! is_array($entry) || ! isset($entry['code_hash'])) {
            throw new EmailVerificationCodeException(self::REASON_EXPIRED);
        }

        if ($this->secondsRemaining($entry) <= 0) {
            $this->forgetCode($user);
            throw new EmailVerificationCodeException(self::REASON_EXPIRED);
        }

        $maxAttempts = (int) config('formy.email_verification_code.max_attempts', 5);
        $maxFailures = (int) config('formy.email_verification_code.max_failures', 20);

        if ((int) Cache::get($this->attemptsKey($user), 0) >= $maxAttempts
            || (int) Cache::get($this->failuresKey($user), 0) >= $maxFailures) {
            $this->forgetCode($user);
            throw new EmailVerificationCodeException(self::REASON_TOO_MANY_ATTEMPTS);
        }

        if (! hash_equals((string) $entry['code_hash'], $this->hashCode(trim($code)))) {
            // `increment` so concurrent guesses cannot each read the same
            // pre-burst value and collapse into a single recorded failure. On
            // the Redis store used in production this is atomic; the file store
            // used in local dev is best-effort, which is acceptable there.
            $attempts = (int) Cache::increment($this->attemptsKey($user));
            $this->recordFailure($user);

            throw new EmailVerificationCodeException(
                self::REASON_INVALID,
                attemptsLeft: max(0, $maxAttempts - $attempts),
            );
        }

        // Single use.
        $this->forgetCode($user);
        Cache::forget($this->cooldownKey($user));

        app(EmailVerificationService::class)->verify($user, $provenEmail);
    }

    /**
     * Cumulative wrong guesses for this identity, across however many codes.
     *
     * Survives re-issue on purpose — it is the ceiling that makes "ask for a
     * fresh code to clear the counter" pointless.
     */
    private function recordFailure(User $user): void
    {
        $key = $this->failuresKey($user);
        $window = (int) config('formy.email_verification_code.failure_window_seconds', 3600);

        // `add` first so the key exists with a TTL; `increment` on a missing
        // key would create it without one and lock the account out forever.
        if (! Cache::add($key, 1, $window)) {
            Cache::increment($key);
        }
    }

    private function forgetCode(User $user): void
    {
        Cache::forget($this->codeKey($user));
        Cache::forget($this->attemptsKey($user));
    }

    /** @param array<string,mixed> $entry */
    private function secondsRemaining(array $entry): int
    {
        $expiresAt = $entry['expires_at'] ?? null;

        if (! is_string($expiresAt)) {
            return 0;
        }

        return (int) floor(now()->diffInSeconds(\Carbon\Carbon::parse($expiresAt), false));
    }

    private function generateCode(): string
    {
        $length = max(4, (int) config('formy.email_verification_code.length', 6));

        return str_pad((string) random_int(0, (10 ** $length) - 1), $length, '0', STR_PAD_LEFT);
    }

    private function hashCode(string $code): string
    {
        return hash_hmac('sha256', $code, (string) config('app.key'));
    }

    private function codeKey(User $user): string
    {
        return 'email_verification_code:' . hash('sha256', (string) $user->email);
    }

    private function attemptsKey(User $user): string
    {
        return 'email_verification_code_attempts:' . hash('sha256', (string) $user->email);
    }

    private function failuresKey(User $user): string
    {
        return 'email_verification_code_failures:' . hash('sha256', (string) $user->email);
    }

    private function cooldownKey(User $user): string
    {
        return 'email_verification_code_cooldown:' . hash('sha256', (string) $user->email);
    }
}
