<?php

namespace App\Service\Studio\Eval;

use App\Service\OpenAi\GptCompleter;
use RuntimeException;

/**
 * A completer that answers from an eval cassette instead of the provider,
 * in the order the answers were recorded. A recorded failure is played back
 * as a failure.
 */
class CassetteCompleter extends GptCompleter
{
    private array $answer = [];

    public function __construct(string $model, private StudioEvalCassette $cassette)
    {
        parent::__construct($model, 'cassette', 0);
    }

    public function completeChat(array $messages, ?int $maxTokens = 4096, ?float $temperature = 0.81, ?bool $exceptJson = null): self
    {
        $entry = $this->cassette->next();
        if (isset($entry['error'])) {
            throw new RuntimeException((string) $entry['error']);
        }

        $this->answer = (array) ($entry['answer'] ?? []);
        $this->inputTokens = (int) ($entry['input_tokens'] ?? 0);
        $this->outputTokens = (int) ($entry['output_tokens'] ?? 0);

        return $this;
    }

    public function getArray(): array
    {
        return $this->answer;
    }
}
