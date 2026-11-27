<?php

namespace App\Service\Review\Model;

/**
 * One structured call to the model, as the review pipeline makes it.
 *
 * The pipeline never talks to the provider directly: the job uses
 * {@see OpenAiReviewModel}; the eval records and replays answers through
 * {@see CassetteReviewModel}, so the same pipeline runs in tests with no key
 * and no cost.
 */
interface ReviewModel
{
    /**
     * @param  string  $purpose  identify | read | reason | verify — for usage accounting and the cassette key
     * @param  list<array<string, mixed>>  $messages  chat messages (content parts may carry images)
     * @param  array<string, mixed>  $schema  strict JSON schema of the answer
     * @param  array{model?: string, tier?: string, max_tokens?: int, effort?: string|null, timeout?: int}  $options
     * @return array{data: array<string, mixed>, usage: array{purpose: string, model: string, tier: string, input_tokens: int, output_tokens: int, seconds: float, cost_usd: float, replayed?: bool}}
     */
    public function complete(string $purpose, array $messages, array $schema, array $options = []): array;
}
