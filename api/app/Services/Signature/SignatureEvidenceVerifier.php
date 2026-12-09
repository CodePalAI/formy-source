<?php

declare(strict_types=1);

namespace App\Services\Signature;

use App\Models\Forms\FormSubmission;
use App\Service\Forms\SubmissionUrlService;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Signing\SigningChainEvidence;

/**
 * Re-verifies a signed submission's evidence bundle for the public
 * verification endpoint: recomputes the document hash from the stored answers,
 * re-derives the audit-trail hash chain, and reports the presence of the
 * consent + verified-identity records — without leaking the signer's raw IP /
 * user-agent (which already live on the holder's PDF certificate).
 *
 * This is a platform-mediated consistency check, not independent proof of
 * civil identity, signing time, or a certified electronic signature.
 */
class SignatureEvidenceVerifier
{
    /**
     * @return array<string,mixed>
     */
    public static function verify(FormSubmission $submission, ?string $pdfHash = null): array
    {
        $evidence = is_array($submission->meta['signature_evidence'] ?? null)
            ? $submission->meta['signature_evidence']
            : null;
        $originalEvidence = $evidence;
        $participants = $submission->routing_status !== null
            ? $submission->participants()->where('revision', $submission->revision)
                ->where('action', 'sign')->where('decision', 'approved')
                ->whereNotNull('signature')->where('signature', '!=', '')->orderBy('evidence_seq')->get()
            : collect();
        $chain = $submission->routing_status !== null ? SigningChainEvidence::verify($submission) : null;
        $chainState = $chain === null || ($chain['intact'] && $chain['checked'] === 0)
            ? 'absent'
            : ($chain['intact'] ? 'verified' : 'failed');
        $snapshot = $submission->meta['signing_form_snapshots'][(string) $submission->revision] ?? null;
        if (($snapshot === null && SignatureEvidenceIntegrity::requiresFormSnapshot($submission))
            || ($snapshot !== null && (! is_array($snapshot)
            || ! SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $snapshot)
            || ($snapshot['answers_sha256'] ?? null) !== FormSubmission::computeDocumentHash($submission->data)))) {
            $chainState = 'failed';
        }
        if ($submission->revision > 0) {
            // The respondent's original signature is not consent to a correction.
            $evidence = null;
        }
        $isSigned = ($submission->revision === 0 && (bool) $submission->is_signed)
            || $participants->isNotEmpty();

        if (! $isSigned || ($evidence === null && $participants->isEmpty())) {
            return [
                'found' => true,
                'is_signed' => $isSigned,
                'valid' => false,
                'reference' => SubmissionUrlService::getSubmissionIdentifier($submission),
                'form_title' => $submission->form?->title,
                'checks' => [
                    'document_integrity' => 'unavailable',
                    'audit_trail' => 'absent',
                ],
            ];
        }

        $storedHash = is_string($evidence['document_hash'] ?? null)
            ? $evidence['document_hash']
            : $participants->first()?->content_hash;
        $recomputedHash = FormSubmission::computeDocumentHash($submission->data);
        $documentOk = $storedHash !== null && hash_equals($storedHash, $recomputedHash);

        $auditTrail = is_array($evidence['audit_trail'] ?? null) ? $evidence['audit_trail'] : null;
        $auditState = $auditTrail === null
            ? 'absent'
            : (SignatureEvidenceBuilder::verifyAuditTrail($auditTrail) ? 'verified' : 'failed');

        $consent = is_array($evidence['consent'] ?? null) ? $evidence['consent'] : null;
        $identity = is_array($evidence['identity'] ?? null) ? $evidence['identity'] : null;
        $seal = is_array($evidence['seal'] ?? null) ? $evidence['seal'] : null;

        // The document binding is the load-bearing check; a failed (not merely
        // absent) audit chain also invalidates the record.
        $evidenceState = $originalEvidence !== null
            ? SignatureEvidenceIntegrity::verify($submission, $originalEvidence)
            : 'unavailable';
        // Annual-report remote signing: the server event log sealed into the
        // evidence must still chain to its recorded tip. Absent everywhere else.
        $eventLog = is_array($evidence['annual_report']['event_log'] ?? null) ? $evidence['annual_report']['event_log'] : null;
        $eventLogState = $eventLog === null
            ? null
            : (\App\Services\AnnualReport\AnnualReportEventLog::snapshotIsConsistent($eventLog) ? 'verified' : 'failed');
        $pdf = SignedPdfArtifact::verification($submission, $pdfHash);
        $stampState = self::stampState($submission, $evidence, $participants);
        $valid = $documentOk && $auditState !== 'failed' && $evidenceState !== 'failed'
            && $chainState !== 'failed'
            && $eventLogState !== 'failed'
            && $stampState !== 'failed'
            && $pdf['status'] !== 'failed'
            && ($pdfHash === null || $pdf['matches_supplied_pdf'] === true);

        return [
            'found' => true,
            'is_signed' => true,
            'valid' => $valid,
            'verification_scope' => 'stored_record_consistency_only',
            'reference' => SubmissionUrlService::getSubmissionIdentifier($submission),
            'form_title' => $submission->form?->title,
            'signed_at' => $evidence['signed_at'] ?? $participants->first()?->completed_at?->toIso8601String(),
            'hash_algorithm' => $evidence['hash_algorithm'] ?? 'sha256',
            'document_hash' => $storedHash,
            'checks' => array_merge([
                'document_integrity' => $documentOk ? 'verified' : 'failed',
                'audit_trail' => $auditState,
                'evidence_authentication' => $evidenceState,
                'pdf_integrity' => $pdf['status'],
                'signing_chain' => $chainState,
            ], $eventLogState === null ? [] : ['event_log' => $eventLogState],
                $stampState === null ? [] : ['stamp_integrity' => $stampState]),
            'pdf_artifact' => $pdf,
            'consent' => [
                'present' => $consent !== null && ($consent['accepted'] ?? false) === true,
                'version' => $consent['disclosure_version'] ?? null,
            ],
            'identity' => [
                'scope' => 'email_access_only',
                'present' => $identity !== null && ! empty($identity['email']),
                'email' => isset($identity['email']) ? self::maskEmail((string) $identity['email']) : null,
                'verified_at' => $identity['verified_at'] ?? null,
            ],
            // Provider metadata is reported, not independently authenticated.
            'seal' => [
                'status' => $seal['status'] ?? 'unsealed',
                'provider' => $seal['provider'] ?? null,
                'sealed_at' => $seal['sealed_at'] ?? null,
            ],
            'audit_event_count' => is_array($auditTrail['events'] ?? null) ? count($auditTrail['events']) : 0,
        ];
    }

    /**
     * Whether every stamp signed over still matches the hashes recorded when
     * it was stored. Null when nobody signed over a stamp, so the check is
     * not shown at all on a record that never had one.
     *
     * The respondent's hashes are sealed in the evidence; a signer in a
     * round has theirs bound into their link of the signing chain, and their
     * composite is the signature that link already binds.
     *
     * @param  array<string,mixed>|null  $evidence
     * @param  \Illuminate\Support\Collection<int, \App\Models\Forms\FormSubmissionParticipant>  $participants
     */
    private static function stampState(FormSubmission $submission, ?array $evidence, $participants): ?string
    {
        $records = [];
        foreach (is_array($evidence['stamps'] ?? null) ? $evidence['stamps'] : [] as $stamp) {
            $records[] = $stamp;
        }

        $participantFailed = false;
        foreach ($participants as $participant) {
            $stamp = $participant->meta['stamp'] ?? null;
            if (! is_array($stamp)) {
                continue;
            }
            $composite = (string) $participant->signature;
            $comma = strpos($composite, ',');
            $bytes = $comma === false ? false : base64_decode(substr($composite, $comma + 1), true);
            if (is_string($stamp['composite_sha256'] ?? null)
                && (! is_string($bytes) || ! hash_equals($stamp['composite_sha256'], hash('sha256', $bytes)))) {
                $participantFailed = true;
            }
            unset($stamp['composite_sha256']);
            $records[] = $stamp;
        }

        if ($records === []) {
            return null;
        }
        if ($participantFailed) {
            return 'failed';
        }

        return SignatureStamps::verifyFiles((int) $submission->form_id, $records);
    }

    /**
     * Mask an email for the public response: keep the first local-part
     * character and the full domain (e.g. `j***@example.com`).
     */
    private static function maskEmail(string $email): string
    {
        $at = strrpos($email, '@');
        if ($at === false || $at === 0) {
            return '***';
        }
        $local = substr($email, 0, $at);
        $domain = substr($email, $at);
        $first = substr($local, 0, 1);

        return $first . '***' . $domain;
    }
}
