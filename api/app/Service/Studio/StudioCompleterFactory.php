<?php

namespace App\Service\Studio;

use App\Service\AI\Usage\AiUsageAttribution;
use App\Service\OpenAi\GptCompleter;

/**
 * Builds the OpenAI completer every studio prompt runs on. Bound in the
 * container so tests can hand prompts a scripted completer instead.
 */
class StudioCompleterFactory
{
    public function make(string $model): GptCompleter
    {
        // Counted as Studio in the usage log. A studio prompt that runs through
        // Prompt::initialize() names its own class on top of this.
        return (new GptCompleter($model))->setPurpose(AiUsageAttribution::OPERATION_STUDIO);
    }
}
