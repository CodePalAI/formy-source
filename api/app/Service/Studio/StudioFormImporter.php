<?php

namespace App\Service\Studio;

use App\Exceptions\PlanLimitException;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Studio\StudioDocument;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\AI\DocumentText\DocumentTextExtractors;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * A form in the library made an online form: its current version is read the
 * way "ייבוא מסמכים" reads an upload ({@see \App\Http\Controllers\Forms\FormBulkImportController}),
 * metered the same, and built as a draft in the workspace. Progress is the
 * bulk import's own status endpoint, by the completion id returned here.
 */
class StudioFormImporter
{
    private const MIME = [
        StudioDocument::FORMAT_PDF => 'application/pdf',
        StudioDocument::FORMAT_DOCX => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        StudioDocument::FORMAT_DOC => 'application/msword',
    ];

    public function __construct(
        private AiCompletionAcceptance $acceptance,
        private StudioStorage $storage,
    ) {
    }

    /**
     * @throws PlanLimitException the app's own plan refusal (403 `plan_limit`,
     *                            code `ai_generation` or `ai_generations`): one
     *                            refusal for the person, not one per form
     * @throws HttpException 422 for a document that cannot be read; 424 when
     *                       the AI service is known to be down
     */
    public function import(Workspace $workspace, User $user, StudioDocument $document, ?string $ip): AiFormCompletion
    {
        $version = $document->currentVersion;
        if ($version === null || ! $this->storage->exists($version->storage_path)) {
            abort(422, trans('studio.import.unreadable'));
        }

        PlanPolicy::assertCanUseAiGeneration($user, $workspace);

        $name = $document->original_filename ?: $document->title . '.' . $document->format;
        $contents = $this->storage->get($version->storage_path);
        // Checked by its content when it was uploaded: a PDF goes to the
        // reader as a PDF, a Word file as the text read out of it.
        $mime = DocumentTextExtractors::canonicalMimeForContents($contents, $name) ?? self::MIME[$document->format] ?? null;
        if ($mime === null) {
            abort(422, trans('studio.import.unreadable'));
        }

        $path = FileUploadPathService::getTmpFileUploadPath(Str::uuid()->toString() . '.' . $document->format);
        Storage::put($path, $contents);

        try {
            $completion = $this->acceptance->accept($user, [
                'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
                'form_prompt' => $name,
                'context' => [
                    'file_path' => $path,
                    'file_name' => $name,
                    'mime_type' => $mime,
                    'import' => ['workspace_id' => $workspace->id],
                    'studio_document_id' => $document->id,
                ],
                'ip' => $ip,
                'user_id' => $user->id,
            ], $workspace);
        } catch (Throwable $exception) {
            Storage::delete($path);
            // The plan's refusal (the monthly allowance spent) and an AI
            // outage answer as they do everywhere in the app; any other
            // failure is ours, and its message is not for the person.
            if ($exception instanceof PlanLimitException || $exception instanceof HttpException || $exception instanceof ValidationException) {
                throw $exception;
            }
            abort(422, trans('messages.form.import_document_failed'));
        }

        StudioAudit::record(StudioAudit::IMPORTED_AS_FORM, $workspace->id, $user, $document, [
            'document_id' => $document->id,
            'version_id' => $version->id,
            'completion_id' => $completion->id,
        ]);

        return $completion;
    }
}
