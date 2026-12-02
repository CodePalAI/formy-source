<?php

declare(strict_types=1);

namespace App\Services\Signing;

use InvalidArgumentException;

/**
 * Mints and verifies the link a participant uses to reach a document that is
 * waiting on them.
 *
 * This token is the *only* credential in the feature — participants never get
 * an account — so it carries two independent defences rather than one:
 *
 *  1. An **HMAC signature** over the payload, mirroring
 *     {@see \App\Services\Signature\SignerIdentityTokenSigner}. Garbage and
 *     forgeries are rejected with no database round-trip at all, so scanning a
 *     public endpoint costs an attacker everything and us nothing.
 *  2. A **random nonce** whose SHA-256 is what the participant row actually
 *     stores. The raw token exists exactly once, in the outbound email. A
 *     database dump therefore hands an attacker no usable signing links, for
 *     the same reason password-reset tokens are stored hashed.
 *
 * The second half is also what makes revocation possible: a signature alone is
 * a bearer credential valid until it expires, and a superseded or cancelled
 * flow has to kill outstanding links *now*, not in fourteen days. Nulling the
 * stored hash does exactly that.
 *
 * Wire format: `<base64url(json)>.<base64url(hmac_sha256(secret, json))>`
 *
 * Payload contract:
 *   { "pid": int, "sid": int, "rev": int, "nonce": string,
 *     "kind": "signing_participant", "iat": int, "exp": int }
 *
 * The alphabet is base64url with no padding, so the token survives the URL
 * rewriting that corporate mail scanners (Microsoft Safe Links and friends)
 * perform on every link they forward.
 */
final class ParticipantTokenSigner
{
    public const KIND = 'signing_participant';

    /**
     * Bytes of CSPRNG material in the nonce. 32 bytes → 43 base64url chars,
     * comfortably past the 48-character entropy floor once the payload is
     * encoded, and far past anything brute-forceable against a rate limit.
     */
    private const NONCE_BYTES = 32;

    public function __construct(
        private readonly string $secret,
        private readonly int $defaultTtlSeconds,
    ) {
        if ($secret === '') {
            throw new InvalidArgumentException('Participant signing secret must not be empty.');
        }
        if ($defaultTtlSeconds <= 0) {
            throw new InvalidArgumentException('Participant token TTL must be positive.');
        }
    }

    public static function fromConfig(): self
    {
        return new self(
            secret: (string) config('signing.participant_signing_secret'),
            defaultTtlSeconds: (int) config('signing.participant_token_ttl_seconds', 1209600),
        );
    }

    /**
     * Mint a token for one participant, in one revision, of one submission.
     *
     * Binding all three is what stops a participant replaying their own link
     * against a later revision of the same document — the case where someone
     * signed revision 0, the owner requested changes, and the link would
     * otherwise still open a document nobody agreed to.
     *
     * @return array{token:string,hash:string,expires_at:int}
     */
    public function mint(
        int $participantId,
        int $submissionId,
        int $revision,
        ?int $ttlSeconds = null,
        ?int $now = null,
    ): array {
        $now ??= time();
        $ttl = $ttlSeconds ?? $this->defaultTtlSeconds;

        if ($participantId <= 0 || $submissionId <= 0) {
            throw new InvalidArgumentException('Participant and submission ids must be positive.');
        }
        if ($revision < 0) {
            throw new InvalidArgumentException('Revision must not be negative.');
        }
        if ($ttl <= 0) {
            throw new InvalidArgumentException('Participant token TTL must be positive.');
        }

        $expiresAt = $now + $ttl;
        $payload = [
            'pid' => $participantId,
            'sid' => $submissionId,
            'rev' => $revision,
            'nonce' => self::base64UrlEncode(random_bytes(self::NONCE_BYTES)),
            'kind' => self::KIND,
            'iat' => $now,
            'exp' => $expiresAt,
        ];

        $rawPayload = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if ($rawPayload === false) {
            throw new InvalidArgumentException('Failed to encode participant token payload.');
        }

        $token = self::base64UrlEncode($rawPayload)
            . '.'
            . self::base64UrlEncode(hash_hmac('sha256', $rawPayload, $this->secret, true));

        return [
            'token' => $token,
            'hash' => self::hash($token),
            'expires_at' => $expiresAt,
        ];
    }

    /**
     * The value persisted on the participant row. Never store the raw token.
     */
    public static function hash(string $token): string
    {
        return hash('sha256', $token);
    }

    /**
     * Verify signature and expiry, returning the decoded payload.
     *
     * Passing this proves the token was minted by us and has not lapsed. It
     * does **not** prove the token is still live — only the stored hash can
     * say that, because revocation happens in the database. Callers must look
     * the hash up before honouring the token.
     *
     * @return array{pid:int,sid:int,rev:int,nonce:string,kind:string,iat:int,exp:int}
     *
     * @throws InvalidParticipantTokenException
     */
    public function verify(string $token, ?int $now = null): array
    {
        $now ??= time();

        $parts = explode('.', $token, 3);
        if (count($parts) !== 2) {
            throw InvalidParticipantTokenException::malformed('Token must have exactly one separator.');
        }
        [$encodedPayload, $encodedSignature] = $parts;

        $rawPayload = self::base64UrlDecode($encodedPayload);
        $rawSignature = self::base64UrlDecode($encodedSignature);
        if ($rawPayload === null || $rawSignature === null) {
            throw InvalidParticipantTokenException::malformed('Token contains invalid base64.');
        }

        $expectedSignature = hash_hmac('sha256', $rawPayload, $this->secret, true);
        if (! hash_equals($expectedSignature, $rawSignature)) {
            throw InvalidParticipantTokenException::malformed('Token signature does not verify.');
        }

        $decoded = json_decode($rawPayload, true);
        if (! is_array($decoded)) {
            throw InvalidParticipantTokenException::malformed('Token payload is not valid JSON.');
        }

        foreach (['pid', 'sid', 'rev', 'nonce', 'kind', 'iat', 'exp'] as $key) {
            if (! array_key_exists($key, $decoded)) {
                throw InvalidParticipantTokenException::malformed("Token payload missing key: $key.");
            }
        }
        if (! is_int($decoded['pid']) || $decoded['pid'] <= 0) {
            throw InvalidParticipantTokenException::malformed('Token pid must be a positive integer.');
        }
        if (! is_int($decoded['sid']) || $decoded['sid'] <= 0) {
            throw InvalidParticipantTokenException::malformed('Token sid must be a positive integer.');
        }
        if (! is_int($decoded['rev']) || $decoded['rev'] < 0) {
            throw InvalidParticipantTokenException::malformed('Token rev must be a non-negative integer.');
        }
        if (! is_string($decoded['nonce']) || $decoded['nonce'] === '') {
            throw InvalidParticipantTokenException::malformed('Token nonce must be a non-empty string.');
        }
        if ($decoded['kind'] !== self::KIND) {
            throw InvalidParticipantTokenException::malformed('Token kind is not recognised.');
        }
        if (! is_int($decoded['exp']) || ! is_int($decoded['iat'])) {
            throw InvalidParticipantTokenException::malformed('Token timestamps must be integers.');
        }
        if ($decoded['exp'] <= $now) {
            throw InvalidParticipantTokenException::expired('Token has expired.');
        }

        return $decoded;
    }

    private static function base64UrlEncode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $value): ?string
    {
        if ($value === '' || preg_match('/^[A-Za-z0-9_-]+$/', $value) !== 1 || strlen($value) % 4 === 1) {
            return null;
        }

        $padded = strtr($value, '-_', '+/');
        $padding = strlen($padded) % 4;
        if ($padding > 0) {
            $padded .= str_repeat('=', 4 - $padding);
        }
        $decoded = base64_decode($padded, true);

        if ($decoded === false || ! hash_equals(self::base64UrlEncode($decoded), $value)) {
            return null;
        }

        return $decoded;
    }
}
