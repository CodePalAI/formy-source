<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningConnection;

/**
 * Proves a stored credential actually works, and records what it points at.
 *
 * The token exchange is the proof of the credential itself, but it happens at
 * Morning's IdP — a different host from the API that issues documents. A key
 * that mints a token can still be unusable against the resource API, so
 * verification also makes one authenticated read there.
 *
 * Verification is the only safe moment to learn any of this. Once documents
 * start being issued, discovering the key pointed at the wrong business is
 * unrecoverable.
 */
class MorningConnectionVerifier
{
    /** Quotation: a document type every Morning business type can issue. */
    private const FALLBACK_DOCUMENT_TYPE = 10;

    public function __construct(
        private readonly MorningTokenProvider $tokens = new MorningTokenProvider(),
        private readonly MorningClient $client = new MorningClient(),
    ) {
    }

    /**
     * @throws MorningApiException when the credentials do not work
     */
    public function verify(MorningConnection $connection): MorningConnection
    {
        try {
            // Force a fresh exchange: a cached token would happily "verify" a
            // credential that has since been revoked at the provider.
            $this->tokens->token($connection, forceRefresh: true);
        } catch (MorningApiException $e) {
            // Credential refusals are recorded by the token provider itself,
            // because issuance meets them too. Anything else that is
            // definitively not going to work (an unreadable token response, an
            // unknown environment) is recorded here. Either way a connection
            // that had been working emails its admins: every qualifying
            // submission is silently not being invoiced until someone acts.
            if ($e->outcome === MorningOutcome::FAILED_SAFE) {
                app(MorningConnectionHealth::class)->rejected($connection, $e);
            }

            throw $e;
        }

        $verified = $connection->markVerified($this->fetchBusiness($connection));

        app(MorningTelemetry::class)->record(MorningTelemetry::CONNECTION_VERIFIED, [
            'connection_id' => $connection->id,
            'workspace_id' => $connection->workspace_id,
            'environment' => $connection->environment,
        ]);

        // A working credential ends the episode: the next failure is news.
        app(MorningIssuanceAlerter::class)->clearConnection($connection);

        return $verified;
    }

    /**
     * The facts a verification can actually learn about the business behind a
     * key.
     *
     * This used to read `businesses/me`, which does not exist in Morning's
     * published API — there is no business-profile endpoint at all, so the
     * call 404'd and the connection was recorded with no provenance
     * whatsoever. The closest documented substitute is `GET /documents/info`,
     * which returns the business's own fiscal defaults for a document type:
     * its VAT rate, whether it is exempt, which VAT types it may use, and the
     * next serial number it would assign.
     *
     * Those are not a name, and Morning will not give us one. But they are the
     * facts that actually matter before the first document goes out: a key
     * pointing at the wrong business almost always has a different VAT rate or
     * a different next number, and both are visible here.
     *
     * This read is also the proof that the key works where documents are
     * issued, so it is not optional: no answer is retried by the caller, and a
     * refusal marks the connection invalid instead of verified.
     *
     * @return array<string, mixed>
     *
     * @throws MorningApiException when the resource API did not accept the key
     */
    private function fetchBusiness(MorningConnection $connection): array
    {
        $type = (int) config('morning.verify_document_type', 305);

        try {
            $payload = $this->documentInfo($connection, $type);
        } catch (MorningApiException $e) {
            // A tax invoice is not a document type every business may issue —
            // an exempt dealer (עוסק פטור) cannot — so Morning refusing that
            // one type falls back to a quotation, which every business type
            // has. No answer, or a refusal of the key itself, is not about
            // the document type.
            if ($type === self::FALLBACK_DOCUMENT_TYPE || !$this->refusedDocumentType($e)) {
                throw $this->unverified($connection, $e);
            }

            $type = self::FALLBACK_DOCUMENT_TYPE;

            try {
                $payload = $this->documentInfo($connection, $type);
            } catch (MorningApiException $fallback) {
                throw $this->unverified($connection, $fallback);
            }
        }

        return array_filter([
            'document_type' => $type,
            'vat_rate' => is_numeric($payload['vatRate'] ?? null) ? (float) $payload['vatRate'] : null,
            'vat_exempt' => is_bool($payload['exemption'] ?? null) ? $payload['exemption'] : null,
            'next_document_number' => is_numeric($payload['number'] ?? null) ? (int) $payload['number'] : null,
            'has_issued_before' => is_bool($payload['used'] ?? null) ? $payload['used'] : null,
            'tax_authority_connected' => is_bool($payload['settings']['taxAuthorityConnected'] ?? null)
                ? $payload['settings']['taxAuthorityConnected']
                : null,
            'document_currency' => $this->safeString($payload['settings']['documentCurrency'] ?? null),
            'last_document_date' => $this->safeDate($payload['lastDocumentDate'] ?? null),
            'checked_at' => now()->toIso8601String(),
        ], static fn ($value) => $value !== null);
    }

    /**
     * @return array<mixed>
     *
     * @throws MorningApiException
     */
    private function documentInfo(MorningConnection $connection, int $type): array
    {
        return $this->client->get($connection, 'documents/info', ['type' => $type]);
    }

    /** Morning read the request and refused it, for no reason tied to the key. */
    private function refusedDocumentType(MorningApiException $e): bool
    {
        return $e->outcome === MorningOutcome::FAILED_SAFE && $e->errorCode === 'rejected';
    }

    /**
     * What to throw when the resource read failed. No answer is left for the
     * caller to retry. A refusal marks the connection invalid: with Morning's
     * own code when it is about the key, otherwise as a failed check.
     */
    private function unverified(MorningConnection $connection, MorningApiException $e): MorningApiException
    {
        if ($e->outcome !== MorningOutcome::FAILED_SAFE) {
            return $e;
        }

        $failure = in_array($e->errorCode, MorningConnectionHealth::KEY_REJECTIONS, true)
            ? $e
            : MorningApiException::failedSafe(
                'verification_failed',
                trans('messages.morning.verification_failed'),
                status: $e->status,
                context: ['connection_id' => $connection->id, 'provider_error' => $e->errorCode],
            );

        app(MorningConnectionHealth::class)->rejected($connection, $failure);

        return $failure;
    }

    private function safeDate(mixed $value): ?string
    {
        return is_string($value) && preg_match('/\A\d{4}-\d{2}-\d{2}\z/', $value) ? $value : null;
    }

    /**
     * Bound anything that comes back from the provider before it is stored
     * and later rendered to an admin.
     */
    private function safeString(mixed $value): ?string
    {
        if (!is_scalar($value)) {
            return null;
        }

        $string = trim((string) $value);

        return $string === '' ? null : mb_substr($string, 0, 190);
    }
}
