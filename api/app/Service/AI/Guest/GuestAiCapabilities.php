<?php

namespace App\Service\AI\Guest;

use App\Models\Forms\AI\AiGuestSession;

/**
 * The token a guest reads their conversion with.
 *
 * 256 random bits, handed out once, in the response to the upload; only its
 * SHA-256 is stored. It opens one completion, from a request header only - a
 * token in a URL ends up in access logs, browser history and Referer headers.
 * The token is the whole of the guest's access: no IP, no cookie, no account.
 */
final class GuestAiCapabilities
{
    public const HEADER = 'X-Formy-Guest-Capability';

    private const PREFIX = 'fgc_';

    /**
     * @return array{token: string, hash: string}
     */
    public static function issue(): array
    {
        $token = self::PREFIX . rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');

        return ['token' => $token, 'hash' => self::hash($token)];
    }

    public static function hash(string $token): string
    {
        return hash('sha256', $token);
    }

    public static function wellFormed(mixed $token): bool
    {
        return is_string($token) && preg_match('/^fgc_[A-Za-z0-9_-]{43}$/D', $token) === 1;
    }

    /**
     * The session a token opens, or null. A malformed token is refused before
     * it reaches the database.
     */
    public function find(mixed $token): ?AiGuestSession
    {
        if (! self::wellFormed($token)) {
            return null;
        }

        return AiGuestSession::query()
            ->with('completion')
            ->where('token_hash', self::hash($token))
            ->first();
    }
}
