<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Forms\FormRevision;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Forms\Submissions\SubmissionTargetLock;
use App\Services\Pdf\SubmissionPdfFreshness;
use App\Services\Pdf\SubmissionPdfPathResolver;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\FormDocumentTemplate;
use App\Services\Signature\SignatureEvidenceIntegrity;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Every version of a routed document, as one download.
 *
 * A signing chain does not produce one artifact, it produces a sequence: the
 * response as the respondent submitted it, then the same document again after
 * each manager signed or approved it. The dashboard could only ever hand over
 * the last of those, which is the version an owner is least likely to be
 * asked for in a dispute — "what did the department head actually approve,
 * before finance countersigned it?" has no answer if only the final state
 * exists.
 *
 * Stored authenticated artifacts are exported independently of live answers.
 * Missing stages may only be generated for the current, unedited revision;
 * paused, abandoned or edited rounds export preserved bytes without
 * reconstructing history.
 */
class SigningArchiveBuilder
{
    public function __construct(
        private readonly SubmissionPdfRenderer $renderer,
    ) {
    }

    /**
     * @return array<int,array{name:string,path:string,disk:string}> in the
     *         order they should appear in the archive
     */
    public function documents(Form $form, FormSubmission $submission): array
    {
        return DB::transaction(function () use ($form, $submission) {
            $locked = SubmissionTargetLock::forId($submission->id);
            if ($locked === null || (int) $locked->form_id !== (int) $form->id) {
                throw new RuntimeException('Signing archive form binding failed.');
            }
            FormRevision::check($locked->form, FormRevision::parse($form->definition_revision));
            SubmissionRevision::check($locked, SubmissionRevision::parse($submission->submission_revision));
            $form = $locked->form;
            $documents = $this->buildDocuments($form, $locked);
            $submission->setRawAttributes($locked->getAttributes(), true);

            return $documents;
        });
    }

    private function buildDocuments(Form $form, FormSubmission $submission): array
    {
        $disk = (string) config('pdf.disk', config('filesystems.default'));
        $documents = $this->originalDocuments($submission);

        $artifacts = $submission->meta['signed_pdf_artifacts'] ?? [];
        if (! is_array($artifacts)) {
            throw new RuntimeException('Invalid signed PDF artifact records.');
        }
        foreach ($artifacts as $state => $artifact) {
            if (! is_array($artifact) || ($artifact['state_hash'] ?? null) !== $state
                || ! SignedPdfArtifact::verifyRecord($submission, $artifact)) {
                throw new RuntimeException('A stored signing artifact failed integrity verification.');
            }
            $documents[$state] = $this->artifactDocument($artifact);
        }

        // Stored artifacts authenticate independently of the live source.
        // Abandoning a correction does not restore its original answers.
        if (! $this->canGenerateCurrentStages($submission)) {
            return array_values($documents);
        }

        $lastDecidedOrder = $this->lastDecidedOrder($submission);
        foreach ($this->stages($submission) as $stage) {
            if (SignedPdfArtifact::appliesTo($submission)) {
                // Before the first decision, the current PDF is the original.
                // Creating stage-0 as well would produce different bytes for
                // the same state merely because an archive was requested.
                $isFinal = $lastDecidedOrder === null || $stage['order'] === $lastDecidedOrder;
                $scope = $isFinal ? null : $stage['order'];
                $state = SignedPdfArtifact::stateHash($submission, $scope);
                if (isset($documents[$state])) {
                    continue;
                }
                $artifact = app(SignedPdfArtifact::class)->ensure(
                    $form,
                    $submission,
                    $this->renderer,
                    $scope,
                );
                $documents[$state] = $this->artifactDocument($artifact);

                continue;
            }
            $path = $this->materialise($form, $submission, $disk, $stage);

            if ($path !== null) {
                $documents[] = ['name' => $stage['name'], 'path' => $path, 'disk' => $disk];
            }
        }

        return array_values($documents);
    }

    private function canGenerateCurrentStages(FormSubmission $submission): bool
    {
        if (! in_array($submission->routing_status, [
            null, FormSubmission::ROUTING_IN_PROGRESS, FormSubmission::ROUTING_COMPLETED,
        ], true)) {
            return false;
        }
        if (! SignedPdfArtifact::appliesTo($submission)) {
            return true;
        }

        $answersHash = FormSubmission::computeDocumentHash($submission->data);
        $snapshot = $submission->meta['signing_form_snapshots'][(string) $submission->revision] ?? null;
        if ($snapshot !== null) {
            if (! is_array($snapshot)
                || ! SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $snapshot)
                || ($snapshot['answers_sha256'] ?? null) !== $answersHash) {
                return false;
            }
        } elseif (SignatureEvidenceIntegrity::requiresFormSnapshot($submission)) {
            return false;
        }

        $evidence = $submission->meta['signature_evidence'] ?? null;
        if (is_array($evidence)
            && (($submission->revision === 0 && ($evidence['document_hash'] ?? null) !== $answersHash)
                || SignatureEvidenceIntegrity::verify($submission, $evidence) === 'failed')) {
            return false;
        }

        return $submission->routing_status === null || SigningChainEvidence::verify($submission)['intact'];
    }

    private function originalDocuments(FormSubmission $submission): array
    {
        $documents = [];
        $snapshots = $submission->meta['signing_form_snapshots'] ?? [];
        if (! is_array($snapshots)) {
            throw new RuntimeException('Invalid original PDF snapshot records.');
        }
        foreach ($snapshots as $revision => $record) {
            $template = $record['form']['document_template'] ?? null;
            if (! is_array($template)) {
                continue;
            }
            $context = clone $submission;
            $context->revision = (int) $revision;
            if (! SignatureEvidenceIntegrity::verifyFormSnapshot($context, $record)) {
                throw new RuntimeException('The original PDF snapshot failed integrity verification.');
            }
            $documents['source-'.$template['sha256']] = $this->originalDocument($template, (int) $revision);
        }
        $evidence = $submission->meta['signature_evidence'] ?? null;
        $template = $evidence['form_snapshot']['document_template'] ?? null;
        if (is_array($template) && ! isset($documents['source-'.$template['sha256']])) {
            if (SignatureEvidenceIntegrity::verify($submission, $evidence) !== 'verified') {
                throw new RuntimeException('The original PDF evidence failed integrity verification.');
            }
            $documents['source-'.$template['sha256']] = $this->originalDocument($template, 0);
        }

        return $documents;
    }

    private function originalDocument(array $template, int $revision): array
    {
        FormDocumentTemplate::readSource($template);

        return [
            'name' => 'original-sources/'.$template['sha256'].'.pdf',
            'path' => FormDocumentTemplate::path($template['source_form_id'], $template['source_id']),
            'disk' => $template['disk'],
            'evidence' => [
                'artifact_kind' => 'original_pdf',
                'pdf_sha256' => $template['sha256'],
                'byte_length' => $template['byte_length'],
                'revision' => $revision,
                'provenance' => 'signing_snapshot_source',
            ],
        ];
    }

    private function artifactDocument(array $artifact): array
    {
        return [
            'name' => sprintf('revision-%d/%s-%s.pdf', $artifact['revision'], $artifact['scope'], $artifact['state_hash']),
            'path' => $artifact['path'],
            'disk' => $artifact['disk'],
            'evidence' => array_intersect_key($artifact, array_flip([
                'pdf_sha256', 'answers_sha256', 'byte_length', 'generated_at', 'recorded_at', 'provenance', 'revision', 'scope',
            ])),
        ];
    }

    /**
     * The points in the document's life worth keeping a copy of.
     *
     * Stage zero is the response as submitted. After that, one entry per
     * routing order that actually recorded a decision — a stage nobody has
     * reached yet has no document to show, and a copy-only stage records
     * nothing, so neither produces a file.
     *
     * @return array<int,array{order:int,name:string}>
     */
    private function stages(FormSubmission $submission): array
    {
        $stages = [[
            'order' => 0,
            'name' => sprintf('01-%s.pdf', Str::slug(trans('messages.signing.archive_original')) ?: 'original'),
        ]];

        if ($submission->routing_status === null) {
            return $stages;
        }

        $decided = $submission->participants()
            ->where('revision', $submission->revision)
            ->whereNotNull('decision')
            ->where('action', '!=', FormSigningStep::ACTION_CC)
            ->orderBy('routing_order')
            ->get()
            ->groupBy('routing_order');

        $index = 1;

        foreach ($decided as $order => $participants) {
            $index++;

            $stages[] = [
                'order' => (int) $order,
                'name' => sprintf(
                    '%02d-%s.pdf',
                    $index,
                    $this->stageSlug($participants) ?: 'stage-' . $order,
                ),
            ];
        }

        return $stages;
    }

    /**
     * @param \Illuminate\Support\Collection<int,FormSubmissionParticipant> $participants
     */
    private function stageSlug($participants): string
    {
        return Str::slug(
            $participants
                ->map(fn (FormSubmissionParticipant $p) => $p->label ?: $p->name ?: $p->email)
                ->filter()
                ->implode('-')
        );
    }

    /**
     * Render a stage if it is not already on disk, and hand back its path.
     *
     * A stage that cannot be rendered is skipped rather than failing the
     * whole download: one unrenderable step must not withhold the other
     * versions of a document somebody needs.
     *
     * @param array{order:int,name:string} $stage
     */
    private function materialise(Form $form, FormSubmission $submission, string $disk, array $stage): ?string
    {
        // The final state is the artifact the rest of the product already
        // maintains, so it is reused rather than rendered a second time under
        // a different name.
        $isFinalState = $stage['order'] !== 0 && $stage['order'] === $this->lastDecidedOrder($submission);

        $path = $isFinalState
            ? SubmissionPdfPathResolver::pathFor($form, $submission)
            : SubmissionPdfPathResolver::stagePathFor($form, $submission, $submission->revision, $stage['order']);

        $stale = $isFinalState
            ? SubmissionPdfFreshness::isStale($submission, $disk, $path)
            : ! Storage::disk($disk)->exists($path);

        if (! $stale) {
            return $path;
        }

        try {
            $bytes = $this->renderer->renderSubmission(
                $form,
                $submission,
                $isFinalState ? null : $stage['order'],
            );
        } catch (\Throwable $exception) {
            Log::warning('signing.archive.stage_render_failed', [
                'submission_id' => $submission->id,
                'routing_order' => $stage['order'],
                'error' => $exception->getMessage(),
            ]);

            return Storage::disk($disk)->exists($path) ? $path : null;
        }

        if ($isFinalState) {
            return app(\App\Services\Pdf\SubmissionPdfCache::class)->store($form, $submission, $bytes);
        }

        if (!Storage::disk($disk)->put($path, $bytes, ['visibility' => 'private'])) {
            throw new RuntimeException('Cannot persist the rendered signing stage.');
        }

        return $path;
    }

    private function lastDecidedOrder(FormSubmission $submission): ?int
    {
        $order = $submission->participants()
            ->where('revision', $submission->revision)
            ->whereNotNull('decision')
            ->where('action', '!=', FormSigningStep::ACTION_CC)
            ->max('routing_order');

        return $order === null ? null : (int) $order;
    }
}
