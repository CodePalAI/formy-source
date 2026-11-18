<?php

namespace App\Service\OpenAi;

final class InvalidStructuredResponseException extends \RuntimeException
{
    /**
     * @param  string|null  $partialContent  what the answer held when it stopped, for a caller that can
     *                                       keep the part of it that finished. Never logged: it is the
     *                                       model's reading of an author's document.
     */
    public function __construct(
        string $message,
        public readonly ?string $finishReason = null,
        public readonly ?int $outputTokens = null,
        public readonly ?int $maxTokens = null,
        #[\SensitiveParameter]
        public readonly ?string $partialContent = null,
        public readonly ?int $reasoningTokens = null,
        public readonly ?int $promptTokens = null,
    ) {
        parent::__construct($message);
    }

    /**
     * A structured answer that stopped for a reason other than `stop`.
     *
     * The reason is what decides the response, and the four cases have nothing
     * in common: a token ceiling is cured by raising the ceiling, a content
     * filter never will be, and a stream that ends with no reason at all did
     * not reach the provider's verdict. They were previously one message, so a
     * failure could be seen but not acted on — which is what kept three Sentry
     * issues open across weeks with no way to tell which of them was happening.
     *
     * The reason comes from a closed provider-side set, so naming it in the
     * message keeps grouping bounded while making each bucket actionable. The
     * counts stay on the exception, where they cannot split one issue into
     * hundreds.
     */
    public static function incomplete(
        ?string $finishReason,
        ?int $outputTokens = null,
        ?int $maxTokens = null,
        #[\SensitiveParameter] ?string $partialContent = null,
        ?int $reasoningTokens = null,
        ?int $promptTokens = null,
    ): self {
        $message = match ($finishReason) {
            'length' => 'OpenAI structured response hit its token ceiling before finishing.',
            'content_filter' => 'OpenAI structured response was stopped by the content filter.',
            null => 'OpenAI structured response ended without a completion signal.',
            default => 'OpenAI structured response did not finish successfully.',
        };

        return new self(
            $message,
            $finishReason,
            $outputTokens,
            $maxTokens,
            $partialContent === '' ? null : $partialContent,
            $reasoningTokens,
            $promptTokens,
        );
    }

    /**
     * Whether the model spent the whole ceiling deliberating and never began
     * its answer. Null when the provider did not say how much it reasoned.
     *
     * The two kinds of cut-off want different cures: one whose answer ran out
     * needs room to write, one that never started needs to think less.
     */
    public function exhaustedByReasoning(): ?bool
    {
        if ($this->reasoningTokens === null || $this->outputTokens === null) {
            return null;
        }

        return $this->reasoningTokens >= $this->outputTokens;
    }

    /**
     * Diagnostic detail for logs, omitting anything the provider did not report.
     *
     * No key says "token". Sentry's server-side scrubber filters every field
     * whose name contains it as a possible credential, so `max_tokens` and
     * `output_tokens` reached CloudWatch and arrived in Sentry empty - which
     * is how a reply that spent its whole budget reasoning (FORMY-PHP-3J) read
     * there as a ceiling of "None".
     *
     * `answer_chars` is a length, never the answer: 0 beside a used-up limit
     * means the model never started writing.
     */
    public function context(): array
    {
        return array_filter([
            'finish_reason' => $this->finishReason,
            'completion_used' => $this->outputTokens,
            'completion_limit' => $this->maxTokens,
            'reasoning_used' => $this->reasoningTokens,
            'prompt_used' => $this->promptTokens,
            'answer_chars' => $this->finishReason === null ? null : mb_strlen($this->partialContent ?? ''),
        ], fn ($value) => $value !== null);
    }
}
