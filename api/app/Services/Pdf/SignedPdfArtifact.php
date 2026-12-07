<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\FormBrand;
use App\Service\Forms\RepeaterSnapshot;
use App\Service\Forms\FormRevision;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Forms\Submissions\SubmissionTargetLock;
use App\Services\Signature\SignatureEvidenceIntegrity;
use App\Services\Signing\SigningChainEvidence;
use App\Services\Signing\SigningEvidenceKey;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * Preserves a generated rendition, not a claim that the signer signed PDF bytes.
 * The answer digest remains separate from the digest of the completed PDF.
 */
final class SignedPdfArtifact
{
    /** Records a repair replaced, kept for the audit trail and for verifying copies already delivered. */
    public const SUPERSEDED_META_KEY = 'signed_pdf_artifacts_superseded';

    public static function appliesTo(FormSubmission $submission): bool
    {
        return (bool) $submission->is_signed || $submission->routing_status !== null;
    }

    public function ensure(
        Form $form,
        FormSubmission $submission,
        SubmissionPdfRenderer $renderer,
        ?int $upToRoutingOrder = null,
    ): array {
        return DB::transaction(function () use ($form, $submission, $renderer, $upToRoutingOrder) {
            $locked = $this->lock($form, $submission);
            $form = $locked->form;
            $this->assertEvidenceIntact($locked);

            $state = self::stateHash($locked, $upToRoutingOrder);
            $records = $locked->meta['signed_pdf_artifacts'] ?? [];
            if (! is_array($records)) {
                throw new RuntimeException('Invalid signed PDF artifact records.');
            }
            if (array_key_exists($state, $records)) {
                $record = $records[$state];
                if (! is_array($record) || ($record['state_hash'] ?? null) !== $state
                    || ! self::verifyRecord($locked, $record)) {
                    throw new RuntimeException('Signed PDF artifact integrity failed; restore the original bytes.');
                }
            } else {
                $rendition = $this->render($form, $locked, $renderer, $upToRoutingOrder, true);
                $record = $this->store($form, $locked, $state, $upToRoutingOrder, $rendition);
                $records[$state] = $record;
                $meta = $locked->meta ?? [];
                $meta['signed_pdf_artifacts'] = $records;
                $locked->meta = $meta;
            }

            if ($upToRoutingOrder === null) {
                $locked->pdf_path = $record['path'];
            }
            $locked->save();
            $submission->setRawAttributes($locked->getAttributes(), true);

            return $record;
        });
    }

    /**
     * Re-render the recorded PDF of a state whose bytes are known to be
     * incomplete (images that failed to load when it was rendered), and make
     * the new rendition the state's record.
     *
     * Only the rendition is replaced, never what was signed: the state must
     * still be the submission's current one for the record's scope, and its
     * evidence must verify exactly as it does for ensure(). The replaced
     * record stays in `signed_pdf_artifacts_superseded`, intact and still
     * authenticated by its own integrity, with its bytes left in storage, so
     * a copy that was already delivered still verifies; the new record names
     * it under `repair.supersedes`, inside what its own integrity covers.
     *
     * $accept vets the new bytes before anything is written; a rendition it
     * refuses, or one identical to the recorded bytes, replaces nothing.
     *
     * @param  callable(string): bool  $accept
     */
    public function repair(
        Form $form,
        FormSubmission $submission,
        SubmissionPdfRenderer $renderer,
        string $state,
        string $reason,
        callable $accept,
    ): array {
        return DB::transaction(function () use ($form, $submission, $renderer, $state, $reason, $accept) {
            $locked = $this->lock($form, $submission);
            $form = $locked->form;
            $records = $locked->meta['signed_pdf_artifacts'] ?? [];
            $old = is_array($records) ? ($records[$state] ?? null) : null;
            if (! is_array($old) || ($old['state_hash'] ?? null) !== $state || ! self::verifyRecord($locked, $old)) {
                throw new RuntimeException('Only an intact signed PDF record can be repaired.');
            }
            $scope = ($old['scope'] ?? null) === 'current' ? null
                : (preg_match('/^stage-(\d+)$/', (string) ($old['scope'] ?? ''), $match) ? (int) $match[1] : false);
            if ($scope === false || self::stateHash($locked, $scope) !== $state) {
                throw new RuntimeException('The signed PDF record is not of the submission\'s current state.');
            }
            $this->assertEvidenceIntact($locked);

            $rendition = $this->render($form, $locked, $renderer, $scope, false);
            if (hash_equals($old['pdf_sha256'], hash('sha256', $rendition['bytes']))) {
                throw new RuntimeException('The re-rendered PDF is identical to the recorded one.');
            }
            if (! $accept($rendition['bytes'])) {
                throw new RuntimeException('The re-rendered PDF was not accepted; nothing was replaced.');
            }
            $record = $this->store($form, $locked, $state, $scope, $rendition, ['repair' => [
                'reason' => $reason,
                'repaired_at' => now()->toIso8601String(),
                'supersedes' => [
                    'pdf_sha256' => $old['pdf_sha256'],
                    'path' => $old['path'],
                    'provenance' => $old['provenance'] ?? null,
                    'generated_at' => $old['generated_at'] ?? null,
                ],
            ]]);

            $meta = $locked->meta ?? [];
            $superseded = $meta[self::SUPERSEDED_META_KEY] ?? [];
            $superseded[] = $old;
            $meta[self::SUPERSEDED_META_KEY] = $superseded;
            $records[$state] = $record;
            $meta['signed_pdf_artifacts'] = $records;
            $locked->meta = $meta;
            if ($scope === null) {
                $locked->pdf_path = $record['path'];
            }
            $locked->save();
            $submission->setRawAttributes($locked->getAttributes(), true);

            return $record;
        });
    }

    /**
     * The form as the signer saw it, when the signing revision recorded one.
     * Only an array is a snapshot: anything else renders as the legacy
     * reconstruction it is, never labelled as signing-time.
     */
    public static function signingFormSnapshot(FormSubmission $submission): ?array
    {
        $meta = is_array($submission->meta) ? $submission->meta : [];
        $snapshot = $meta['signing_form_snapshots'][(string) $submission->revision]['form']
            ?? ($submission->revision === 0 ? ($meta['signature_evidence']['form_snapshot'] ?? null) : null);

        return is_array($snapshot) ? $snapshot : null;
    }

    /**
     * The PDF of the locked submission's state, rendered as its signer saw
     * the form, or the legacy PDF already on file when that is all there is.
     *
     * @return array{bytes: string, provenance: string, captured: bool}
     */
    private function render(
        Form $form,
        FormSubmission $locked,
        SubmissionPdfRenderer $renderer,
        ?int $upToRoutingOrder,
        bool $mayCaptureLegacy,
    ): array {
        $renderForm = clone $form;
        $renderForm->document_template = null;
        $snapshot = self::signingFormSnapshot($locked);
        if ($snapshot !== null) {
            // It already wears the brand the signer saw.
            FormBrand::freeze($renderForm->forceFill($snapshot));
        }
        $disk = (string) config('pdf.disk', config('filesystems.default'));
        $legacyPath = $upToRoutingOrder === null ? (string) $locked->pdf_path : '';
        $captureLegacy = $mayCaptureLegacy && $snapshot === null && $legacyPath !== ''
            && ! SubmissionPdfFreshness::isStale($locked, $disk, $legacyPath);
        if ($captureLegacy) {
            $bytes = Storage::disk($disk)->get($legacyPath);
            $provenance = 'legacy_pdf_capture';
        } else {
            $provenance = $snapshot === null ? 'legacy_reconstruction' : 'signing_snapshot';
            if ($snapshot === null) {
                $renderForm->title = trans('messages.signature_verification.reconstructed_pdf') . ': ' . $renderForm->title;
            }
            $renderSubmission = clone $locked;
            $renderSubmission->setRelation('form', $renderForm);
            if (is_array($snapshot)) {
                // The PDF model prefers repeater meta over form properties.
                // Only the authenticated snapshot may supply signed wording,
                // including legacy labels already pinned into its properties.
                $renderMeta = $renderSubmission->meta ?? [];
                $properties = array_map(function (array $property) {
                    // Routed legacy snapshots pin recorded group settings
                    // alongside their child definitions inside `repeater`.
                    foreach (['entry_label', 'total_field', 'total_label'] as $key) {
                        if (array_key_exists($key, $property['repeater'] ?? [])) {
                            $property[$key] = $property['repeater'][$key];
                        }
                    }

                    return $property;
                }, $snapshot['properties'] ?? []);
                $renderMeta[RepeaterSnapshot::META_KEY] = RepeaterSnapshot::capture($properties);
                $renderSubmission->meta = $renderMeta;
            }
            $bytes = $renderer->renderSubmission($renderForm, $renderSubmission, $upToRoutingOrder);
        }
        if (! str_starts_with($bytes, '%PDF-')) {
            throw new RuntimeException('The PDF renderer did not produce a PDF.');
        }

        return ['bytes' => $bytes, 'provenance' => $provenance, 'captured' => $captureLegacy];
    }

    /**
     * Persist a rendition and return its signed record.
     *
     * @param  array{bytes: string, provenance: string, captured: bool}  $rendition
     */
    private function store(Form $form, FormSubmission $locked, string $state, ?int $upToRoutingOrder, array $rendition, array $extra = []): array
    {
        $bytes = $rendition['bytes'];
        $disk = (string) config('pdf.disk', config('filesystems.default'));
        $digest = hash('sha256', $bytes);
        $record = [
            'version' => 1,
            'submission_id' => (int) $locked->id,
            'revision' => (int) $locked->revision,
            'scope' => $upToRoutingOrder === null ? 'current' : 'stage-' . $upToRoutingOrder,
            'state_hash' => $state,
            'answers_sha256' => FormSubmission::computeDocumentHash($locked->data),
            'pdf_sha256' => $digest,
            'byte_length' => strlen($bytes),
            'generated_at' => $rendition['captured'] ? null : now()->toIso8601String(),
            'recorded_at' => now()->toIso8601String(),
            'provenance' => $rendition['provenance'],
            'disk' => $disk,
            'path' => sprintf(
                'forms/%d/submissions/%d/evidence/%s-%s.pdf',
                $form->id,
                $locked->id,
                $state,
                $digest,
            ),
        ] + $extra;
        $record['integrity'] = SigningEvidenceKey::sign(self::recordPayload($record));
        $storage = Storage::disk($disk);
        if ($storage->exists($record['path'])) {
            if (! hash_equals($digest, hash('sha256', $storage->get($record['path'])))) {
                throw new RuntimeException('An existing signed PDF object does not match its digest.');
            }
        } elseif (! $storage->put($record['path'], $bytes, ['visibility' => 'private'])) {
            throw new RuntimeException('Cannot persist signed PDF artifact.');
        }

        return $record;
    }

    private function lock(Form $form, FormSubmission $submission): FormSubmission
    {
        $locked = SubmissionTargetLock::forId($submission->id);
        if ($locked === null || (int) $locked->form_id !== (int) $form->id) {
            throw new RuntimeException('Signed PDF form binding failed.');
        }
        FormRevision::check($locked->form, FormRevision::parse($form->definition_revision));
        SubmissionRevision::check($locked, SubmissionRevision::parse($submission->submission_revision));
        if ((int) $locked->revision !== (int) $submission->revision) {
            throw new RuntimeException('The signing revision changed during PDF generation; retry the request.');
        }
        $locked->load('participants');

        return $locked;
    }

    public static function stateHash(FormSubmission $submission, ?int $upToRoutingOrder = null): string
    {
        $participants = $submission->participants()
            ->where('revision', $submission->revision)
            ->whereNotNull('decision')
            ->when($upToRoutingOrder !== null, fn ($query) => $query->where('routing_order', '<=', $upToRoutingOrder))
            ->orderBy('id')
            ->get()
            ->map(fn ($participant) => [
                'id' => $participant->id,
                'tip' => $participant->evidence_chain_tip,
                'decision' => $participant->decision,
                'signature' => $participant->signature,
                'content_hash' => $participant->content_hash,
            ])->all();

        $evidence = $submission->meta['signature_evidence'] ?? null;
        if (is_array($evidence)) {
            unset($evidence['seal']);
        }

        return FormSubmission::computeDocumentHash([
            'submission_id' => (int) $submission->id,
            'revision' => (int) $submission->revision,
            'scope' => $upToRoutingOrder,
            'data' => $submission->data,
            'evidence' => $evidence,
            'form_snapshot' => $submission->meta['signing_form_snapshots'][(string) $submission->revision] ?? null,
            'participants' => $participants,
        ]);
    }

    public static function verifyRecord(FormSubmission $submission, array $record): bool
    {
        if (! self::authenticatesRecord($submission, $record)) {
            return false;
        }
        $disk = Storage::disk($record['disk']);
        if (! $disk->exists($record['path'])) {
            return false;
        }

        $stream = $disk->readStream($record['path']);
        if (! is_resource($stream)) {
            throw new RuntimeException('Cannot read the signed PDF artifact.');
        }
        try {
            $hash = hash_init('sha256');
            $length = hash_update_stream($hash, $stream);

            return $length === $record['byte_length']
                && hash_equals($record['pdf_sha256'], hash_final($hash));
        } finally {
            fclose($stream);
        }
    }

    public static function readCurrentBytes(FormSubmission $submission): string
    {
        $state = self::stateHash($submission);
        $record = $submission->meta['signed_pdf_artifacts'][$state] ?? null;
        if (! is_array($record) || ($record['state_hash'] ?? null) !== $state
            || ! self::authenticatesRecord($submission, $record)) {
            throw new RuntimeException('The current signed PDF has no authenticated artifact.');
        }
        $bytes = Storage::disk($record['disk'])->get($record['path']);
        if (! is_string($bytes) || strlen($bytes) !== $record['byte_length']
            || ! hash_equals($record['pdf_sha256'], hash('sha256', $bytes))) {
            throw new RuntimeException('Signed PDF bytes failed integrity verification.');
        }

        return $bytes;
    }

    public static function verification(FormSubmission $submission, ?string $pdfHash = null): array
    {
        $records = $submission->meta['signed_pdf_artifacts'] ?? [];
        if ($records === []) {
            return ['status' => 'unavailable', 'pdf_sha256' => null, 'matches_supplied_pdf' => null];
        }
        $state = self::stateHash($submission);
        $record = is_array($records) ? ($records[$state] ?? null) : null;
        if ($record === null) {
            return ['status' => 'unavailable', 'pdf_sha256' => null, 'matches_supplied_pdf' => null];
        }
        $valid = is_array($record) && ($record['state_hash'] ?? null) === $state
            && self::verifyRecord($submission, $record);
        $matches = $pdfHash !== null
            ? $valid && hash_equals($record['pdf_sha256'], strtolower($pdfHash))
            : null;
        // A copy delivered before a repair re-rendered this state.
        $supersededMatch = $valid && $matches === false
            && self::supersededRecord($submission, $state, strtolower((string) $pdfHash)) !== null;

        return [
            'status' => $valid ? 'verified' : 'failed',
            'pdf_sha256' => $valid ? $record['pdf_sha256'] : null,
            'provenance' => $valid ? ($record['provenance'] ?? null) : null,
            'repaired_at' => $valid ? ($record['repair']['repaired_at'] ?? null) : null,
            'matches_supplied_pdf' => $supersededMatch ? true : $matches,
            'supplied_pdf_superseded' => $pdfHash !== null ? $supersededMatch : null,
        ];
    }

    /** The authenticated record a repair replaced for $state with these bytes, if any. */
    private static function supersededRecord(FormSubmission $submission, string $state, string $pdfHash): ?array
    {
        $superseded = $submission->meta[self::SUPERSEDED_META_KEY] ?? [];
        if (! is_array($superseded) || $pdfHash === '') {
            return null;
        }
        foreach ($superseded as $old) {
            if (is_array($old) && ($old['state_hash'] ?? null) === $state
                && is_string($old['pdf_sha256'] ?? null) && hash_equals($old['pdf_sha256'], $pdfHash)
                && self::verifyRecord($submission, $old)) {
                return $old;
            }
        }

        return null;
    }

    private function assertEvidenceIntact(FormSubmission $submission): void
    {
        $snapshot = $submission->meta['signing_form_snapshots'][(string) $submission->revision] ?? null;
        if ($snapshot === null && SignatureEvidenceIntegrity::requiresFormSnapshot($submission)) {
            throw new RuntimeException('The authenticated form snapshot for this signing revision is missing.');
        }
        if ($snapshot !== null
            && (! is_array($snapshot) || ! SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $snapshot))) {
            throw new RuntimeException('Cannot generate a signed PDF from an altered revision snapshot.');
        }
        $evidence = $submission->meta['signature_evidence'] ?? null;
        if (is_array($evidence)
            && (! is_string($evidence['document_hash'] ?? null)
                || SignatureEvidenceIntegrity::verify($submission, $evidence) === 'failed')) {
            throw new RuntimeException('Cannot generate a signed PDF from altered signature evidence.');
        }
        $chain = $submission->routing_status !== null ? SigningChainEvidence::verify($submission) : null;
        if ($chain !== null && ! $chain['intact'] && ($chain['reason'] ?? null) !== 'content_changed') {
            throw new RuntimeException('Cannot generate a signed PDF from an altered signing chain.');
        }

        // Nothing that was sealed has been broken: what still differs is the
        // answers, changed after they were signed - an owner's or respondent's
        // edit, or a correction before a signing round's next revision
        // (FORMY-PHP-4T/4V). Evidence from before seals existed, which verifies
        // as 'unavailable' rather than 'verified', is read the same way: its
        // answers hash is all there is to compare.
        $answers = FormSubmission::computeDocumentHash($submission->data);
        if ((is_array($snapshot) && ($snapshot['answers_sha256'] ?? null) !== $answers)
            || ($chain !== null && ! $chain['intact'])
            || (is_array($evidence) && $submission->revision === 0 && ! hash_equals($evidence['document_hash'], $answers))) {
            throw new SignedResponseAmendedException();
        }
    }

    private static function recordPayload(array $record): string
    {
        unset($record['integrity']);

        return 'formy-signed-pdf-v1:' . FormSubmission::computeDocumentHash($record);
    }

    private static function authenticatesRecord(FormSubmission $submission, array $record): bool
    {
        return ($record['submission_id'] ?? null) === (int) $submission->id
            && is_array($record['integrity'] ?? null)
            && SigningEvidenceKey::verify(self::recordPayload($record), $record['integrity']);
    }
}
