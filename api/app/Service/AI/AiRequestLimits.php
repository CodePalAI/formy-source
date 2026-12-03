<?php

namespace App\Service\AI;

final class AiRequestLimits
{
    /**
     * The largest prompt any paid tier currently accepts. Tier-specific limits
     * remain enforced by PlanPolicy; this is the deployment safety ceiling.
     */
    public const MAX_PROMPT_CHARS = 20_000;

    public const MAX_FORM_BLOCKS = 300;

    /**
     * Editor structures contain much more than the short field summaries sent
     * to the model. Bound the serialized request before it is persisted.
     */
    public const MAX_FORM_STRUCTURE_BYTES = 1_000_000;
}
