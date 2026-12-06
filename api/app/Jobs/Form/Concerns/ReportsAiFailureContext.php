<?php

namespace App\Jobs\Form\Concerns;

use App\Service\AI\UntranslatedCopyException;
use App\Service\OpenAi\InvalidStructuredResponseException;
use Throwable;

/**
 * Log context for a generation that failed.
 *
 * Every AI job reported failures the same unhelpful way: the exception class,
 * and nothing about the failure itself. That is enough to count failures and
 * not enough to fix one — which is how a handful of Sentry issues stayed open
 * for weeks while the fact that decided each of them (the copy that was not
 * Hebrew, the reason a model stopped writing) was discarded at the throw site.
 *
 * Kept apart from the copy-language reporting because the document reader needs
 * this and has no generated copy to report on.
 */
trait ReportsAiFailureContext
{
    /** @return array<string, mixed> */
    private function aiFailureContext(Throwable $e): array
    {
        return match (true) {
            $e instanceof UntranslatedCopyException => $e->context(),
            $e instanceof InvalidStructuredResponseException => $e->context(),
            default => [],
        };
    }
}
