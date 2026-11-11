<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Models\AnnualReport\AnnualReportRequest;
use Illuminate\Support\Str;

/**
 * The short-lived credential a signer's browser holds after entering the code
 * (rules 2.2.3 and 2.3.1): the link alone opens nothing.
 *
 * `<base64url(json)>.<base64url(hmac)>`, bound to the request, to the current
 * link (a resend issues a new link and so ends every session opened with the
 * old one), to the identity methods that were satisfied and to a random
 * session id that a read confirmation is recorded against. The browser keeps
 * it in session storage only, so a new browser session needs a new code.
 */
final class AnnualReportAccessToken
{
    public const KIND = 'annual_report_access';

    /**
     * @param  list<string>  $methods  e.g. ['email_otp'], ['passcode'], ['sms_otp', 'passcode']
     * @return array{token:string,session_id:string,expires_in:int,expires_at:int}
     */
    public function issue(AnnualReportRequest $request, array $methods): array
    {
        $ttl = max(60, (int) config('annual_report.access_ttl_seconds', 3600));
        $now = now()->getTimestamp();
        $sessionId = Str::lower(Str::random(32));
        $payload = [
            'kind' => self::KIND,
            'rid' => (string) $request->uuid,
            'lnk' => substr((string) $request->token_hash, 0, 24),
            'sid' => $sessionId,
            'm' => array_values($methods),
            'iat' => $now,
            'exp' => $now + $ttl,
        ];
        $raw = (string) json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

        return [
            'token' => self::encode($raw) . '.' . self::encode(hash_hmac('sha256', $raw, self::key(), true)),
            'session_id' => $sessionId,
            'expires_in' => $ttl,
            'expires_at' => $now + $ttl,
        ];
    }

    /**
     * The payload, when the token is genuine, unexpired and for this request's
     * current link; null otherwise. Never throws on hostile input.
     *
     * @return array{kind:string,rid:string,lnk:string,sid:string,m:list<string>,iat:int,exp:int}|null
     */
    public function verify(?string $token, AnnualReportRequest $request): ?array
    {
        if (! is_string($token) || $token === '' || strlen($token) > 2048) {
            return null;
        }
        $parts = explode('.', $token);
        if (count($parts) !== 2) {
            return null;
        }
        $raw = self::decode($parts[0]);
        $mac = self::decode($parts[1]);
        if ($raw === null || $mac === null || ! hash_equals(hash_hmac('sha256', $raw, self::key(), true), $mac)) {
            return null;
        }
        $payload = json_decode($raw, true);
        if (! is_array($payload)
            || ($payload['kind'] ?? null) !== self::KIND
            || ! is_string($payload['rid'] ?? null) || ! hash_equals((string) $request->uuid, $payload['rid'])
            || ! is_string($payload['lnk'] ?? null) || ! hash_equals(substr((string) $request->token_hash, 0, 24), $payload['lnk'])
            || ! is_string($payload['sid'] ?? null) || ! is_array($payload['m'] ?? null)
            || ! is_int($payload['exp'] ?? null) || $payload['exp'] <= now()->getTimestamp()) {
            return null;
        }

        return $payload;
    }

    private static function key(): string
    {
        return hash_hmac('sha256', 'formy-annual-report-access-v1', (string) config('signature.identity_signing_secret'), true);
    }

    private static function encode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private static function decode(string $value): ?string
    {
        if ($value === '' || preg_match('/\A[A-Za-z0-9_-]+\z/', $value) !== 1) {
            return null;
        }
        $padded = strtr($value, '-_', '+/');
        $padded .= str_repeat('=', (4 - strlen($padded) % 4) % 4);
        $decoded = base64_decode($padded, true);

        return $decoded === false || self::encode($decoded) !== $value ? null : $decoded;
    }
}
