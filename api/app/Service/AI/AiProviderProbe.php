<?php

namespace App\Service\AI;

use App\Service\AI\Prompts\Prompt;
use App\Service\AI\Usage\AiUsageAttribution;
use App\Service\OpenAi\GptCompleter;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * One tiny request to the authoring model, so that an account the provider
 * stops serving is found by the schedule rather than by an author.
 *
 * On 2026-09-30 the OpenAI credit ran out and nobody knew for about a day:
 * the alert fired only once an author's generation had failed, and at a few
 * generations a day the first failure was always somebody's. A probe every
 * few minutes moves the alert ahead of them, keeps new requests answered at
 * once while the outage lasts, and lifts that answer as soon as the account
 * works again.
 *
 * It asks the model every author-facing feature uses, at the effort they use,
 * so a retired model or a refused service tier is caught the same way as an
 * empty balance. The answer is a word, so a probe costs a fraction of a cent.
 */
class AiProviderProbe
{
    private const MAX_TOKENS = 64;

    public static function enabled(): bool
    {
        return (bool) config('services.openai.provider_probe', true)
            && filled(config('services.openai.api_key'));
    }

    /**
     * Ask, and record what the answer says about the provider.
     *
     * @return string|null null when the provider answered, else the AiFailure code
     */
    public function run(): ?string
    {
        try {
            $this->completer()
                ->setReasoningEffort('low')
                ->completeChat([['role' => 'user', 'content' => 'Reply with the single word: ok']], self::MAX_TOKENS, null, false);
        } catch (Throwable $exception) {
            $code = AiFailure::code($exception);
            // The authoring model behind every author-facing feature is gone,
            // so every one of those features fails, whatever the account says.
            if (AiFailure::modelMissing($exception)) {
                $code = AiFailure::UNAVAILABLE;
            }
            AiFailure::note($exception, $code);
            AiFailure::recordProbe($code);

            if ($code !== AiFailure::UNAVAILABLE) {
                // Busy or odd once is noise; the jobs retry and say so. It is
                // logged for the pattern, not raised as an incident.
                Log::warning('AI provider probe failed', [
                    'error_code' => $code,
                    'exception_class' => $exception::class,
                ]);
            }

            return $code;
        }

        AiFailure::recovered();
        AiFailure::recordProbe(null);

        return null;
    }

    protected function completer(): GptCompleter
    {
        return (new GptCompleter(Prompt::AUTHORING_MODEL, null, 1))
            ->setPurpose(AiUsageAttribution::OPERATION_PROVIDER_PROBE);
    }
}
