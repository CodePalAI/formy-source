<?php

namespace App\Services\Signature;

use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Builds the defensible parts of a secure electronic-signature evidence
 * bundle that originate in the signer's browser: the intent-to-sign **consent
 * record** and the **audit trail** (the signer's journey up to the moment of
 * signing).
 *
 * These are the elements an "advanced electronic signature" (eIDAS AdES) and a
 * US ESIGN/UETA consent record require on top of the content hash + signing
 * context already captured server-side: proof the signer was shown a
 * disclosure and agreed to sign electronically, and a tamper-evident timeline
 * of what they did until they signed. Under the Israeli Electronic Signature
 * Law (5761-2001) this strengthens the "secure" tier's identification +
 * tamper-evidence properties.
 *
 * Security model — everything here is attacker-controlled input from a public
 * form, so the builder:
 *  - never trusts client-supplied timestamps as authoritative: it preserves
 *    them as `*_client` claims and always stamps an authoritative server
 *    `recorded_at` / `server_at`;
 *  - whitelists audit event types (unknown types are dropped) to prevent log
 *    injection / unbounded categories;
 *  - hard-caps the number of events, the number of meta entries, and every
 *    string length to keep the persisted `meta` column bounded (DoS-safe);
 *  - hash-chains the audit events (each event's hash binds the previous one)
 *    so removing, reordering, or editing any event breaks verification.
 */
class SignatureEvidenceBuilder
{
    public const HASH_ALGORITHM = 'sha256';

    /** Genesis link for the audit-event hash chain. */
    public const CHAIN_GENESIS = 'genesis';

    public const MAX_AUDIT_EVENTS = 200;

    public const MAX_STRING_LENGTH = 500;

    public const MAX_META_ENTRIES = 20;

    /**
     * Whitelist of audit event types that describe the signing journey.
     * Anything else is dropped — the trail only records the ceremony, not
     * arbitrary client-supplied categories.
     */
    public const ALLOWED_EVENT_TYPES = [
        'form_opened',
        'document_loaded',
        'page_viewed',
        'field_completed',
        'disclosure_shown',
        'consent_accepted',
        'identity_verification_sent',
        'identity_verified',
        'signature_started',
        'signature_drawn',
        'signature_cleared',
        'submission_confirmed',
        // A signer who shares a mailbox with another signer stated their own
        // name before deciding. A statement, recorded as one.
        'identity_statement',
        // The signer put their company stamp under the signature, or took it
        // away again ("חתימה וחותמת").
        'stamp_applied',
        'stamp_removed',
    ];

    /**
     * Build the intent-to-sign consent record from the client payload.
     *
     * Returns null when the signer has not explicitly accepted, so a missing
     * or unaccepted consent never materialises a record (callers treat null as
     * "no consent captured" rather than "consent denied").
     *
     * @param  array|null  $raw  The client-supplied `signature_consent` object.
     * @param  string|null  $serverIp  Authoritative request IP (not client-supplied).
     * @param  string|null  $serverUserAgent  Authoritative request user agent.
     */
    public static function buildConsentRecord(?array $raw, ?string $serverIp, ?string $serverUserAgent): ?array
    {
        if (! is_array($raw) || ! self::isTruthy($raw['accepted'] ?? null)) {
            return null;
        }

        $userAgent = $serverUserAgent !== null
            ? Str::limit(trim($serverUserAgent), self::MAX_STRING_LENGTH, '')
            : null;

        return [
            'accepted' => true,
            'disclosure_version' => self::clip($raw['disclosure_version'] ?? null) ?: 'unversioned',
            // SHA-256 of the exact disclosure text the signer was shown, so we
            // can prove *which* wording they agreed to even if the copy later
            // changes.
            'disclosure_hash' => self::normalizeHexHash($raw['disclosure_hash'] ?? null),
            'agreement_locale' => self::clip($raw['agreement_locale'] ?? null),
            // Client clock is a claim only — kept for the signer's timeline but
            // never treated as authoritative.
            'accepted_at_client' => self::normalizeIso($raw['accepted_at'] ?? null),
            // Authoritative server instant the consent reached us.
            'recorded_at' => now()->toIso8601String(),
            'ip_address' => $serverIp ?: null,
            'user_agent' => $userAgent ?: null,
        ];
    }

    /**
     * Build the verified-identity record from the client payload, trusting the
     * server-issued identity token rather than the client's claim.
     *
     * Returns null when no email/token is supplied or the token does not verify
     * for this form + email. (Whether a missing identity should *block* the
     * submission is a separate policy decision enforced at the controller, per
     * the form's `require_signer_identity_verification` setting.)
     *
     * @param  array|null  $raw  The client-supplied `signature_identity` object.
     * @param  string|null  $serverIp  Authoritative request IP.
     * @param  string|null  $serverUserAgent  Authoritative request user agent.
     */
    public static function buildIdentityRecord(
        ?array $raw,
        SignerIdentityTokenSigner $signer,
        int $formId,
        ?string $serverIp,
        ?string $serverUserAgent
    ): ?array {
        if (! is_array($raw)) {
            return null;
        }
        $email = is_string($raw['email'] ?? null) ? trim($raw['email']) : '';
        $token = is_string($raw['token'] ?? null) ? trim($raw['token']) : '';
        if ($email === '' || $token === '') {
            return null;
        }

        try {
            $payload = $signer->verify($token);
        } catch (InvalidSignerIdentityTokenException) {
            return null;
        }
        if ($payload['form_id'] !== $formId
            || ! hash_equals($payload['email'], SignerIdentityTokenSigner::normalizeEmail($email))) {
            return null;
        }

        $userAgent = $serverUserAgent !== null
            ? Str::limit(trim($serverUserAgent), self::MAX_STRING_LENGTH, '')
            : null;

        return [
            'email' => $payload['email'],
            'method' => 'email_otp',
            // Authoritative verification instant = when the token was issued
            // (i.e. when the code was confirmed server-side).
            'verified_at' => Carbon::createFromTimestamp($payload['iat'])->toIso8601String(),
            'ip_address' => $serverIp ?: null,
            'user_agent' => $userAgent ?: null,
        ];
    }

    /**
     * Build a hash-chained audit trail of the signing journey from the
     * client-supplied event list.
     *
     * Returns null when there are no recognised events. Each persisted event
     * carries a `hash` = SHA-256(previous_hash + canonical(event)), anchored at
     * {@see self::CHAIN_GENESIS}, so the returned `chain_tip` binds the whole
     * ordered sequence: any later tampering with an event is detectable via
     * {@see self::verifyAuditTrail()}.
     *
     * @param  array|null  $rawEvents  The client-supplied `signature_audit_trail` list.
     */
    public static function buildAuditTrail(?array $rawEvents): ?array
    {
        if (! is_array($rawEvents) || $rawEvents === []) {
            return null;
        }

        $serverAt = now()->toIso8601String();
        $events = [];
        $previousHash = self::CHAIN_GENESIS;
        $seq = 0;

        foreach ($rawEvents as $rawEvent) {
            if ($seq >= self::MAX_AUDIT_EVENTS) {
                break;
            }
            if (! is_array($rawEvent)) {
                continue;
            }

            $type = self::clip($rawEvent['type'] ?? null);
            if ($type === null || ! in_array($type, self::ALLOWED_EVENT_TYPES, true)) {
                continue;
            }

            $event = [
                'seq' => $seq,
                'type' => $type,
                // Client-claimed instant (relative journey timing); not trusted
                // as authoritative.
                'client_at' => self::normalizeIso($rawEvent['at'] ?? null),
                // Authoritative instant the trail reached the server.
                'server_at' => $serverAt,
                'meta' => self::sanitizeMeta($rawEvent['meta'] ?? null),
            ];

            $event['hash'] = hash(
                self::HASH_ALGORITHM,
                $previousHash . self::canonicalJson($event)
            );
            $previousHash = $event['hash'];

            $events[] = $event;
            $seq++;
        }

        if ($events === []) {
            return null;
        }

        return [
            'algorithm' => self::HASH_ALGORITHM,
            'genesis' => self::CHAIN_GENESIS,
            'event_count' => count($events),
            'chain_tip' => $previousHash,
            'events' => $events,
        ];
    }

    /**
     * Re-derive the hash chain and confirm it matches the stored tip — the
     * tamper check used by the evidence-verification endpoint and tests.
     */
    public static function verifyAuditTrail(?array $trail): bool
    {
        if (! is_array($trail) || ! is_array($trail['events'] ?? null)) {
            return false;
        }

        $previousHash = is_string($trail['genesis'] ?? null) ? $trail['genesis'] : self::CHAIN_GENESIS;

        foreach ($trail['events'] as $index => $event) {
            if (! is_array($event) || ($event['seq'] ?? null) !== $index) {
                return false;
            }
            $stored = $event['hash'] ?? null;
            $bare = $event;
            unset($bare['hash']);
            $expected = hash(self::HASH_ALGORITHM, $previousHash . self::canonicalJson($bare));
            if (! is_string($stored) || ! hash_equals($expected, $stored)) {
                return false;
            }
            $previousHash = $stored;
        }

        return is_string($trail['chain_tip'] ?? null)
            && hash_equals($trail['chain_tip'], $previousHash);
    }

    /**
     * Deterministic JSON encoding (recursively key-sorted associative arrays,
     * list order preserved) so a re-serialised event always hashes identically.
     * Mirrors {@see \App\Models\Forms\FormSubmission::computeDocumentHash()}.
     */
    private static function canonicalJson(array $value): string
    {
        self::canonicalize($value);

        return (string) json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private static function canonicalize(array &$data): void
    {
        foreach ($data as &$value) {
            if (is_array($value)) {
                self::canonicalize($value);
            }
        }
        unset($value);

        if (! array_is_list($data)) {
            ksort($data);
        }
    }

    /**
     * Reduce client meta to a bounded set of scalar key/value pairs. Drops
     * nested structures and over-long values so the persisted trail stays
     * small and predictable.
     */
    private static function sanitizeMeta($raw): array
    {
        if (! is_array($raw)) {
            return [];
        }

        $clean = [];
        foreach ($raw as $key => $value) {
            if (count($clean) >= self::MAX_META_ENTRIES) {
                break;
            }
            if (! is_string($key) && ! is_int($key)) {
                continue;
            }
            $key = self::clip((string) $key);
            if ($key === null) {
                continue;
            }
            if (is_string($value)) {
                $clean[$key] = self::clip($value);
            } elseif (is_int($value) || is_float($value) || is_bool($value)) {
                $clean[$key] = $value;
            }
            // Nested arrays/objects are intentionally dropped.
        }

        return $clean;
    }

    /**
     * Trim and length-cap a value, returning null for empty/non-stringable
     * input.
     */
    private static function clip($value): ?string
    {
        if (! is_string($value) && ! is_int($value) && ! is_float($value)) {
            return null;
        }
        $trimmed = trim((string) $value);

        return $trimmed === '' ? null : Str::limit($trimmed, self::MAX_STRING_LENGTH, '');
    }

    /** Accept only a 64-char lowercase hex string (a SHA-256 digest). */
    private static function normalizeHexHash($value): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $value = strtolower(trim($value));

        return preg_match('/^[0-9a-f]{64}$/', $value) === 1 ? $value : null;
    }

    /** Normalise a client-supplied timestamp to ISO-8601, or null if invalid. */
    private static function normalizeIso($value): ?string
    {
        if (! is_string($value) || trim($value) === '') {
            return null;
        }
        try {
            return Carbon::parse(trim($value))->toIso8601String();
        } catch (\Throwable) {
            return null;
        }
    }

    private static function isTruthy($value): bool
    {
        return $value === true
            || $value === 1
            || $value === '1'
            || (is_string($value) && strtolower($value) === 'true');
    }
}
