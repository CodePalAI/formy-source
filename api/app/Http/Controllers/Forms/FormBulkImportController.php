<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Requests\AiImportDocumentsRequest;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\AI\DocumentText\DocumentTextExtractors;
use App\Service\Auth\CurrentActor;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\UploadSecurityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;

/**
 * Formy — importing an archive of paper forms into a workspace.
 *
 * The single-document flow is a conversation: upload a scan, read the
 * transcription, adjust the prompt, generate. That is right for one form and
 * impossible for six hundred, which is the number an organisation migrating
 * its forms actually has.
 *
 * So this is the same read, batched and headless. Each file becomes one metered
 * document read — exactly what a single upload costs — and the form is built
 * from the transcription without a second generation call, because a migration
 * wants the paper form reproduced rather than reinterpreted.
 *
 * Every imported form is a draft. See {@see \App\Service\Forms\ImportedFormCreator}.
 */
class FormBulkImportController extends Controller
{
    public function __construct(private AiCompletionAcceptance $completionAcceptance)
    {
        $this->middleware('auth');
    }

    public function store(
        AiImportDocumentsRequest $request,
        Workspace $workspace,
        UploadSecurityService $uploadSecurity
    ): JsonResponse {
        $this->authorize('ownsWorkspace', $workspace);

        $user = $this->currentUser($request);

        if ($user === null) {
            return $this->error(['message' => trans('messages.workspace.unauthenticated')], 401);
        }

        $accepted = [];
        $rejected = [];

        foreach ($request->file('files', []) as $file) {
            $name = $file->getClientOriginalName();

            // Sniffed rather than trusted: the mime type decides whether the
            // document is handed to the model as an image, a PDF or as text.
            $inspection = $uploadSecurity->inspectUploadedFile($file, allowAiDocumentText: true);
            $mimeType = DocumentTextExtractors::canonicalMimeForFile($file->getPathname(), $name)
                ?? $inspection->mimeType;
            $path = $file->store(FileUploadPathService::getTmpFileUploadPath());

            try {
                $completion = $this->completionAcceptance->accept($user, [
                    'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
                    'form_prompt' => $name,
                    'context' => [
                        'file_path' => $path,
                        'file_name' => $name,
                        'mime_type' => $mimeType,
                        // The marker that turns a read into an import.
                        'import' => ['workspace_id' => $workspace->id],
                    ],
                    'ip' => $request->ip(),
                    'user_id' => $user->id,
                ], $workspace);
            } catch (\Throwable $exception) {
                Storage::delete($path);

                // One document that cannot be accepted — most often a spent AI
                // allowance — must not discard the rest of the batch. The files
                // already accepted are being read; this one is reported back by
                // name so the user knows exactly which to try again.
                $rejected[] = [
                    'file_name' => $name,
                    'message' => $this->rejectionMessage($exception),
                ];

                continue;
            }

            $accepted[] = [
                'completion_id' => $completion->id,
                'file_name' => $name,
            ];
        }

        return $this->success([
            'message' => trans('messages.form.import_queued'),
            'accepted' => $accepted,
            'rejected' => $rejected,
            'ai_usage' => $this->aiUsage($user, $workspace),
        ]);
    }

    /**
     * The author's monthly AI position, or null when there is nothing to show:
     * a self-hosted install meters nothing, and an unlimited tier has no figure
     * to count down. Same shape the single-upload flow returns, so the
     * dashboard's allowance display does not need a second code path.
     */
    private function aiUsage(User $user, Workspace $workspace): ?array
    {
        return \App\Service\AI\AiUsagePayload::for($user, $workspace);
    }

    /**
     * The state of one batch, by completion id.
     *
     * Polled as a set rather than one request per document: a batch of twenty
     * polled individually is twenty requests every couple of seconds, which is
     * a self-inflicted rate limit.
     */
    public function status(Request $request, Workspace $workspace): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $user = $this->currentUser($request);

        if ($user === null) {
            return $this->error(['message' => trans('messages.workspace.unauthenticated')], 401);
        }

        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:' . AiImportDocumentsRequest::MAX_FILES],
            'ids.*' => ['integer'],
        ]);

        // Scoped to the caller: a completion id is sequential, and reading
        // another workspace's import by guessing one must not be possible.
        $completions = AiFormCompletion::whereIn('id', $data['ids'])
            ->where('user_id', $user->id)
            ->where('type', AiFormCompletion::TYPE_FORM_DOCUMENT)
            ->get();

        return $this->success([
            'documents' => $completions->map(fn (AiFormCompletion $completion) => [
                'completion_id' => $completion->id,
                'file_name' => $completion->form_prompt,
                'status' => $completion->status,
                'error' => $completion->error,
                'form' => $this->importedForm($completion),
                'import_report' => $this->resultKey($completion, 'import_report'),
                'import_refusal' => $this->resultKey($completion, 'import_refusal'),
            ])->values(),
        ]);
    }

    /**
     * The form an import produced, when it produced one.
     *
     * A read can succeed and still leave no form — see `ReadAiFormDocument`,
     * which keeps a paid transcription rather than failing the job over a form
     * it could not save. The client shows that as a document that was read but
     * not imported, which is the truth and is actionable.
     */
    private function importedForm(AiFormCompletion $completion): ?array
    {
        $result = json_decode((string) $completion->result, true);

        $form = is_array($result) ? ($result['imported_form'] ?? null) : null;

        return is_array($form) ? $form : null;
    }

    /**
     * What a read left out (`import_report`) or why its form was not saved
     * (`import_refusal`), when either applies.
     */
    private function resultKey(AiFormCompletion $completion, string $key): ?array
    {
        $result = json_decode((string) $completion->result, true);
        $value = is_array($result) ? ($result[$key] ?? null) : null;

        return is_array($value) ? $value : null;
    }

    private function rejectionMessage(\Throwable $exception): string
    {
        // A plan limit is the expected rejection and says something useful; any
        // other failure is ours, and its message is not for the user to read.
        if ($exception instanceof \Illuminate\Validation\ValidationException
            || $exception instanceof \Symfony\Component\HttpKernel\Exception\HttpException) {
            return $exception->getMessage();
        }

        // An organisation's AI pool, spent or paused, says so in its own words.
        return \App\Service\AI\AiFailure::enterpriseQuotaRefusal($exception)?->getMessage()
            ?? trans('messages.form.import_document_failed');
    }

    private function currentUser(Request $request): ?User
    {
        $actorUser = app(CurrentActor::class)->user();

        if ($actorUser instanceof User) {
            return $actorUser;
        }

        $authUser = $request->user() ?? Auth::user();

        return $authUser instanceof User ? $authUser : null;
    }
}
