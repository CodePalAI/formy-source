<?php

namespace App\Service\AI\Usage;

/**
 * What one attempt at one provider request used, as the completer saw it.
 *
 * Counts, names and timings only. Built by GptCompleter after each attempt and
 * handed to {@see AiUsageMeter::record()}, which adds who it was for.
 */
final class AiUsageAttempt
{
    public function __construct(
        public readonly ?string $purpose,
        public readonly string $model,
        public readonly ?string $modelVersion,
        public readonly ?string $serviceTier,
        public readonly ?string $reasoningEffort,
        public readonly ?int $maxCompletionTokens,
        public readonly int $attempt,
        public readonly string $outcome,
        public readonly ?int $promptTokens,
        public readonly ?int $cachedTokens,
        public readonly ?int $cacheWriteTokens,
        public readonly ?int $completionTokens,
        public readonly ?int $reasoningTokens,
        public readonly ?int $requestBytes,
        public readonly int $durationMs,
        public readonly ?string $providerRequestId,
    ) {
    }

    /** Whether the provider told us what this attempt used. */
    public function reportedUsage(): bool
    {
        return $this->promptTokens !== null || $this->completionTokens !== null;
    }
}
