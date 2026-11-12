<?php

namespace App\Jobs\Form;

use App\Jobs\Form\Concerns\MetersAiUsage;
use App\Jobs\Form\Concerns\RefundsFailedAiGeneration;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiFailure;
use App\Service\AI\Prompts\Form\GenerateFormulaPrompt;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

class GenerateAiFormula implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use MetersAiUsage;
    use Queueable;
    use RefundsFailedAiGeneration;
    use SerializesModels;

    public $timeout = 180;

    public $tries = 1;

    public function __construct(public AiFormCompletion $completion)
    {
    }

    public function handle(): void
    {
        $this->completion->update([
            'status' => AiFormCompletion::STATUS_PROCESSING,
        ]);

        try {
            $context = $this->completion->context ?? [];

            $result = GenerateFormulaPrompt::run(
                $this->completion->form_prompt,
                (string) ($context['title'] ?? ''),
                $context['available_fields'] ?? [],
                (string) ($context['existing_formula'] ?? ''),
                $context['field_id'] ?? null,
            );

            // A refusal is a legitimate outcome, not a failure: the model was
            // asked for something the grammar cannot express and said so in
            // Hebrew. Storing it as COMPLETED lets the editor show that
            // sentence instead of a generic "generation failed" toast.
            $this->completion->update([
                'status' => AiFormCompletion::STATUS_COMPLETED,
                'result' => $result,
            ]);
        } catch (\Exception $e) {
            $this->onError($e);
        }
    }

    public function failed(\Throwable $exception): void
    {
        $this->onError($exception);
    }

    private function onError(\Throwable $e): void
    {
        $this->refundFailedGeneration();
        $code = AiFailure::code($e);
        AiFailure::note($e, $code);

        Log::error('AI formula generation failed', [
            'completion_id' => $this->completion->id,
            'exception' => $e,
        ]);

        $this->completion->update([
            'status' => AiFormCompletion::STATUS_FAILED,
            'error' => $code === AiFailure::FAILED
                ? trans('messages.ai_formula.failed')
                : AiFailure::message($code),
            'error_code' => $code,
        ]);
    }
}
