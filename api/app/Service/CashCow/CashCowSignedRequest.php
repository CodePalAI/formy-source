<?php

namespace App\Service\CashCow;

use Carbon\CarbonImmutable;
use SensitiveParameter;

/**
 * Decrypts and checks the `signed_request` CashCow appends to the settings URL.
 *
 * CashCow's published C# (https://api.cashcow.co.il/AppMarket/SettingsUrlHelp):
 *
 *   1. `HttpServerUtility.UrlTokenDecode` — base64url whose last character is
 *      the number of `=` padding characters — then UTF-8: a Base64 string.
 *   2. `Convert.FromBase64String` of that: the ciphertext.
 *   3. TripleDES, ECB, PKCS7, key = MD5(UTF-8(app token)). A 16-byte .NET key
 *      is two-key 3DES, i.e. K1K2K1, which OpenSSL spells `des-ede3-ecb` with
 *      the first 8 bytes appended.
 *   4. UTF-8 text: a JavaScript object literal with unquoted keys.
 *
 * The 2015 version of the page had no step 1, so a request that does not survive
 * it is retried as plain Base64.
 *
 * There is no MAC: ECB encryption under a secret only CashCow and Formy hold is
 * the whole authentication. What is checked on top is what the payload can
 * prove — that it names this app and was issued recently.
 */
final class CashCowSignedRequest
{
    private const CIPHER = 'des-ede3-ecb';

    /** How far into the future a stamp may be; clocks drift. */
    private const FUTURE_SKEW_SECONDS = 120;

    private const MAX_ACCOUNT_TOKEN_LENGTH = 1024;

    public function __construct(
        #[SensitiveParameter] private readonly string $appToken,
        private readonly ?int $appId,
        private readonly int $maxAgeSeconds,
        private readonly int $maxBytes,
    ) {}

    public static function fromConfig(): self
    {
        return new self(
            appToken: (string) config('cashcow.app_token', ''),
            appId: config('cashcow.app_id') === null ? null : (int) config('cashcow.app_id'),
            maxAgeSeconds: max(60, (int) config('cashcow.signed_request_max_age_seconds', 900)),
            maxBytes: max(256, (int) config('cashcow.signed_request_max_bytes', 4096)),
        );
    }

    public function configured(): bool
    {
        return $this->appToken !== '';
    }

    /**
     * @throws InvalidSignedRequestException
     */
    public function decode(string $signedRequest, ?CarbonImmutable $now = null): CashCowLaunchPayload
    {
        if (! $this->configured()) {
            throw new InvalidSignedRequestException(InvalidSignedRequestException::NOT_CONFIGURED);
        }

        $signedRequest = trim($signedRequest);

        if ($signedRequest === '' || strlen($signedRequest) > $this->maxBytes) {
            throw new InvalidSignedRequestException(InvalidSignedRequestException::MALFORMED);
        }

        $plaintext = $this->decryptAny($signedRequest);

        if ($plaintext === null) {
            throw new InvalidSignedRequestException(InvalidSignedRequestException::UNDECRYPTABLE);
        }

        $fields = CashCowObjectLiteral::parse($plaintext);

        if ($fields === null) {
            throw new InvalidSignedRequestException(InvalidSignedRequestException::UNPARSEABLE);
        }

        $appId = filter_var($fields['app'] ?? null, FILTER_VALIDATE_INT);

        if ($appId === false || ($this->appId !== null && $appId !== $this->appId)) {
            throw new InvalidSignedRequestException(InvalidSignedRequestException::WRONG_APP);
        }

        $token = $fields['account_token'] ?? null;

        if (! is_string($token) || trim($token) === '' || strlen($token) > self::MAX_ACCOUNT_TOKEN_LENGTH) {
            throw new InvalidSignedRequestException(InvalidSignedRequestException::MISSING_TOKEN);
        }

        $issuedAt = $this->freshIssueTime($fields['date'] ?? null, $now ?? CarbonImmutable::now());

        if ($issuedAt === null) {
            throw new InvalidSignedRequestException(InvalidSignedRequestException::STALE);
        }

        $device = $fields['device'] ?? null;

        return new CashCowLaunchPayload(
            appId: $appId,
            accountToken: trim($token),
            device: is_string($device) && $device !== '' ? mb_substr($device, 0, 32) : null,
            issuedAt: $issuedAt,
            permissions: self::permissions($fields['perms'] ?? null),
        );
    }

    /**
     * Builds a signed_request exactly as CashCow does. Used by tests and by the
     * local `cashcow:dev-launch-url` command; it only ever works with Formy's
     * own app token, so it hands nobody anything they could not already make.
     */
    public function encode(string $plaintext): string
    {
        $ciphertext = openssl_encrypt($plaintext, self::CIPHER, $this->key(), OPENSSL_RAW_DATA);

        return self::urlTokenEncode(base64_encode((string) $ciphertext));
    }

    /** .NET `HttpServerUtility.UrlTokenDecode`. */
    public static function urlTokenDecode(string $input): ?string
    {
        $length = strlen($input);

        if ($length < 2) {
            return null;
        }

        $padding = $input[$length - 1];

        if (! ctype_digit($padding) || (int) $padding > 2) {
            return null;
        }

        $body = substr($input, 0, -1);

        if (preg_match('/[^A-Za-z0-9_-]/', $body) === 1) {
            return null;
        }

        $base64 = strtr($body, '-_', '+/').str_repeat('=', (int) $padding);

        if (strlen($base64) % 4 !== 0) {
            return null;
        }

        $decoded = base64_decode($base64, true);

        return $decoded === false ? null : $decoded;
    }

    /** .NET `HttpServerUtility.UrlTokenEncode`. */
    public static function urlTokenEncode(string $bytes): string
    {
        $base64 = base64_encode($bytes);
        $trimmed = rtrim($base64, '=');

        return strtr($trimmed, '+/', '-_').(strlen($base64) - strlen($trimmed));
    }

    private function decryptAny(string $signedRequest): ?string
    {
        $urlTokenText = self::urlTokenDecode($signedRequest);

        if ($urlTokenText !== null) {
            $plaintext = $this->decryptBase64($urlTokenText);

            if ($plaintext !== null) {
                return $plaintext;
            }
        }

        // The 2015 format: the Base64 text itself, whose `+` a query string
        // may have turned into spaces on the way in.
        return $this->decryptBase64(str_replace(' ', '+', $signedRequest));
    }

    private function decryptBase64(string $base64): ?string
    {
        $base64 = trim($base64);

        if ($base64 === '' || preg_match('#[^A-Za-z0-9+/=]#', $base64) === 1) {
            return null;
        }

        $ciphertext = base64_decode($base64, true);

        if ($ciphertext === false || $ciphertext === '' || strlen($ciphertext) % 8 !== 0) {
            return null;
        }

        $plaintext = openssl_decrypt($ciphertext, self::CIPHER, $this->key(), OPENSSL_RAW_DATA);

        if (! is_string($plaintext) || $plaintext === '' || ! mb_check_encoding($plaintext, 'UTF-8')) {
            return null;
        }

        return $plaintext;
    }

    /** MD5 gives 16 bytes; .NET treats that as two-key 3DES (K1K2K1). */
    private function key(): string
    {
        $key = md5($this->appToken, true);

        return $key.substr($key, 0, 8);
    }

    private function freshIssueTime(mixed $ticks, CarbonImmutable $now): ?CarbonImmutable
    {
        if (! is_string($ticks) && ! is_int($ticks)) {
            return null;
        }

        $readings = CashCowDates::fromTicks($ticks);

        if ($readings === null) {
            return null;
        }

        $oldest = $now->subSeconds($this->maxAgeSeconds);
        $newest = $now->addSeconds(self::FUTURE_SKEW_SECONDS);

        foreach ([$readings['utc'], $readings['israel']] as $reading) {
            if ($reading->betweenIncluded($oldest, $newest)) {
                return $reading;
            }
        }

        return null;
    }

    /** @return list<string> */
    private static function permissions(mixed $value): array
    {
        if (! is_string($value)) {
            return [];
        }

        $permissions = array_map(
            static fn (string $permission): string => strtolower(trim($permission)),
            explode(',', $value),
        );

        return array_values(array_unique(array_filter(
            $permissions,
            static fn (string $permission): bool => preg_match('/^[a-z_]{1,40}$/', $permission) === 1,
        )));
    }
}
