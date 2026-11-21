<?php

namespace App\Jobs\Form;

use App\Jobs\Middleware\AttributesAiUsage;
use App\Jobs\Middleware\GuestAiConcurrency;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiAttachmentStore;
use App\Service\AI\Guest\GuestAiConversions;
use App\Service\AI\Prompts\Form\GenerateFormLogicPrompt;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * A guest's conversion: the same generation an author's upload gets, with
 * three differences.
 *
 * It queues behind everyone else - `formy.guest_ai.queue`, which the worker
 * reads after the default queue - and at most `formy.guest_ai.concurrency` run
 * at once; a job that finds no slot goes back to the queue rather than holding
 * a worker. It keeps nothing: the upload is deleted the moment it has been
 * read, whatever the outcome, and the file's name goes with it. And it is not
 * worth running once nobody can read the result, so a job that reaches a
 * worker after the guest's preview window has closed ends without a call.
 */
class GenerateGuestAiForm extends GenerateAiForm
{
    /** At most three pages, and nothing to wait for but the model. */
    public $timeout = 300;

    /**
     * One real failure ends it. A release because every slot was busy is not
     * a failure; `retryUntil()` bounds how long those can go on.
     */
    public $maxExceptions = 1;

    public function retryUntil(): \DateTimeInterface
    {
        return $this->completion->guestSession?->expires_at
            ?? now()->addMinutes(max(1, (int) config('formy.guest_ai.preview_minutes', 30)));
    }

    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new GuestAiConcurrency(), new AttributesAiUsage()];
    }

    public function handle()
    {
        $session = $this->completion->guestSession;

        if ($session === null || ! $session->previewOpen()) {
            $this->expire();

            return;
        }

        parent::handle();

        if ($this->completion->status === AiFormCompletion::STATUS_FAILED) {
            app(GuestAiConversions::class)->refundFailed($this->completion);
        }
    }

    public function failed(\Throwable $exception): void
    {
        parent::failed($exception);
        $this->forgetUpload();
        app(GuestAiConversions::class)->refundFailed($this->completion);
    }

    protected function generationPrompt(array $params, array $attachments): GenerateFormPrompt
    {
        $prompt = parent::generationPrompt($params, $attachments);
        $model = config('formy.guest_ai.model');

        return is_string($model) && $model !== '' ? $prompt->useModel($model) : $prompt;
    }

    protected function generateLogic(array $blocks): array
    {
        if (! config('formy.guest_ai.logic_pass', true)) {
            return [];
        }

        $prompt = new GenerateFormLogicPrompt($this->completion->form_prompt, $blocks);
        $model = config('formy.guest_ai.model');

        if (is_string($model) && $model !== '') {
            $prompt->useModel($model);
        }

        return $prompt->execute()['rules'] ?? [];
    }

    /** Read where the guest's upload was staged; never moved to the support window. */
    protected function holdAttachments(AiAttachmentStore $store): array
    {
        return $this->attachments();
    }

    /** Read once, gone: success or failure, the upload does not outlive this job. */
    protected function releaseAttachments(AiAttachmentStore $store, array $attachments): void
    {
        $this->forgetUpload();
    }

    /** A guest has no staging area to be handed files back in; there is no retry to name them. */
    protected function returnAttachmentsAfterFailure(): void
    {
    }

    private function expire(): void
    {
        $this->completion->update([
            'status' => AiFormCompletion::STATUS_FAILED,
            'error' => trans('messages.guest_ai.expired'),
            'error_code' => 'guest_expired',
        ]);
        $this->forgetUpload();
        app(GuestAiConversions::class)->refundFailed($this->completion);
    }

    /**
     * Delete the upload and drop its name and path from the completion. What
     * stays is what the reading cost and how large the document was.
     */
    private function forgetUpload(): void
    {
        $context = $this->completion->context ?? [];
        $items = is_array($context['attachments'] ?? null) ? $context['attachments'] : [];

        foreach ($items as $item) {
            $path = is_array($item) ? ($item['path'] ?? null) : null;

            if (! is_string($path) || ! str_starts_with($path, GuestAiConversions::STAGING . '/')) {
                continue;
            }

            try {
                Storage::deleteDirectory(dirname($path));
            } catch (\Throwable $e) {
                // The maintenance sweep deletes it within the hour.
                Log::warning('A guest upload could not be deleted after its read', [
                    'completion_id' => $this->completion->id,
                    'exception_class' => $e::class,
                ]);
            }
        }

        if ($items === []) {
            return;
        }

        $context['attachments'] = array_map(static fn ($item) => [
            'mime_type' => is_array($item) ? (string) ($item['mime_type'] ?? '') : '',
            'size' => is_array($item) ? (int) ($item['size'] ?? 0) : 0,
        ], $items);
        $context['attachments_deleted_at'] = now()->toIso8601String();

        $this->completion->forceFill(['context' => $context])->save();
    }
}
