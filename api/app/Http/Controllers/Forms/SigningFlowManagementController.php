<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Service\Forms\Submissions\SigningFlowOperations;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Services\Signing\SigningArchiveBuilder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;
use ZipArchive;

/**
 * What an owner can do to a chain that is already running.
 *
 * Without these the dashboard is a window: the owner watches a document sit
 * with a manager who has left the company and can do nothing about it. Every
 * action here is deliberately restricted to steps that have *not* yet acted —
 * rewriting a decision somebody already made is forgery, not administration.
 */
class SigningFlowManagementController extends Controller
{
    /**
     * Nudge whoever the chain is currently waiting on.
     *
     * Manual rather than only automatic, because unsolicited reminder mail is
     * the single most common complaint about every product in this space. The
     * owner knows when a nudge is warranted; a cron job does not.
     */
    public function remind(Request $request, string $id, string $submissionId, SigningFlowOperations $operations)
    {
        [$form, $submission] = $this->resolve($id, $submissionId);
        $actor = $request->user();
        $formRevision = SubmissionRevision::formFromRequest($request);
        $submissionRevision = SubmissionRevision::fromOwnerRequest($request, $form, $submission);

        try {
            $result = $operations->remind($actor, $form, $submission->id, $formRevision, $submissionRevision);
        } catch (EntitlementException $exception) {
            if ($exception->failure !== EntitlementFailure::HistoryChanged) {
                throw $exception;
            }

            return $this->error([
                'code' => 'signing_reminder_conflict',
                'message' => trans('messages.signing.reminder_conflict'),
            ], 409)->header('Cache-Control', 'no-store');
        }

        return $this->acknowledge($result);
    }

    /**
     * Stop the chain for good.
     *
     * Cancelling kills every outstanding link immediately, which is the only
     * honest response to "we sent the wrong document": leaving live links to
     * a withdrawn contract is worse than the original mistake.
     */
    public function cancel(Request $request, string $id, string $submissionId, SigningFlowOperations $operations)
    {
        [$form, $submission] = $this->resolve($id, $submissionId);
        $actor = $request->user();
        $formRevision = SubmissionRevision::formFromRequest($request);
        $submissionRevision = SubmissionRevision::fromOwnerRequest($request, $form, $submission);

        try {
            $result = $operations->cancel($actor, $form, $submission->id, $formRevision, $submissionRevision);
        } catch (EntitlementException $exception) {
            if ($exception->failure !== EntitlementFailure::HistoryChanged) {
                throw $exception;
            }

            return $this->error([
                'code' => 'signing_cancellation_conflict',
                'message' => trans('messages.signing.cancellation_conflict'),
            ], 409)->header('Cache-Control', 'no-store');
        }

        return $this->acknowledge($result);
    }

    /**
     * Redirect a pending step to a different person.
     *
     * Only ever a step that has not acted. Changing the recipient of a
     * completed step would silently reattribute a decision to someone who
     * never made it.
     */
    public function reassign(Request $request, string $id, string $submissionId, string $participantId, SigningFlowOperations $operations)
    {
        [$form, $submission] = $this->resolve($id, $submissionId);

        return $this->acknowledge($operations->reassign(
            $request->user(),
            $form,
            $submission->id,
            SubmissionRevision::formFromRequest($request),
            SubmissionRevision::fromOwnerRequest($request, $form, $submission),
            SubmissionRevision::parse($participantId),
            $request->only(['email', 'name']),
        ));
    }

    /**
     * Send a corrected document back around the chain.
     *
     * The counterpart to a participant asking for changes: the owner fixes
     * what was wrong and restarts. Everyone who already acted did so on text
     * that no longer exists, so a fresh revision is issued rather than the old
     * approvals being silently reused.
     */
    public function resume(Request $request, string $id, string $submissionId, SigningFlowOperations $operations)
    {
        [$form, $submission] = $this->resolve($id, $submissionId);

        return $this->acknowledge($operations->resume(
            $request->user(),
            $form,
            $submission->id,
            SubmissionRevision::formFromRequest($request),
            SubmissionRevision::fromOwnerRequest($request, $form, $submission),
        ));
    }

    private function acknowledge(array $result)
    {
        return $this->success($result)->header('ETag', $result['data']['etag'])->header('Cache-Control', 'no-store');
    }

    /**
     * Every version of a routed document, as one download.
     *
     * A chain does not produce one artifact, it produces a sequence: the
     * response as it was submitted, then the same document again after each
     * signer acted on it. The dashboard could only ever hand over the last of
     * those, which is the version least useful in a dispute — "what did the
     * department head actually approve, before finance countersigned?" has no
     * answer if only the final state exists.
     */
    public function archive(Request $request, string $id, string $submissionId, SigningArchiveBuilder $builder)
    {
        [$form, $submission] = $this->resolve($id, $submissionId);

        if (! config('pdf.enabled', false)) {
            return $this->error(['message' => trans('messages.form_submission.pdf_unavailable')], 404);
        }

        $documents = $builder->documents($form, $submission);

        if ($documents === []) {
            return $this->error(['message' => trans('messages.form_submission.pdf_unavailable')], 502);
        }

        $filename = sprintf('%s-%d.zip', $form->slug ?: 'form', $submission->id);

        return $this->streamZip($documents, $filename);
    }

    /**
     * @param array<int,array{name:string,path:string,disk:string}> $documents
     */
    private function streamZip(array $documents, string $filename): StreamedResponse
    {
        $tempPath = tempnam(sys_get_temp_dir(), 'signing-archive-');
        // Scratch files outlive the request when the client disconnects
        // mid-download: PHP tears the script down and the cleanup at the end
        // of the stream never runs. Registered here so an abandoned download
        // cannot leave a full-size archive behind on every retry.
        $scratch = [$tempPath];
        register_shutdown_function(function () use (&$scratch) {
            foreach ($scratch as $path) {
                if (is_string($path) && is_file($path)) {
                    @unlink($path);
                }
            }
        });

        $zip = new ZipArchive();

        if ($zip->open($tempPath, ZipArchive::OVERWRITE | ZipArchive::CREATE) !== true) {
            Log::warning('signing.archive.zip_open_failed', ['path' => $tempPath]);

            abort(500, trans('messages.form_submission.pdf_unavailable'));
        }

        $manifest = [];
        foreach ($documents as $document) {
            $stream = Storage::disk($document['disk'])->readStream($document['path']);

            if ($stream === null || $stream === false) {
                throw new \RuntimeException('Cannot read a signing archive artifact.');
            }

            // Spooled to disk and added by path rather than read into a
            // string: `addFromString` holds every entry in memory until the
            // archive closes, so a chain of photo-heavy stages would peak at
            // the size of the whole download.
            $stagePath = tempnam(sys_get_temp_dir(), 'signing-stage-');
            $scratch[] = $stagePath;

            $target = fopen($stagePath, 'wb');

            if ($target !== false) {
                $copied = stream_copy_to_stream($stream, $target);
                fclose($target);
                if ($copied === false || ! $zip->addFile($stagePath, $document['name'])) {
                    throw new \RuntimeException('Cannot add a signing archive artifact.');
                }
                if (isset($document['evidence'])) {
                    if ($copied !== $document['evidence']['byte_length']
                        || ! hash_equals($document['evidence']['pdf_sha256'], hash_file('sha256', $stagePath))) {
                        throw new \RuntimeException('Signing archive artifact changed during export.');
                    }
                    $manifest[] = ['file' => $document['name']] + $document['evidence'];
                }
            } else {
                throw new \RuntimeException('Cannot create a signing archive temporary file.');
            }

            fclose($stream);
        }

        if ($manifest !== [] && ! $zip->addFromString('evidence-manifest.json', json_encode([
            'version' => 1,
            'algorithm' => 'sha256',
            'scope' => collect($documents)->contains('evidence.artifact_kind', 'original_pdf')
                ? 'original_and_generated_pdf_bytes'
                : 'generated_pdf_bytes',
            'notice' => 'Checksums establish file consistency, not signer identity, an independent timestamp, or CA certification.',
            'documents' => $manifest,
        ], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES))) {
            throw new \RuntimeException('Cannot add signing archive manifest.');
        }
        if (! $zip->close()) {
            throw new \RuntimeException('Cannot finalize signing archive.');
        }

        return response()->streamDownload(function () use ($tempPath) {
            $handle = fopen($tempPath, 'rb');
            if ($handle === false) {
                throw new \RuntimeException('Cannot read the completed signing archive.');
            }
            try {
                if (fpassthru($handle) === false) {
                    throw new \RuntimeException('Cannot stream the completed signing archive.');
                }
            } finally {
                fclose($handle);
            }
        }, $filename, [
            'Content-Type' => 'application/zip',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    private function resolve(string $id, string $submissionId): array
    {
        $form = Form::findOrFail((int) $id);
        $this->authorize('update', $form);

        $submission = $form->submissions()->findOrFail((int) $submissionId);
        $this->authorize('update', $submission);

        return [$form, $submission];
    }
}
