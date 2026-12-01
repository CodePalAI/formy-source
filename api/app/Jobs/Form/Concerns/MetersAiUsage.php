<?php

namespace App\Jobs\Form\Concerns;

use App\Jobs\Middleware\AttributesAiUsage;

/**
 * For the jobs that run an AI completion: every call they make is recorded
 * against that completion, its account and its plan.
 *
 * @see \App\Service\AI\Usage\AiUsageMeter
 */
trait MetersAiUsage
{
    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new AttributesAiUsage()];
    }
}
