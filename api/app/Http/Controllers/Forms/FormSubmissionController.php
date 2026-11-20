<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Middleware\AcceptsJsonMiddleware;
use App\Http\Requests\AnswerFormRequest;
use App\Http\Requests\FormSubmissionExportRequest;
use App\Http\Resources\FormSubmissionResource;
use App\Http\Resources\ExportJobStatusResource;
use App\Jobs\Form\ExportFormSubmissionsJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\DeleteFormSubmission;
use App\Service\Forms\ExternalSubmissionFileLinkPolicy;
use App\Service\Forms\FormExportService;
use App\Service\Forms\SubmissionExportQuery;
use App\Service\Forms\SubmissionExportRowMode;
use App\Service\Forms\SubmissionExportWriter;
use App\Service\Forms\SubmissionArchiveWriter;
use App\Service\Storage\ContentDispositionBuilder;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\FilenameUrlEncoder;
use App\Services\Pdf\SubmissionPdfFreshness;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SignedResponseAmendedException;
use App\Services\Pdf\SubmissionPdfPathResolver;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\URL;
use Illuminate\Http\Request;
use Throwable;
use App\Models\User;
use App\Service\Forms\Submissions\FormSubmissionOperations;
use App\Service\Forms\Submissions\SubmissionRevision;

class FormSubmissionController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth', ['except' => ['submissionFile', 'submissionPdf', 'exportDownload']]);
        $this->middleware('signed.public', ['only' => ['submissionFile', 'submissionPdf', 'exportDownload']]);
    }

    public function submissions(Form $form)
    {
        $this->authorize('view', $form);

        // Participants are eager-loaded because the resource reads them for
        // every routed row. Without this a dashboard page of a signing-enabled
        // form issues one extra query per submission — up to a hundred.
        // Payments too: the table shows where each response's payment stands.
        $query = SubmissionExportQuery::forForm($form, [], request('search'), request('status', 'all'), self::paymentFilter())
            ->with(['form', 'participants', 'payment.paidAttempt', 'payment.issueAttempts']);

        // Use configurable per_page, default to 50 for better performance
        $perPage = min((int) request()->get('per_page', 100), 100);

        return FormSubmissionResource::collection($query->paginate($perPage));
    }

    public function show(Request $request, Form $form, $submission_id, FormSubmissionOperations $operations)
    {
        $actor = $request->user();
        abort_unless($actor instanceof User, 403);
        $submission = $operations->read($actor, $form, SubmissionRevision::parse($submission_id));

        return $this->success(['data' => new FormSubmissionResource($submission)])
            ->header('ETag', $submission->submissionEtag())
            ->header('Cache-Control', 'private, no-store');
    }

    public function update(AnswerFormRequest $request, Form $form, $submission_id, FormSubmissionOperations $operations)
    {
        $submission = $form->submissions()->where('id', $submission_id)->firstOrFail();
        $submission->setRelation('form', $form);
        $this->authorize('update', $submission);

        $actor = $request->user();
        abort_unless($actor instanceof User, 403);
        $submission = $operations->replace(
            $actor,
            $form,
            $submission->id,
            SubmissionRevision::formFromRequest($request),
            SubmissionRevision::fromOwnerRequest($request, $form, $submission),
            $request->validated(),
        );
        $data = new FormSubmissionResource($submission);

        return $this->success([
            'message' => trans('messages.form_submission.updated'),
            'data' => $data,
        ])->header('ETag', $submission->submissionEtag())->header('Cache-Control', 'private, no-store');
    }

    // ===== EXPORT METHODS =====

    public function export(FormSubmissionExportRequest $request, Form $form, FormExportService $exportService)
    {
        $this->authorize('view', $form);

        $displayColumns = array_map(fn ($value) => (bool) $value, $request->validated('columns'));
        $submissionIds = $request->input('submissionIds') ?? [];
        $format = $request->input('format', 'csv');
        $search = $request->input('search');
        $status = $request->input('status', 'all');
        $paymentStatus = $request->validated('payment_status') ?? 'all';
        $itemGroupId = SubmissionExportRowMode::groupFrom($request->all());
        $pdfNames = $request->validated('pdf_names') ?? SubmissionArchiveWriter::PDF_NAMES_REFERENCE;
        $submissionCount = SubmissionExportQuery::forForm($form, $submissionIds, $search, $status, $paymentStatus)->count();

        if ($submissionCount === 0) {
            return $this->error(['message' => trans('messages.form_submission.export_empty')], 422);
        }
        if ($format === 'pdf_zip' && !SubmissionArchiveWriter::supportsPdf()) {
            return $this->error(['message' => trans('messages.form_submission.pdf_unavailable')], 422);
        }

        // Check if we should process asynchronously
        if (str_ends_with($format, '_zip') || $exportService->shouldExportAsync($form, $submissionCount)) {
            return $this->startAsyncExport($form, $displayColumns, $submissionIds, $exportService, $format, $search, $status, $itemGroupId, $pdfNames, $paymentStatus);
        }

        // Process synchronously for small exports
        return $this->processSyncExport($form, $displayColumns, $submissionIds, $format, $search, $status, $itemGroupId, $paymentStatus);
    }

    public function exportStatus(Form $form, string $jobId, FormExportService $exportService)
    {
        $this->authorize('view', $form);

        $cacheKey = $exportService->getCacheKey($jobId);
        $jobData = Cache::get($cacheKey);

        if (!$jobData || (int) ($jobData['form_id'] ?? 0) !== (int) $form->id || (int) ($jobData['user_id'] ?? 0) !== (int) Auth::id()) {
            return $this->error([
                'message' => trans('messages.form_submission.export_not_found')
            ], 404);
        }

        // Add job_id to the response data
        $jobData['job_id'] = $jobId;

        return new ExportJobStatusResource($jobData);
    }

    private function startAsyncExport(Form $form, array $displayColumns, array $submissionIds, FormExportService $exportService, string $format, ?string $search, string $status, ?string $itemGroupId = null, string $pdfNames = SubmissionArchiveWriter::PDF_NAMES_REFERENCE, string $paymentStatus = 'all')
    {
        $jobId = $exportService->initializeAsyncExport($form, Auth::id());

        ExportFormSubmissionsJob::dispatch($form, $displayColumns, $submissionIds, $jobId, Auth::id(), $format, $search, $status, app()->getLocale(), $itemGroupId, $pdfNames, $paymentStatus);

        return $this->success([
            'message' => trans('messages.form_submission.export_started'),
            'job_id' => $jobId,
            'is_async' => true
        ]);
    }

    private function processSyncExport(Form $form, array $displayColumns, array $submissionIds, string $format, ?string $search, string $status, ?string $itemGroupId = null, string $paymentStatus = 'all')
    {
        $artifact = app(SubmissionExportWriter::class)->write($form, $displayColumns, $submissionIds, $format, $search, $status, null, null, $itemGroupId, SubmissionArchiveWriter::PDF_NAMES_REFERENCE, $paymentStatus);
        $name = $form->slug . '-' . trans('messages.form_submission.sync_export_filename_suffix') . '.' . SubmissionExportWriter::FORMATS[$format][0];
        return response()->streamDownload(function () use ($artifact) {
            try {
                $stream = fopen($artifact['path'], 'rb');
                try {
                    fpassthru($stream);
                } finally {
                    fclose($stream);
                }
            } finally {
                File::deleteDirectory($artifact['directory']);
            }
        }, $name, [
            'Content-Type' => SubmissionExportWriter::FORMATS[$format][1],
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    public function exportDownload(Form $form, string $jobId, FormExportService $exportService)
    {
        $data = Cache::get($exportService->getCacheKey($jobId));
        abort_unless($data && (int) $data['form_id'] === (int) $form->id && $data['status'] === 'completed', 404);
        $user = \App\Models\User::find($data['user_id']);
        abort_unless($user, 403);
        Gate::forUser($user)->authorize('view', $form);
        $disk = Storage::disk($data['disk']);
        abort_unless($disk->exists($data['file_path']), 404);
        $stream = $disk->readStream($data['file_path']);
        abort_unless(is_resource($stream), 502);
        return response()->streamDownload(function () use ($stream) {
            try {
                fpassthru($stream);
            } finally {
                fclose($stream);
            }
        }, $data['file_name'], [
            'Content-Type' => SubmissionExportWriter::FORMATS[$data['format']][1],
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /**
     * Formy — mint a fresh short-lived signed URL for a submission file.
     *
     * The URLs embedded in the submissions listing expire after a few
     * minutes, so a dashboard tab left open long enough ends up holding dead
     * links. Rather than widen that TTL (the links are shared by export/
     * integration payloads too), the submissions table re-mints on demand
     * right before it previews or downloads a file.
     *
     * Authorization mirrors the listing itself: anyone who can `view` the
     * form can mint a link for its submission files.
     */
    public function submissionFileLink(Form $form, Request $request)
    {
        $this->authorize('view', $form);

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
        ]);

        $filename = FilenameUrlEncoder::isEncoded($validated['name'])
            ? FilenameUrlEncoder::decode($validated['name'])
            : $validated['name'];

        // Path separators never appear in a stored filename; anything else is
        // left to `Storage::exists()` so legacy uploads with unusual
        // characters stay reachable.
        if ($filename === '' || preg_match('#[/\\\\]#', $filename) === 1) {
            return $this->error([
                'message' => trans('messages.form_submission.file_not_found'),
            ], 404);
        }

        $filePath = FileUploadPathService::getFileUploadPath($form->id, $filename);

        if (! Storage::exists($filePath)) {
            return $this->error([
                'message' => trans('messages.form_submission.file_not_found'),
            ], 404);
        }

        // Match the window the submission resource itself signs with, so a
        // re-minted link is never shorter-lived than the one it replaces.
        $workspace = $form->workspace;
        $expiresAt = $workspace
            ? app(ExternalSubmissionFileLinkPolicy::class)->expiresAt($workspace)
            : now()->addHours(ExternalSubmissionFileLinkPolicy::DEFAULT_EXPIRATION_HOURS);

        return $this->success([
            'url' => URL::temporaryPublicSignedRoute(
                'open.forms.submissions.file',
                $expiresAt,
                [$form->id, FilenameUrlEncoder::encode($filename)]
            ),
            'expires_in' => now()->diffInSeconds($expiresAt),
        ]);
    }

    public function submissionFile(Form $form, $filename)
    {
        // Decode the base64url encoded filename
        // See: https://github.com/OpnForm/OpnForm/issues/1024
        $decodedFilename = FilenameUrlEncoder::decode($filename);

        // Build the full storage path
        $filePath = FileUploadPathService::getFileUploadPath($form->id, $decodedFilename);

        if (! Storage::exists($filePath)) {
            return $this->error([
                'message' => trans('messages.form_submission.file_not_found'),
            ], 404);
        }

        if (config('filesystems.default') !== 's3') {
            return response()->download(
                Storage::path($filePath),
                basename($filePath),
                [
                    'Content-Type' => 'application/octet-stream',
                    'X-Content-Type-Options' => 'nosniff',
                    'Content-Disposition' => ContentDispositionBuilder::attachment(basename($filePath))
                ]
            );
        }

        // Force download on S3 as well
        return redirect(
            Storage::temporaryUrl(
                $filePath,
                now()->addMinute(),
                [
                    'ResponseContentDisposition' => ContentDispositionBuilder::attachment(basename($filePath)),
                    'ResponseContentType' => 'application/octet-stream'
                ]
            )
        );
    }

    public function destroy(Request $request, Form $form, $submission_id, DeleteFormSubmission $deleteSubmission)
    {
        $this->authorize('delete', $form);

        $actor = $request->user();
        abort_unless($actor instanceof User, 403);
        $submission = $form->submissions()->whereKey($submission_id)->firstOrFail();
        $formRevision = SubmissionRevision::formFromRequest($request);
        $deleted = $deleteSubmission->deleteReviewed($actor, $form, $formRevision, [
            $submission->id => SubmissionRevision::fromOwnerRequest($request, $form, $submission),
        ]);

        return $this->success([
            'message' => trans('messages.form_submission.removed'),
            'deleted_submission_ids' => $deleted,
            'form_revision' => $formRevision,
        ]);
    }

    /**
     * Formy PDF feature — return a short-lived signed download URL for
     * the rendered submission PDF as JSON, so the dashboard / public
     * confirmation page can navigate to it without requiring auth on
     * the streaming route.
     *
     * Authorization piggy-backs on the form's `view` policy: anyone who
     * can view the submissions list can mint a download URL for the
     * artifact. The URL itself expires per `pdf.download_url_ttl_seconds`.
     */
    public function submissionPdfLink(Form $form, $submission_id)
    {
        $this->authorize('view', $form);

        if (! config('pdf.enabled', false)) {
            return $this->error([
                'message' => trans('messages.form_submission.file_not_found'),
            ], 404);
        }

        $submission = $form->submissions()->where('id', $submission_id)->firstOrFail();

        $ttl = (int) config('pdf.download_url_ttl_seconds', 60);
        if ($ttl <= 0) {
            $ttl = 60;
        }

        $url = URL::temporaryPublicSignedRoute(
            'open.forms.submissions.pdf',
            now()->addSeconds($ttl),
            ['form' => $form->id, 'submission' => $submission->id]
        );

        return $this->success([
            'url' => $url,
            'expires_in' => $ttl,
        ]);
    }

    /**
     * Formy PDF feature — signed download route for the rendered
     * submission PDF.
     *
     * Render-on-demand semantics: if the submission already has a PDF
     * artifact on disk, stream it; otherwise synthesize one inline via
     * `SubmissionPdfRenderer`, persist its path on the submission row,
     * then stream. This keeps the URL stable across the lifetime of the
     * submission while ensuring the artifact is regenerated whenever
     * the cached file goes missing (storage GC, manual cleanup, etc.).
     *
     * Authorization is provided exclusively by the `signed.public` middleware
     * declared in the constructor — the URL is minted by the dashboard
     * after `view` is authorised on the parent form.
     */
    public function submissionPdf(Form $form, FormSubmission $submission, SubmissionPdfRenderer $renderer)
    {
        // Token-bind the submission to the form: a signed URL minted for
        // form A can not be used to read form B's PDFs.
        if ((int) $submission->form_id !== (int) $form->id) {
            return $this->error([
                'message' => trans('messages.form_submission.file_not_found'),
            ], 404);
        }

        if (! config('pdf.enabled', false)) {
            return $this->error([
                'message' => trans('messages.form_submission.file_not_found'),
            ], 404);
        }

        $disk = (string) config('pdf.disk', config('filesystems.default'));
        $expectedPath = SubmissionPdfPathResolver::pathFor($form, $submission);

        // A routed document keeps changing after it is first rendered: every
        // signature and approval belongs in the file. Re-rendering when the
        // stored copy predates the latest change is what stops an owner
        // downloading a contract that shows none of the approvals it took.
        $existing = (string) ($submission->pdf_path ?? '');
        if (SignedPdfArtifact::appliesTo($submission)) {
            try {
                $artifact = app(SignedPdfArtifact::class)->ensure($form, $submission, $renderer);
                $existing = $artifact['path'];
                $disk = $artifact['disk'];
            } catch (SignedResponseAmendedException) {
                // Not an outage: the answers were changed after signing, so no
                // PDF of them may be presented as signed (FORMY-PHP-4V). The
                // dashboard's fetch says so instead of printing them beside the
                // signature; a respondent's thank-you link, opened in a tab,
                // gets the same words as a page rather than raw JSON.
                if (AcceptsJsonMiddleware::navigatedTo(request())) {
                    $locale = in_array($form->language, ['he', 'en'], true) ? $form->language : 'he';

                    return response()->view('errors.signed-response-amended', ['locale' => $locale], 409)
                        ->header('Cache-Control', 'private, no-store');
                }

                return $this->error([
                    'message' => trans('messages.form_submission.pdf_amended_after_signing'),
                    'code' => 'signed_response_amended',
                ], 409);
            } catch (Throwable $exception) {
                report($exception);

                return $this->error([
                    'message' => trans('messages.form_submission.pdf_unavailable'),
                ], 502);
            }
        } elseif ($existing !== $expectedPath || SubmissionPdfFreshness::isStale($submission, $disk, $existing)) {
            try {
                $bytes = $renderer->renderSubmission($form, $submission);
            } catch (Throwable $exception) {
                Log::warning('Submission PDF render-on-demand failed', [
                    'submission_id' => $submission->id,
                    'form_id' => $form->id,
                    'error' => $exception->getMessage(),
                ]);

                // A stale copy still beats no document at all, so it is only
                // an error when there is nothing on disk to fall back to.
                if ($existing === '' || ! Storage::disk($disk)->exists($existing)) {
                    return $this->error([
                        'message' => trans('messages.form_submission.pdf_unavailable'),
                    ], 502);
                }

                $bytes = null;
            }

            if ($bytes !== null) {
                $existing = app(\App\Services\Pdf\SubmissionPdfCache::class)->store($form, $submission, $bytes);
            }
        }

        $downloadName = sprintf(
            '%s-%s-%d.pdf',
            $form->slug ?: 'form',
            trans('messages.form_submission.pdf_filename_suffix'),
            $submission->id,
        );

        if ($disk === 's3') {
            return redirect(
                Storage::disk($disk)->temporaryUrl(
                    $existing,
                    now()->addSeconds((int) config('pdf.download_url_ttl_seconds', 60)),
                    [
                        'ResponseContentDisposition' => ContentDispositionBuilder::attachment($downloadName),
                        'ResponseContentType' => 'application/pdf',
                    ]
                )
            );
        }

        return response()->streamDownload(function () use ($disk, $existing) {
            $stream = Storage::disk($disk)->readStream($existing);
            if ($stream === null) {
                return;
            }
            fpassthru($stream);
            if (is_resource($stream)) {
                fclose($stream);
            }
        }, $downloadName, [
            'Content-Type' => 'application/pdf',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, max-age=0, no-store',
        ]);
    }

    public function destroyMulti(Request $request, Form $form, DeleteFormSubmission $deleteSubmission)
    {
        $this->authorize('delete', $form);
        $request->validate([
            'submissionIds' => 'required|array|min:1|max:500',
            'submissionIds.*' => [
                'required',
                'integer',
                'distinct:strict',
                'min:1',
            ],
        ]);
        $expected = SubmissionRevision::selection($request);
        $ids = array_map(SubmissionRevision::parse(...), $request->input('submissionIds'));
        sort($ids, SORT_NUMERIC);
        if ($ids !== array_keys($expected)) {
            throw new \App\Exceptions\SubmissionRevisionException('submission_revision_invalid', 422);
        }
        $actor = $request->user();
        abort_unless($actor instanceof User, 403);
        $formRevision = SubmissionRevision::formFromRequest($request);
        $deleted = $deleteSubmission->deleteReviewed($actor, $form, $formRevision, $expected);

        return $this->success([
            'message' => trans('messages.form_submission.bulk_removed'),
            'deleted_submission_ids' => $deleted,
            'form_revision' => $formRevision,
        ]);
    }

    /** The table's payment filter; anything but a known word shows every response. */
    private static function paymentFilter(): string
    {
        $filter = request('payment_status');

        return is_string($filter) ? $filter : 'all';
    }
}
