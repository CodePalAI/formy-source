<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Models\AnnualReport\AnnualReportRequest;

/**
 * The annual-report part of a signed response's evidence: the signing path
 * (נתיב החתימה, rule 2.4.1) and everything else the mode recorded before the
 * signature — the representative's attestation (2.2.2), how the signer got in
 * before seeing the document (2.2.3, 2.3.1), the read confirmation (2.3.3) and
 * the event log up to the signature (2.3.2).
 *
 * It is handed to StoreFormSubmissionJob, which seals it with the rest of the
 * evidence (`signature_evidence.annual_report`), so changing any of it later
 * fails the evidence check. Built only from what the server recorded: the
 * creator, the times and both IP addresses never come from the client.
 */
final class AnnualReportEvidence
{
    public const VERSION = 1;

    /**
     * @param  array<string,mixed>  $eventLog  AnnualReportEventLog::snapshot()
     * @return array<string,mixed>
     */
    public static function build(AnnualReportRequest $request, array $eventLog): array
    {
        $request->loadMissing(['creator', 'workspace']);
        $attestation = (array) ($request->attestation ?? []);
        $verification = (array) ($request->identity_verification ?? []);
        $read = (array) ($request->read_confirmation ?? []);
        $creator = $request->creator;
        $sender = $request->sender();

        return [
            'version' => self::VERSION,
            'mode' => 'annual_report',
            'reference' => (string) $request->uuid,
            'document' => array_filter([
                'file_name' => $request->source_file_name,
                'sha256' => $request->source_sha256,
                'byte_length' => (int) $request->source_byte_length,
                'page_count' => (int) $request->source_page_count,
                'tax_year' => $request->tax_year,
                'created_at' => $request->created_at?->toIso8601String(),
                'created_by' => [
                    'user_id' => $creator?->id,
                    'name' => $creator?->name,
                    'email' => $creator?->email,
                ],
                'created_ip' => $request->created_ip,
            ], fn ($value) => $value !== null),
            // Whoever sent the link the signer used, with that send's own time
            // and IP: a colleague who sent it again is named here, and the
            // creator stays under `document`.
            'sender' => array_filter([
                'user_id' => $sender['user_id'],
                'name' => AnnualReportInvitation::senderName($request),
                'email' => $sender['email'],
                'office' => AnnualReportInvitation::officeName($request),
                'sent_at' => $request->sent_at?->toIso8601String(),
                'ip' => $request->sent_ip,
            ], fn ($value) => $value !== null),
            'signer' => array_filter([
                'name' => $request->client_name,
                'email' => $request->client_email,
                'phone_masked' => AnnualReportRequests::maskPhone($request->client_phone),
            ], fn ($value) => $value !== null),
            'initial_identification' => array_filter([
                'method' => $attestation['identification'] ?? null,
                'contact_ownership_confirmed' => (bool) ($attestation['contact_ownership'] ?? false),
                'statement_version' => $attestation['version'] ?? null,
                'statement_sha256' => $attestation['statement_sha256'] ?? null,
                'attested_at' => $attestation['attested_at'] ?? null,
                'attested_by' => isset($attestation['attested_by']) ? [
                    'name' => $attestation['attested_by']['name'] ?? null,
                    'email' => $attestation['attested_by']['email'] ?? null,
                ] : null,
                'ip' => $attestation['ip'] ?? null,
            ], fn ($value) => $value !== null),
            'identity_verification' => array_filter([
                'methods' => array_values((array) ($verification['methods'] ?? [])),
                'channel' => $verification['channel'] ?? null,
                'destination' => $verification['destination'] ?? null,
                'verified_at' => $verification['verified_at'] ?? null,
                'ip' => $verification['ip'] ?? null,
                'user_agent' => $verification['user_agent'] ?? null,
            ], fn ($value) => $value !== null),
            'read_confirmation' => array_filter([
                'version' => $read['version'] ?? null,
                'text' => $read['text'] ?? null,
                'sha256' => $read['sha256'] ?? null,
                'document_sha256' => $read['document_sha256'] ?? null,
                'confirmed_at' => $read['confirmed_at'] ?? null,
                'ip' => $read['ip'] ?? null,
                'user_agent' => $read['user_agent'] ?? null,
            ], fn ($value) => $value !== null),
            'event_log' => $eventLog,
        ];
    }

    /**
     * The standard identity record (the certificate's "verified signer" row),
     * only for what it has always meant: a one-time code that reached the
     * signer's email address. SMS codes and pre-agreed details are in the
     * signing path instead, under their own names.
     *
     * @return array<string,mixed>|null
     */
    public static function identityRecord(AnnualReportRequest $request): ?array
    {
        $verification = (array) ($request->identity_verification ?? []);
        if (! in_array('email_otp', (array) ($verification['methods'] ?? []), true)) {
            return null;
        }

        return array_filter([
            'email' => $request->client_email,
            'method' => 'email_otp',
            'verified_at' => $verification['verified_at'] ?? null,
            'ip_address' => $verification['ip'] ?? null,
            'user_agent' => $verification['user_agent'] ?? null,
        ], fn ($value) => $value !== null);
    }
}
