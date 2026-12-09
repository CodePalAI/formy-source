<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Jobs\Form\ExportFormsPdfArchiveJob;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\CurrentActor;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Forms\FormPdfArchiveWriter;
use App\Service\Storage\ContentDispositionBuilder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

/**
 * Formy — export many blank forms as one ZIP of print-ready PDFs.
 *
 * The counterpart to a bulk edit: change a sentence across the library, then
 * take the library away as files. Start / poll / download, the same three-step
 * shape the submission export already uses, so a slow job never holds a request
 * open and the download behaves like any other file download.
 */
class FormBulkPdfExportController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth', ['except' => ['download']]);
        $this->middleware('signed.public', ['only' => ['download']]);
    }

    public function store(Request $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        // Refused before anything is queued. A deployment with no real renderer
        // would otherwise spend an hour producing an archive of blank pages
        // and report it as a success.
        if (! FormPdfArchiveWriter::supported()) {
            return $this->error(['message' => trans('messages.form.pdf_unavailable')], 503);
        }

        $data = $request->validate([
            'scope' => ['required', 'string', Rule::in(['selected', 'workspace'])],
            'ids' => ['required_if:scope,selected', 'array', 'min:1', 'max:2000'],
            'ids.*' => ['integer'],
        ]);

        $user = $this->currentUser();

        if ($user === null) {
            return $this->error(['message' => trans('messages.workspace.unauthenticated')], 401);
        }

        $formIds = $data['scope'] === 'selected' ? $data['ids'] : null;

        $query = $workspace->forms()->getQuery();

        if ($formIds !== null) {
            $query->whereIn('id', $formIds);
        }

        $total = $query->count();

        if ($total === 0) {
            return $this->error(['message' => trans('messages.form.bulk_pdf_empty')], 422);
        }

        $jobId = BulkFormJobStatus::newJobId();

        BulkFormJobStatus::queue($jobId, $workspace->id, $user->id, BulkFormJobStatus::TYPE_PDF_ARCHIVE, $total);

        ExportFormsPdfArchiveJob::dispatch($workspace, $jobId, $user->id, $formIds, app()->getLocale());

        return $this->success([
            'job_id' => $jobId,
            'total' => $total,
            'message' => trans('messages.form.bulk_pdf_queued'),
        ]);
    }

    public function status(Request $request, Workspace $workspace, string $jobId): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $user = $this->currentUser();

        if ($user === null) {
            return $this->error(['message' => trans('messages.workspace.unauthenticated')], 401);
        }

        $record = BulkFormJobStatus::getFor($jobId, $workspace->id, $user->id);

        if ($record === null) {
            return $this->error(['message' => trans('messages.form.bulk_replace_job_missing')], 404);
        }

        return $this->success(['job' => $record]);
    }

    /**
     * Stream the finished archive.
     *
     * Reached through a signed URL minted by the job, so there is no session
     * here — authorisation is the signature plus the ownership recorded on the
     * status record, re-checked rather than assumed.
     */
    public function download(Workspace $workspace, string $jobId)
    {
        $record = BulkFormJobStatus::get($jobId);

        abort_unless(
            $record
            && (int) ($record['workspace_id'] ?? 0) === (int) $workspace->id
            && ($record['status'] ?? null) === BulkFormJobStatus::STATUS_COMPLETED,
            404
        );

        $user = User::find($record['user_id'] ?? null);
        abort_unless($user, 403);

        // The workspace could have been left, or the membership revoked, in the
        // hours between the archive being built and the link being followed.
        abort_unless($user->workspaces()->whereKey($workspace->id)->exists(), 403);

        $disk = Storage::disk($record['disk']);
        abort_unless($disk->exists($record['file_path']), 404);

        $stream = $disk->readStream($record['file_path']);
        abort_unless(is_resource($stream), 502);

        return response()->streamDownload(function () use ($stream) {
            try {
                fpassthru($stream);
            } finally {
                fclose($stream);
            }
        }, null, [
            'Content-Type' => 'application/zip',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
            // Set explicitly, with `null` above: `streamDownload` overwrites
            // this header whenever it is given a name, and Laravel's ASCII
            // fallback turns a Hebrew workspace name into nothing.
            'Content-Disposition' => ContentDispositionBuilder::attachment(
                $record['file_name'] ?? 'forms.zip'
            ),
        ]);
    }

    private function currentUser(): ?User
    {
        $actorUser = app(CurrentActor::class)->user();

        if ($actorUser instanceof User) {
            return $actorUser;
        }

        $authUser = Auth::user();

        return $authUser instanceof User ? $authUser : null;
    }
}
