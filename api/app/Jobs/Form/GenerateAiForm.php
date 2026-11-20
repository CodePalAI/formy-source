<?php

namespace App\Jobs\Form;

use App\Jobs\Form\Concerns\MetersAiUsage;
use App\Jobs\Form\Concerns\RefundsFailedAiGeneration;
use App\Jobs\Form\Concerns\ReportsGeneratedCopyLanguage;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiAttachment;
use App\Service\AI\AiAttachmentStore;
use App\Service\AI\AiFailure;
use App\Service\AI\FormChat\FormChatDocumentImport;
use App\Service\AI\Prompts\Form\GenerateFormLogicPrompt;
use App\Service\AI\Prompts\Form\FormPaginationPolicy;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Form\SignerVerificationPreference;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

class GenerateAiForm implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use MetersAiUsage;
    use RefundsFailedAiGeneration;
    use ReportsGeneratedCopyLanguage;
    use Queueable;
    use SerializesModels;

    /**
     * Generation is the blueprint, then conditional logic, so it routinely
     * outlives the worker's 60 second default and was being killed mid-flight.
     *
     * A long document is read in parts, all at once, and a part that fails is
     * read again in halves; `GenerateFormPrompt::READING_BUDGET_SECONDS` bounds
     * all of that. This leaves room past it for the logic pass and the save.
     * `queue.retry_after` must stay above this, or a second worker takes the
     * job over while the first is still reading - and, the job being tried
     * once, marks it failed and refunds it under the first worker's feet. The
     * client's own polling budget tracks this ceiling.
     */
    public $timeout = 900;

    /**
     * Never retried. A retry means paying for a second full generation, and
     * the user has moved on by then; a failure the client can report is far
     * better than a silent duplicate charge.
     */
    public $tries = 1;

    /**
     * Create a new job instance.
     *
     * @return void
     */
    public function __construct(public AiFormCompletion $completion)
    {
    }

    /**
     * Execute the job.
     *
     * @return void
     */
    public function handle()
    {
        $this->completion->update([
            'status' => AiFormCompletion::STATUS_PROCESSING,
        ]);

        $attachmentStore = app(AiAttachmentStore::class);
        $attachments = $this->holdAttachments($attachmentStore);

        try {
            $params = $this->completion->generation_params ?? [];

            $prompt = $this->generationPrompt($params, $attachments);
            $formData = $prompt->execute();

            $this->reportDroppedCopy($prompt->droppedCopy());
            $this->reportUntranslatedCopy($prompt->untranslatedCopy());

            // A cover letter, a blank page, or a sanitizer that had to drop
            // every block: nothing to answer is not a form, and handing it to
            // the editor as one would charge for an empty page. Failing
            // refunds the run and hands the files back.
            if (FormPaginationPolicy::questionCount($formData['properties'] ?? []) === 0) {
                throw new \RuntimeException('AI form generation produced no questions.');
            }

            $formData = $this->addConditionalLogic($prompt, $formData);

            // Added last, after the sanitizer and the logic pass, which keep
            // only the keys a form has. The client shows it and drops it
            // before the form is saved. The sentences are the chat's, so a
            // page the reader skipped is explained the same way on both paths.
            if ($prompt->importReport() !== null) {
                $formData['import_report'] = [
                    ...$prompt->importReport(),
                    'lines' => FormChatDocumentImport::gapLimitations($prompt->importReport()),
                ];
            }

            $this->completion->update([
                'status' => AiFormCompletion::STATUS_COMPLETED,
                'result' => $formData
            ]);
            AiFailure::recovered();
        } catch (\Exception $e) {
            $this->onError($e);
        } finally {
            $this->releaseAttachments($attachmentStore, $attachments);
        }
    }

    /**
     * The files this generation reads, moved into the completion's support
     * window when retention is on.
     *
     * @return list<AiAttachment>
     */
    protected function holdAttachments(AiAttachmentStore $store): array
    {
        return $store->retain($this->attachments(), $this->completion);
    }

    /**
     * Done with the files: a failure keeps them (onError returns them to
     * staging); only a request that was answered has used them up.
     *
     * @param  list<AiAttachment>  $attachments
     */
    protected function releaseAttachments(AiAttachmentStore $store, array $attachments): void
    {
        if (! AiAttachmentStore::retentionEnabled()
            && $this->completion->status !== AiFormCompletion::STATUS_FAILED) {
            $store->forget($attachments);
        }
    }

    /**
     * Put a failed generation's files back where the author staged them, so
     * a retry can name them again.
     */
    protected function returnAttachmentsAfterFailure(): void
    {
        app(AiAttachmentStore::class)->returnToStaging($this->completion);
    }

    /**
     * @param  list<AiAttachment>  $attachments
     */
    protected function generationPrompt(array $params, array $attachments): GenerateFormPrompt
    {
        return new GenerateFormPrompt(
            $this->completion->form_prompt,
            $params,
            $attachments,
            $this->authorRequest(),
        );
    }

    /**
     * The logic pass's rules for the sanitized blocks.
     */
    protected function generateLogic(array $blocks): array
    {
        return (new GenerateFormLogicPrompt($this->completion->form_prompt, $blocks))->execute()['rules'] ?? [];
    }

    public function authorRequest(): string
    {
        $sourcePrompt = null;
        if ($this->completion->source_completion_id !== null) {
            $result = $this->completion->sourceCompletion?->result;
            if (is_string($result)) {
                $result = json_decode($result, true, 512, JSON_THROW_ON_ERROR);
            }
            $sourcePrompt = is_array($result) && is_string($result['form_prompt'] ?? null)
                ? $result['form_prompt'] : '';
        }

        return SignerVerificationPreference::authorRequest(
            $this->completion->form_prompt,
            $sourcePrompt,
        );
    }

    /**
     * The files this generation was given, recovered from the completion.
     *
     * Only metadata travels through the queue - the bytes stay in staging and
     * are read here, once, at the moment the prompt needs them. Serialising
     * them into the job's own arguments would put a 40MB upload through the
     * queue backend and back out again for no gain.
     *
     * @return list<AiAttachment>
     */
    protected function attachments(): array
    {
        $staged = $this->completion->context['attachments'] ?? [];

        if (! is_array($staged)) {
            return [];
        }

        $attachments = [];

        foreach ($staged as $item) {
            if (! is_array($item)) {
                continue;
            }

            $attachment = AiAttachment::fromArray($item);

            // A file that has gone missing is skipped rather than fatal. The
            // author asked for a form; refusing to build one because a logo
            // expired would answer a question they did not ask.
            if ($attachment->path !== '' && $attachment->exists()) {
                $attachments[] = $attachment;
            } else {
                Log::warning('AI generation attachment missing at run time', [
                    'completion_id' => $this->completion->id,
                    'attachment_id' => $attachment->id,
                ]);
            }
        }

        return $attachments;
    }

    /**
     * Second pass: branch the form on its own answers.
     *
     * Logic is generated after the blueprint because a condition must point at a
     * block that survived sanitising, and because operator validity depends on
     * the target's field type. A failure here is not fatal - a form without
     * conditional logic is still a perfectly good form, so it is logged and the
     * blueprint is returned unchanged.
     */
    private function addConditionalLogic(GenerateFormPrompt $prompt, array $formData): array
    {
        $sanitizer = $prompt->sanitizer();

        if ($sanitizer === null) {
            return $formData;
        }

        try {
            return $sanitizer->applyLogic($formData, $this->generateLogic($sanitizer->blocksForLogic()));
        } catch (\Exception $e) {
            Log::warning('AI form logic generation failed, continuing without logic', [
                'completion_id' => $this->completion->id,
                'exception' => $e,
            ]);

            return $formData;
        }
    }

    /**
     * Handle a job failure.
     */
    public function failed(\Throwable $exception): void
    {
        $this->onError($exception);
    }

    private function onError(\Throwable $e)
    {
        $this->refundFailedGeneration();
        $code = AiFailure::code($e);
        AiFailure::note($e, $code);

        Log::error('AI form generation failed', array_merge([
            'completion_id' => $this->completion->id,
            'error_code' => $code,
            'exception' => $e,
        ], $this->aiFailureContext($e)));

        $this->returnAttachmentsAfterFailure();

        $refusal = AiFailure::enterpriseQuotaRefusal($e);

        $this->completion->update([
            'status' => AiFormCompletion::STATUS_FAILED,
            'error' => $refusal?->getMessage() ?? AiFailure::message($code),
            'error_code' => $refusal?->limitCode ?? $code,
        ]);
    }
}
