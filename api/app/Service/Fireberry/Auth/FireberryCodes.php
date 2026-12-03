<?php

namespace App\Service\Fireberry\Auth;

use App\Mail\Fireberry\FireberryConnectCodeMail;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use SensitiveParameter;

/**
 * The six digits that prove a Fireberry user owns their CRM email.
 *
 * The same properties as {@see \App\Service\Auth\EmailVerificationCodeService},
 * keyed by address because nobody is signed in yet: only an HMAC of the code
 * is kept; the expiry is pinned at issue; a per-code attempt counter and a
 * cumulative failure ceiling stop a 6-digit code being walked; a cooldown per
 * address stops this being used to bomb an inbox; cache keys hash the address.
 */
final class FireberryCodes
{
    public const REASON_COOLDOWN = 'cooldown';
    public const REASON_EXPIRED = 'expired';
    public const REASON_INVALID = 'invalid';
    public const REASON_TOO_MANY_ATTEMPTS = 'too_many_attempts';

    public static function make(): self
    {
        return new self();
    }

    /**
     * Issue a code for an attempt and mail it.
     *
     * @return array{expires_in:int, resend_after:int}
     *
     * @throws FireberryCodeException
     */
    public function send(string $attemptId, string $email, ?string $name): array
    {
        $cooldown = (int) config('fireberry.code.resend_cooldown_seconds', 30);

        if ($cooldown > 0 && ! Cache::add($this->key('cooldown', $email), true, $cooldown)) {
            throw new FireberryCodeException(self::REASON_COOLDOWN, retryAfter: $cooldown);
        }

        $code = $this->generate();
        $ttl = (int) config('fireberry.code.ttl_seconds', 900);

        Cache::put($this->key('code', $email), [
            'attempt' => $attemptId,
            'code_hash' => $this->hash($code),
            'expires_at' => now()->addSeconds($ttl)->toIso8601String(),
        ], $ttl);
        Cache::put($this->key('attempts', $email), 0, $ttl);

        Mail::to($email)->send(new FireberryConnectCodeMail(
            name: $name,
            code: $code,
            ttlMinutes: (int) ceil($ttl / 60),
        ));

        return ['expires_in' => $ttl, 'resend_after' => $cooldown];
    }

    /**
     * @throws FireberryCodeException on a wrong, stale, foreign or exhausted code
     */
    public function confirm(string $attemptId, string $email, #[SensitiveParameter] string $code): void
    {
        $entry = Cache::get($this->key('code', $email));

        if (! is_array($entry) || ($entry['attempt'] ?? null) !== $attemptId || ! isset($entry['code_hash'])) {
            throw new FireberryCodeException(self::REASON_EXPIRED);
        }

        if (now()->greaterThanOrEqualTo(\Carbon\Carbon::parse((string) $entry['expires_at']))) {
            $this->forget($email);
            throw new FireberryCodeException(self::REASON_EXPIRED);
        }

        $maxAttempts = (int) config('fireberry.code.max_attempts', 5);
        $maxFailures = (int) config('fireberry.code.max_failures', 20);

        if ((int) Cache::get($this->key('attempts', $email), 0) >= $maxAttempts
            || (int) Cache::get($this->key('failures', $email), 0) >= $maxFailures) {
            $this->forget($email);
            throw new FireberryCodeException(self::REASON_TOO_MANY_ATTEMPTS);
        }

        $normalized = preg_replace('/\D/', '', $code) ?? '';

        if (! hash_equals((string) $entry['code_hash'], $this->hash($normalized))) {
            $attempts = (int) Cache::increment($this->key('attempts', $email));
            $failuresKey = $this->key('failures', $email);
            if (! Cache::add($failuresKey, 1, (int) config('fireberry.code.failure_window_seconds', 3600))) {
                Cache::increment($failuresKey);
            }

            throw new FireberryCodeException(self::REASON_INVALID, attemptsLeft: max(0, $maxAttempts - $attempts));
        }

        $this->forget($email);
        Cache::forget($this->key('cooldown', $email));
    }

    private function forget(string $email): void
    {
        Cache::forget($this->key('code', $email));
        Cache::forget($this->key('attempts', $email));
    }

    private function generate(): string
    {
        $length = max(6, (int) config('fireberry.code.length', 6));

        return str_pad((string) random_int(0, (10 ** $length) - 1), $length, '0', STR_PAD_LEFT);
    }

    private function hash(string $code): string
    {
        return hash_hmac('sha256', 'fireberry-code:' . $code, (string) config('app.key'));
    }

    private function key(string $kind, string $email): string
    {
        return 'fireberry_code_' . $kind . ':' . hash('sha256', strtolower(trim($email)));
    }
}
