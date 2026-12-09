<?php

namespace App\Service\Morning\Partner;

use App\Mail\MorningEmailOwnershipCodeMail;
use App\Models\Morning\MorningPartnerConnectionAttempt;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Morning\MorningTelemetry;
use Carbon\Carbon;
use Illuminate\Support\Facades\Mail;
use Illuminate\Cache\RateLimiter;
use Illuminate\Contracts\Cache\Repository;

/**
 * Proves the person connecting owns the Morning email before Formy asks
 * Morning to send it an approval.
 *
 * Approving Morning's email is all it takes to connect, and nothing in that
 * email says which Formy account asked. Without this, anyone could open a
 * Formy workspace, type someone else's Morning address, and wait for a
 * confused approval that lets them issue tax documents into that business's
 * books. So Formy calls Morning straight away only for the requester's own
 * login email, and only once Formy has verified it; any other address first
 * gets a six-digit code from Formy, and the requester must type it back.
 *
 * The code follows {@see \App\Service\Auth\EmailVerificationCodeService}:
 * only an HMAC digest is stored and compared in constant time, the expiry is
 * pinned at issue, wrong guesses are counted per code and cumulatively, a
 * cooldown claims each send atomically, and cache keys hash the address. On
 * top of that, sends are limited per requester, per workspace and per target
 * address across every Formy account, so this cannot flood anyone's inbox.
 */
class MorningEmailOwnership
{
    /**
     * Whether `$email` must be proven before Formy may ask Morning about it.
     */
    public function requiresProof(User $user, Workspace $workspace, string $email): bool
    {
        $email = MorningPartnerConnectionAttempt::normalizeEmail($email);

        if ($this->isOwnVerifiedEmail($user, $email)) {
            return false;
        }

        return !$this->cache()->has($this->proofKey($user, $workspace, $email));
    }

    /**
     * Issue a code for `$email` and mail it there.
     *
     * @return array{expires_in: int, resend_in: int}
     *
     * @throws MorningEmailOwnershipException when asked again too soon or too often
     */
    public function sendCode(User $user, Workspace $workspace, string $email): array
    {
        $email = MorningPartnerConnectionAttempt::normalizeEmail($email);
        $config = (array) config('morning.partner.email_proof', []);
        $cooldown = (int) ($config['resend_cooldown_seconds'] ?? 30);

        $limits = [
            'user:' . $user->id => [(int) ($config['sends_per_hour_per_user'] ?? 6), 3600],
            'workspace:' . $workspace->id => [(int) ($config['sends_per_hour_per_workspace'] ?? 12), 3600],
            'email-hour:' . $this->hash($email) => [(int) ($config['sends_per_hour_per_email'] ?? 4), 3600],
            'email-day:' . $this->hash($email) => [(int) ($config['sends_per_day_per_email'] ?? 10), 86400],
        ];

        // `add` is set-if-absent: one atomic claim per window, so two
        // overlapping clicks cannot both send and leave two live codes.
        if ($cooldown > 0 && !$this->cache()->add($this->cooldownKey($user, $workspace, $email), true, $cooldown)) {
            throw new MorningEmailOwnershipException(MorningEmailOwnershipException::COOLDOWN, retryAfter: $cooldown);
        }

        // Counted before checked: each send takes its slot first, so
        // requests racing each other cannot all see the old count and slip
        // past a limit together.
        foreach ($limits as $key => [$max, $window]) {
            if ($this->limiter()->hit($this->limiterKey($key), $window) > $max) {
                $this->telemetry()->record(MorningTelemetry::PARTNER_EMAIL_CODE_THROTTLED, [
                    'workspace_id' => $workspace->id,
                    'user_id' => $user->id,
                    'limit' => strtok($key, ':'),
                ]);

                throw new MorningEmailOwnershipException(
                    MorningEmailOwnershipException::THROTTLED,
                    retryAfter: $this->limiter()->availableIn($this->limiterKey($key)),
                );
            }
        }

        $code = $this->generateCode((int) ($config['length'] ?? 6));
        $ttl = (int) ($config['ttl_seconds'] ?? 600);

        // Written once, never rewritten: attempts count in their own key, so
        // a wrong guess cannot refresh the deadline.
        $this->cache()->put($this->codeKey($user, $workspace, $email), [
            'code_hash' => $this->hashCode($code),
            'expires_at' => now()->addSeconds($ttl)->toIso8601String(),
        ], $ttl);
        $this->cache()->put($this->attemptsKey($user, $workspace, $email), 0, $ttl);
        // Lets the connect screen come back to the code step after a reload.
        $this->cache()->put($this->outstandingKey($user, $workspace), [
            'email' => $email,
            'expires_at' => now()->addSeconds($ttl)->toIso8601String(),
        ], $ttl);

        Mail::to($email)->send(new MorningEmailOwnershipCodeMail(
            code: $code,
            ttlMinutes: (int) ceil($ttl / 60),
            requesterName: (string) ($user->name ?: $user->email),
            workspaceName: (string) $workspace->name,
        ));

        $this->telemetry()->record(MorningTelemetry::PARTNER_EMAIL_CODE_SENT, [
            'workspace_id' => $workspace->id,
            'user_id' => $user->id,
        ]);

        return ['expires_in' => $ttl, 'resend_in' => $cooldown];
    }

    /**
     * Accept the code for `$email`, which then stays proven for this
     * requester and workspace for a while.
     *
     * @throws MorningEmailOwnershipException on a wrong, stale or exhausted code
     */
    public function confirm(User $user, Workspace $workspace, string $email, string $code): void
    {
        $email = MorningPartnerConnectionAttempt::normalizeEmail($email);
        $config = (array) config('morning.partner.email_proof', []);
        $entry = $this->cache()->get($this->codeKey($user, $workspace, $email));

        if (!is_array($entry) || !isset($entry['code_hash'])) {
            throw new MorningEmailOwnershipException(MorningEmailOwnershipException::EXPIRED);
        }

        $expiresAt = is_string($entry['expires_at'] ?? null) ? Carbon::parse($entry['expires_at']) : null;
        if ($expiresAt === null || $expiresAt->isPast()) {
            $this->forgetCode($user, $workspace, $email);

            throw new MorningEmailOwnershipException(MorningEmailOwnershipException::EXPIRED);
        }

        $maxAttempts = (int) ($config['max_attempts'] ?? 5);
        $maxFailures = (int) ($config['max_failures'] ?? 20);

        // Counted before the comparison, and atomically (Redis in
        // production): parallel guesses each take their own number, so a
        // burst cannot try more than the limit against one code.
        $attempts = (int) $this->cache()->increment($this->attemptsKey($user, $workspace, $email));

        if ($attempts > $maxAttempts || (int) $this->cache()->get($this->failuresKey($user), 0) >= $maxFailures) {
            $this->forgetCode($user, $workspace, $email);

            throw new MorningEmailOwnershipException(MorningEmailOwnershipException::LOCKED);
        }

        $digits = preg_replace('/\D/', '', $code) ?? '';

        if (!hash_equals((string) $entry['code_hash'], $this->hashCode($digits))) {
            $this->recordFailure($user, (int) ($config['failure_window_seconds'] ?? 86400));

            $this->telemetry()->record(MorningTelemetry::PARTNER_EMAIL_CODE_REJECTED, [
                'workspace_id' => $workspace->id,
                'user_id' => $user->id,
                'attempt' => $attempts,
            ]);

            throw new MorningEmailOwnershipException(
                MorningEmailOwnershipException::INVALID,
                attemptsLeft: max(0, $maxAttempts - $attempts),
            );
        }

        // Single use.
        $this->forgetCode($user, $workspace, $email);
        $this->cache()->forget($this->cooldownKey($user, $workspace, $email));
        $this->cache()->forget($this->outstandingKey($user, $workspace));

        $this->remember($user, $workspace, $email);
    }

    /**
     * The code this requester is waiting on in this workspace, if any: the
     * address it went to and seconds left. Only ever their own request.
     *
     * @return array{email: string, expires_in: int}|null
     */
    public function outstanding(User $user, Workspace $workspace): ?array
    {
        $entry = $this->cache()->get($this->outstandingKey($user, $workspace));

        if (!is_array($entry) || !is_string($entry['email'] ?? null) || !is_string($entry['expires_at'] ?? null)) {
            return null;
        }

        $left = (int) now()->diffInSeconds(Carbon::parse($entry['expires_at']), false);

        return $left > 0 ? ['email' => $entry['email'], 'expires_in' => $left] : null;
    }

    /**
     * Record that `$email` is proven for this requester and workspace, so
     * cancelling and asking again soon after needs no new code.
     */
    public function remember(User $user, Workspace $workspace, string $email): void
    {
        $this->cache()->put(
            $this->proofKey($user, $workspace, MorningPartnerConnectionAttempt::normalizeEmail($email)),
            now()->toIso8601String(),
            now()->addHours((int) config('morning.partner.email_proof.proof_ttl_hours', 24)),
        );
    }

    /**
     * The requester's own login email, and only once Formy has verified it
     * (by link, by code, or by an OAuth provider that vouched for it).
     */
    public function isOwnVerifiedEmail(User $user, string $email): bool
    {
        return $user->email_verified_at !== null
            && hash_equals(MorningPartnerConnectionAttempt::normalizeEmail((string) $user->email), $email);
    }

    private function recordFailure(User $user, int $window): void
    {
        $key = $this->failuresKey($user);

        // `add` first so the key has a TTL; `increment` on a missing key
        // would create one without and lock the account out for good.
        if (!$this->cache()->add($key, 1, $window)) {
            $this->cache()->increment($key);
        }
    }

    private function forgetCode(User $user, Workspace $workspace, string $email): void
    {
        $this->cache()->forget($this->codeKey($user, $workspace, $email));
        $this->cache()->forget($this->attemptsKey($user, $workspace, $email));
    }

    private function generateCode(int $length): string
    {
        $length = max(4, $length);

        return str_pad((string) random_int(0, (10 ** $length) - 1), $length, '0', STR_PAD_LEFT);
    }

    private function hashCode(string $code): string
    {
        return hash_hmac('sha256', $code, 'morning-email-proof|' . (string) config('app.key'));
    }

    private function hash(string $email): string
    {
        return hash('sha256', $email);
    }

    private function scope(User $user, Workspace $workspace, string $email): string
    {
        return $workspace->id . ':' . $user->id . ':' . $this->hash($email);
    }

    private function codeKey(User $user, Workspace $workspace, string $email): string
    {
        return 'morning:email-proof:code:' . $this->scope($user, $workspace, $email);
    }

    private function attemptsKey(User $user, Workspace $workspace, string $email): string
    {
        return 'morning:email-proof:attempts:' . $this->scope($user, $workspace, $email);
    }

    private function cooldownKey(User $user, Workspace $workspace, string $email): string
    {
        return 'morning:email-proof:cooldown:' . $this->scope($user, $workspace, $email);
    }

    private function proofKey(User $user, Workspace $workspace, string $email): string
    {
        return 'morning:email-proof:proven:' . $this->scope($user, $workspace, $email);
    }

    private function outstandingKey(User $user, Workspace $workspace): string
    {
        return 'morning:email-proof:outstanding:' . $workspace->id . ':' . $user->id;
    }

    private function failuresKey(User $user): string
    {
        return 'morning:email-proof:failures:' . $user->id;
    }

    private function limiterKey(string $key): string
    {
        return 'morning-email-proof:' . $key;
    }

    private function cache(): Repository
    {
        return MorningDurableCache::store();
    }

    private function limiter(): RateLimiter
    {
        return MorningDurableCache::rateLimiter();
    }

    private function telemetry(): MorningTelemetry
    {
        return app(MorningTelemetry::class);
    }
}
