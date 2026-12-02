<?php

namespace App\Jobs\Form;

use App\Jobs\Form\Concerns\MetersAiUsage;
use App\Jobs\Form\Concerns\RefundsFailedAiGeneration;
use App\Jobs\Form\Concerns\ReportsGeneratedCopyLanguage;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiFailure;
use App\Service\AI\Prompts\Form\GenerateFormFieldsPrompt;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

class GenerateAiFormFields implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use MetersAiUsage;
    use RefundsFailedAiGeneration;
    use ReportsGeneratedCopyLanguage;
    use Queueable;
    use SerializesModels;

    /**
     * One call, whose wait is sized from its answer budget: four and a half
     * minutes at most, at the authoring model's pace. Without this the worker's
     * two minutes applied and killed a reply still being written. The client
     * polls a little past it, so a job that runs out records the failure
     * before the author is told it took too long.
     */
    public $timeout = 300;

    /**
     * Never retried: a second attempt is a second paid call, for an author
     * who has already been told this one failed.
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
            'status' => AIFormCompletion::STATUS_PROCESSING,
        ]);

        try {
            // Extract form context from the completion
            $context = $this->completion->context ?? [];
            $formTitle = $context['title'] ?? '';
            $existingFields = $context['properties'] ?? [];

            $params = $this->completion->generation_params ?? [];
            $prompt = new GenerateFormFieldsPrompt(
                $this->completion->form_prompt,
                $formTitle,
                $existingFields,
                $params
            );
            $fieldsData = $prompt->execute();

            $this->reportDroppedCopy($prompt->droppedCopy());
            $this->reportUntranslatedCopy($prompt->untranslatedCopy());

            $this->completion->update([
                'status' => AIFormCompletion::STATUS_COMPLETED,
                'result' => $fieldsData
            ]);
        } catch (\Exception $e) {
            $this->onError($e);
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

        Log::error('AI field generation failed', array_merge([
            'completion_id' => $this->completion->id,
            'exception' => $e,
        ], $this->aiFailureContext($e)));

        $this->completion->update([
            'status' => AIFormCompletion::STATUS_FAILED,
            'error' => $code === AiFailure::FAILED
                ? trans('messages.ai_form.failed')
                : AiFailure::message($code),
            'error_code' => $code,
        ]);
    }
}
