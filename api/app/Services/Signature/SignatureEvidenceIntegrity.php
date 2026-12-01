<?php

declare(strict_types=1);

namespace App\Services\Signature;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\FormBrand;
use App\Services\Signing\SigningEvidenceKey;

final class SignatureEvidenceIntegrity
{
    private const DISPLAY_FIELDS = [
        'title', 'description', 'properties', 'removed_properties', 'language',
        'layout_rtl', 'theme', 'color', 'dark_mode', 'transparent_background',
        'width', 'size', 'text_size', 'border_radius', 'font_family', 'logo_picture',
        'logo_settings', 'cover_picture', 'cover_settings', 'translations',
        'pdf_settings', 'presentation_style', 'no_branding', 'document_template',
    ];

    public static function snapshot(Form $form): array
    {
        // The form as the signer saw it: wearing its workspace brand or, when
        // rebuilt from a snapshot, the brand it was signed with.
        $shown = FormBrand::isFrozen($form) ? $form : FormBrand::branded($form);
        $snapshot = [];
        foreach (self::DISPLAY_FIELDS as $field) {
            $snapshot[$field] = $shown->getAttribute($field);
        }
        $snapshot['pdf_settings'] = FormBrand::snapshotPaperBackground($snapshot['pdf_settings'], $shown->settings);
        // Reject unencodable source text before the legacy hash helper can
        // collapse a failed JSON encoding into an empty-string digest.
        json_encode($snapshot, JSON_THROW_ON_ERROR);

        return $snapshot;
    }

    public static function seal(FormSubmission $submission, array $evidence): array
    {
        $evidence['integrity'] = SigningEvidenceKey::sign(self::payload($submission, $evidence));

        return $evidence;
    }

    /**
     * @param list<array<string,mixed>> $skippedSteps optional steps this
     *        revision left out. Sealed with the form so the record of who was
     *        never asked cannot be edited afterwards; omitted entirely when
     *        nothing was skipped, so a record sealed before skips existed
     *        still verifies byte-for-byte.
     */
    public static function sealFormSnapshot(FormSubmission $submission, Form $form, array $skippedSteps = []): array
    {
        $record = [
            'form' => self::snapshot($form),
            'answers_sha256' => FormSubmission::computeDocumentHash($submission->data),
        ];
        if ($skippedSteps !== []) {
            $record['skipped_steps'] = array_values($skippedSteps);
        }
        $record['integrity'] = SigningEvidenceKey::sign(self::snapshotPayload($submission, $record));

        return $record;
    }

    public static function verifyFormSnapshot(FormSubmission $submission, array $record): bool
    {
        return is_array($record['form'] ?? null) && is_array($record['integrity'] ?? null)
            && SigningEvidenceKey::verify(self::snapshotPayload($submission, $record), $record['integrity']);
    }

    public static function requiresFormSnapshot(FormSubmission $submission): bool
    {
        return isset($submission->evidence_chain_heads[(string) $submission->revision]['key_id'])
            || ($submission->revision > 0
                && (isset($submission->meta['signature_evidence']['integrity'])
                    || ! empty($submission->meta['signing_form_snapshots'])));
    }

    public static function verify(FormSubmission $submission, array $evidence): string
    {
        if (! array_key_exists('integrity', $evidence)) {
            return ($evidence['version'] ?? 1) >= 2 || array_key_exists('form_snapshot', $evidence)
                ? 'failed'
                : 'unavailable';
        }

        return is_array($evidence['integrity'])
            && SigningEvidenceKey::verify(self::payload($submission, $evidence), $evidence['integrity'])
                ? 'verified'
                : 'failed';
    }

    private static function payload(FormSubmission $submission, array $evidence): string
    {
        // Provider outcomes are appended asynchronously, after the ceremony.
        unset($evidence['integrity'], $evidence['seal']);

        return 'formy-signature-evidence-v1:' . FormSubmission::computeDocumentHash([
            'form_id' => (int) $submission->form_id,
            'reference' => $submission->public_id,
            'evidence' => $evidence,
        ]);
    }

    private static function snapshotPayload(FormSubmission $submission, array $record): string
    {
        unset($record['integrity']);

        return 'formy-signing-form-snapshot-v1:' . FormSubmission::computeDocumentHash([
            'submission_id' => (int) $submission->id,
            'revision' => (int) $submission->revision,
            'record' => $record,
        ]);
    }
}
