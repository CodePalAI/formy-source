<?php

namespace App\Jobs\Form;

use App\Exceptions\PlanLimitException;
use App\Jobs\Form\Concerns\MetersAiUsage;
use App\Jobs\Form\Concerns\ReportsAiFailureContext;
use App\Jobs\Form\Concerns\RefundsFailedAiGeneration;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiAttachmentStore;
use App\Service\AI\AiFailure;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use App\Service\Forms\ImportedFormCreator;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * Reads an uploaded paper form into a reviewable field list.
 *
 * Queued rather than answered inline: a photographed multi-page contract can
 * take the better part of a minute to read, which is past what a browser
 * request should be holding open. It rides the same completion record, polling
 * route and refund rules as every other AI job.
 */
class ReadAiFormDocument implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use MetersAiUsage;
    use Queueable;
    use RefundsFailedAiGeneration;
    use ReportsAiFailureContext;
    use SerializesModels;

    /**
     * A long document is read in parts, all at once, with a second try at any
     * part that fails: {@see ReadFormDocumentPrompt::READING_BUDGET_SECONDS}
     * for that, and the rest for building an imported form. Must stay below the
     * queue's `retry_after`, or a second worker starts the same paid read.
     */
    public $timeout = 600;

    /**
     * Never retried: a retry is a second paid vision call for a user who has
     * already been told something went wrong.
     */
    public $tries = 1;

    /**
     * Why the plan would not take the imported form, when it would not: the
     * whole document was read, and it has more questions than the plan allows
     * in one form.
     *
     * @var array{code: string, limit: ?int, current: ?int}|null
     */
    private ?array $importRefusal = null;

    public function __construct(public AiFormCompletion $completion)
    {
    }

    public function handle()
    {
        $this->completion->update([
            'status' => AiFormCompletion::STATUS_PROCESSING,
        ]);
        app(AiAttachmentStore::class)->retainDocument($this->completion);

        try {
            $context = $this->completion->context ?? [];
            $path = $context['file_path'] ?? null;

            if (! $path || ! Storage::exists($path)) {
                throw new \RuntimeException('Uploaded document is no longer available.');
            }

            $prompt = $this->readerPrompt($path, $context);
            $document = $prompt->execute();

            if (! ReadFormDocumentPrompt::hasUsableFields($document)) {
                throw new \RuntimeException('The document was read but no fields could be recognised.');
            }

            $result = [
                'document' => $document,
                'form_prompt' => ReadFormDocumentPrompt::toFormPrompt($document),
            ];

            // Pages past the ceiling, or a part that failed twice: the read is
            // kept, and the author is told exactly which pages are missing.
            if ($prompt->importReport() !== null) {
                $result['import_report'] = $prompt->importReport();
            }

            // An archive import builds the form here instead of handing the
            // transcription back for a second, paid generation call. See
            // `FormDocumentConverter` for why a migration wants a faithful copy
            // rather than an improved interpretation.
            $form = $this->importedForm($context, $document);

            if ($form !== null) {
                $result['imported_form'] = [
                    'id' => $form->id,
                    'slug' => $form->slug,
                    'title' => $form->title,
                ];
            }

            if ($this->importRefusal !== null) {
                $result['import_refusal'] = $this->importRefusal;
            }

            $this->completion->update([
                'status' => AiFormCompletion::STATUS_COMPLETED,
                'result' => json_encode($result, JSON_UNESCAPED_UNICODE),
                'form_id' => $form?->id,
            ]);
        } catch (\Exception $e) {
            $this->onError($e);
        } finally {
            if (! AiAttachmentStore::retentionEnabled()) {
                $this->forgetUpload();
            }
        }
    }

    /**
     * The prompt that reads the upload. A seam for tests, which script its calls.
     */
    protected function readerPrompt(string $path, array $context): ReadFormDocumentPrompt
    {
        return new ReadFormDocumentPrompt(
            Storage::get($path),
            (string) ($context['mime_type'] ?? 'application/octet-stream'),
            (string) ($context['file_name'] ?? 'document'),
            $path,
        );
    }

    /**
     * Build the form, when this read was part of an import.
     *
     * Returns null for an ordinary single-document upload, which still goes the
     * long way round: the author sees the transcription, edits the prompt, and
     * asks for a generation. Only a batch import skips that, because at six
     * hundred documents there is nobody to review each one on the way past.
     *
     * A failure here is deliberately *not* fatal. The read was paid for and
     * succeeded, and the transcription is still worth keeping; losing it —
     * and refunding — because one form could not be saved would be worse than
     * reporting a read with no form attached.
     */
    private function importedForm(array $context, array $document): ?\App\Models\Forms\Form
    {
        $import = $context['import'] ?? null;

        if (! is_array($import)) {
            return null;
        }

        try {
            $workspace = Workspace::find($import['workspace_id'] ?? null);
            $user = User::find($this->completion->user_id);

            if ($workspace === null || $user === null) {
                return null;
            }

            return app(ImportedFormCreator::class)->create(
                $workspace,
                $user,
                $document,
                (string) ($context['file_name'] ?? '')
            );
        } catch (PlanLimitException $e) {
            // Not trimmed to fit: which of a form's questions its owner can do
            // without is theirs to decide. Reported with the count, so the
            // import can say what an upgrade would buy.
            $this->importRefusal = [
                'code' => $e->limitCode,
                'limit' => $e->limit,
                'current' => $e->current,
            ];

            return null;
        } catch (\Throwable $e) {
            Log::error('Reading an imported document succeeded but the form could not be created', [
                'completion_id' => $this->completion->id,
                'exception' => $e,
            ]);

            return null;
        }
    }

    public function failed(\Throwable $exception): void
    {
        $this->onError($exception);
        if (! AiAttachmentStore::retentionEnabled()) {
            $this->forgetUpload();
        }
    }

    /**
     * Delete the scan when retention is disabled.
     */
    private function forgetUpload(): void
    {
        $path = ($this->completion->context ?? [])['file_path'] ?? null;

        if (! $path) {
            return;
        }

        try {
            Storage::delete($path);
        } catch (\Throwable $e) {
            Log::warning('Could not delete a read form document', [
                'completion_id' => $this->completion->id,
                'exception' => $e,
            ]);
        }
    }

    private function onError(\Throwable $e)
    {
        $this->refundFailedGeneration();
        $code = AiFailure::code($e);
        AiFailure::note($e, $code);

        // A Throwable has no public properties, so handing the object itself to
        // the logger serialised it to `{}` — the report named the completion and
        // nothing else, not even which failure it was. The sibling generation
        // jobs already log the class and the guard's own detail.
        Log::error('Reading an uploaded form document failed', array_merge([
            'completion_id' => $this->completion->id,
            'exception_class' => $e::class,
            'exception_message' => $e->getMessage(),
        ], $this->aiFailureContext($e)));

        $refusal = AiFailure::enterpriseQuotaRefusal($e);

        $this->completion->update([
            'status' => AiFormCompletion::STATUS_FAILED,
            'error' => $refusal?->getMessage() ?? ($code === AiFailure::FAILED
                ? trans('messages.ai_form.document_failed')
                : AiFailure::message($code)),
            'error_code' => $refusal?->limitCode ?? $code,
        ]);
    }
}
