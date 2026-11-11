<?php

namespace App\Service\Review\Model;

use App\Service\AI\Usage\AiUsageAttribution;
use App\Service\OpenAi\GptCompleter;

/**
 * The review's model calls, on the provider, through the shared completer:
 * structured output, the configured service tier and reasoning effort, the
 * completer's retries and its concurrency inside ConcurrentRequests.
 */
class OpenAiReviewModel implements ReviewModel
{
    public function complete(string $purpose, array $messages, array $schema, array $options = []): array
    {
        $model = (string) ($options['model'] ?? config('review.model'));
        $tier = (string) ($options['tier'] ?? 'default');
        $started = microtime(true);

        $completer = $this->completer($model)
            // In the usage log: the review, and the stage of it this call is.
            ->setPurpose(AiUsageAttribution::OPERATION_PROPOSAL_REVIEW . '.' . $purpose)
            ->useServiceTier($tier)
            ->setJsonSchema($schema)
            ->setReasoningEffort($options['effort'] ?? config('review.reasoning_effort', 'low'));
        if (isset($options['timeout'])) {
            $completer->setMinimumRequestTimeout((int) $options['timeout'])->capRequestTimeout((int) ($options['cap'] ?? (int) $options['timeout'] + 30));
        }

        $completer->completeChat($messages, (int) ($options['max_tokens'] ?? 8000), null);
        $data = $completer->getArray();

        $input = $completer->getInputTokens();
        $output = $completer->getOutputTokens();
        $cached = $completer->getCachedInputTokens();

        return [
            'data' => $data,
            'usage' => [
                'purpose' => $purpose,
                'model' => $model,
                'tier' => $completer->serviceTier(),
                'input_tokens' => $input,
                'cached_tokens' => $cached,
                'output_tokens' => $output,
                'seconds' => round(microtime(true) - $started, 2),
                'cost_usd' => ReviewCost::usd($model, $completer->serviceTier(), $input, $output, $cached),
            ],
        ];
    }

    protected function completer(string $model): GptCompleter
    {
        return new GptCompleter($model, null, 2);
    }
}
