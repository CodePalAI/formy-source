<?php

namespace App\Service\Fireberry\Auth;

use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryRefreshToken;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use SensitiveParameter;
use Symfony\Component\HttpFoundation\Cookie;

/**
 * The long-lived half of a Fireberry session.
 *
 * Fireberry serves each component from its own origin, so the components
 * cannot share storage. They can share one cookie on Formy's domain when it
 * is partitioned (CHIPS): the partition key is the top-level site, which is
 * Fireberry for all three, and nothing outside Fireberry ever sends it.
 *
 * The cookie holds an opaque token; only its SHA-256 is stored. Every use
 * rotates it. Presenting a token that was already rotated means two parties
 * hold the same credential, so the whole family is revoked and both must
 * sign in again — the standard reuse-detection rule.
 */
final class FireberryRefreshTokens
{
    /** Seconds a just-rotated token still answers, for components refreshing together. */
    public const REUSE_GRACE_SECONDS = 30;

    public static function make(): self
    {
        return new self();
    }

    public static function cookieName(): string
    {
        return (string) config('fireberry.refresh.cookie', '__Host-formy_fb_rt');
    }

    /** @return array{token: string, cookie: Cookie} */
    public function issue(FireberryIdentity $identity, ?string $familyId = null): array
    {
        $token = Str::random(64);

        FireberryRefreshToken::query()->create([
            'fireberry_identity_id' => $identity->id,
            'family_id' => $familyId ?? (string) Str::uuid(),
            'token_hash' => FireberryRefreshToken::hashToken($token),
            'expires_at' => now()->addDays($this->ttlDays()),
        ]);

        return ['token' => $token, 'cookie' => $this->cookie($token)];
    }

    /**
     * Trade a refresh token for its identity and a fresh token in the same
     * family, or null when it is unknown, expired, revoked or reused.
     *
     * @return array{identity: FireberryIdentity, token: string, cookie: Cookie}|null
     */
    /**
     * Whose session a presented token belongs to, without using it up. A
     * component checks this before rotating, so a different Fireberry user
     * on the same browser never consumes (or inherits) someone else's
     * session.
     */
    public function owner(#[SensitiveParameter] ?string $token): ?FireberryIdentity
    {
        if (! is_string($token) || strlen($token) !== 64 || preg_match('/[^A-Za-z0-9]/', $token) === 1) {
            return null;
        }

        $row = FireberryRefreshToken::query()
            ->where('token_hash', FireberryRefreshToken::hashToken($token))
            ->whereNull('revoked_at')
            ->where('expires_at', '>', now())
            ->first();

        return $row === null ? null : FireberryIdentity::query()->with('connection')->find($row->fireberry_identity_id);
    }

    public function rotate(#[SensitiveParameter] ?string $token): ?array
    {
        if (! is_string($token) || strlen($token) !== 64 || preg_match('/[^A-Za-z0-9]/', $token) === 1) {
            return null;
        }

        return DB::transaction(function () use ($token) {
            /** @var FireberryRefreshToken|null $row */
            $row = FireberryRefreshToken::query()
                ->where('token_hash', FireberryRefreshToken::hashToken($token))
                ->lockForUpdate()
                ->first();

            if ($row === null || $row->revoked_at !== null || $row->expires_at->isPast()) {
                return null;
            }

            if ($row->rotated_at !== null) {
                // The three components share this cookie and may refresh at
                // the same moment (a record page and the Formy page loading
                // together). A token presented again within the grace window
                // is that race, not theft: answer it with a sibling token.
                // After the window, a second use is reuse — revoke the family.
                if ($row->rotated_at->diffInSeconds(now()) > self::REUSE_GRACE_SECONDS) {
                    $this->revokeFamily($row->family_id);
                    Log::warning('fireberry.refresh.reuse_detected', ['identity_id' => $row->fireberry_identity_id]);

                    return null;
                }
            }

            $identity = FireberryIdentity::query()->with('connection')->find($row->fireberry_identity_id);

            if ($identity === null || $identity->status === FireberryIdentity::STATUS_REVOKED) {
                return null;
            }

            if ($row->rotated_at === null) {
                $row->forceFill(['rotated_at' => now()]);
            }
            $row->forceFill(['last_used_at' => now()])->save();
            $issued = $this->issue($identity, $row->family_id);

            return ['identity' => $identity, 'token' => $issued['token'], 'cookie' => $issued['cookie']];
        });
    }

    public function revokeFamily(string $familyId): void
    {
        FireberryRefreshToken::query()->where('family_id', $familyId)->whereNull('revoked_at')
            ->update(['revoked_at' => now()]);
    }

    public function revokeIdentity(FireberryIdentity $identity): void
    {
        FireberryRefreshToken::query()->where('fireberry_identity_id', $identity->id)->whereNull('revoked_at')
            ->update(['revoked_at' => now()]);
    }

    public function revokePresented(#[SensitiveParameter] ?string $token): void
    {
        if (! is_string($token) || $token === '') {
            return;
        }

        $row = FireberryRefreshToken::query()->where('token_hash', FireberryRefreshToken::hashToken($token))->first();

        if ($row !== null) {
            $this->revokeFamily($row->family_id);
        }
    }

    /**
     * `__Host-` prefix: Secure, Path=/ and no Domain, so no other host can
     * set or shadow it. SameSite=None because the component calls Formy from
     * Fireberry's site; Partitioned so it lives only in Fireberry's partition.
     */
    public function cookie(?string $token, bool $forget = false): Cookie
    {
        return Cookie::create(
            name: self::cookieName(),
            value: $forget ? '' : $token,
            expire: $forget ? 1 : now()->addDays($this->ttlDays()),
            path: '/',
            domain: null,
            secure: true,
            httpOnly: true,
            raw: true,
            sameSite: Cookie::SAMESITE_NONE,
            partitioned: true,
        );
    }

    public function forgetCookie(): Cookie
    {
        return $this->cookie(null, true);
    }

    private function ttlDays(): int
    {
        return max(1, (int) config('fireberry.refresh.ttl_days', 30));
    }
}
