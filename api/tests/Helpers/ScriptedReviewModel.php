<?php

namespace Tests\Helpers;

use App\Service\Review\Model\ReviewModel;

/**
 * Answers the review's model calls from a script: per purpose, a list of
 * answers used in order (the last repeats), or a callable given the call.
 */
final class ScriptedReviewModel implements ReviewModel
{
    /** @var list<array{purpose: string, messages: array}> */
    public array $calls = [];

    public function __construct(private array $answers = [])
    {
    }

    public function set(string $purpose, mixed $answer): self
    {
        $this->answers[$purpose] = $answer;

        return $this;
    }

    public function complete(string $purpose, array $messages, array $schema, array $options = []): array
    {
        $this->calls[] = ['purpose' => $purpose, 'messages' => $messages];
        $answer = $this->answers[$purpose] ?? null;
        if (is_callable($answer)) {
            $answer = $answer($messages, $options);
        } elseif (is_array($answer) && array_is_list($answer)) {
            $count = count(array_filter($this->calls, static fn ($call) => $call['purpose'] === $purpose));
            $answer = $answer[min($count, count($answer)) - 1];
        }
        if ($answer instanceof \Throwable) {
            throw $answer;
        }
        $answer ??= match ($purpose) {
            'identify' => ['is_proposal' => true, 'carrier_he' => null, 'product_he' => null, 'form_code' => null, 'version' => null, 'confidence' => 0.4, 'agent_name' => null, 'agent_number' => null, 'people' => []],
            'read' => ReviewFakes::read(),
            'reason' => ['people' => [], 'keep' => [], 'drop' => [], 'added' => []],
            'verify' => ['verdict' => 'confirmed', 'observed' => 'השדה ריק', 't' => null, 'box' => null],
            default => ['page_kind' => '', 'form' => ['carrier' => null, 'product' => null, 'form_code' => null, 'version' => null], 'people' => [], 'form_rules' => [], 'facts' => [], 'issues' => []],
        };

        return [
            'data' => $answer,
            'usage' => ['purpose' => $purpose, 'model' => 'gpt-6.1-sol', 'tier' => 'default', 'input_tokens' => 1000, 'cached_tokens' => 0, 'output_tokens' => 100, 'seconds' => 0.01, 'cost_usd' => 0.003],
        ];
    }
}
