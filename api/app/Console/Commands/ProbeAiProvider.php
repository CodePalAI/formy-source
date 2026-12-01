<?php

namespace App\Console\Commands;

use App\Service\AI\AiFailure;
use App\Service\AI\AiProviderProbe;
use Illuminate\Console\Command;

/**
 * Checks that the AI provider still serves Formy's account; see
 * {@see AiProviderProbe}. Exits 0 whatever the provider said: an outage is
 * alerted through AiProviderUnavailable, and a failed exit would add a second,
 * vaguer report of the same thing through the scheduler watchdog.
 */
class ProbeAiProvider extends Command
{
    protected $signature = 'ai:probe-provider';

    protected $description = 'Send one tiny request to the AI provider, so an account it stops serving is found before an author is.';

    public function handle(AiProviderProbe $probe): int
    {
        if (! AiProviderProbe::enabled()) {
            $this->info('No AI provider is configured, or the probe is switched off; nothing to check.');

            return self::SUCCESS;
        }

        $code = $probe->run();

        if ($code === null) {
            $this->info('The AI provider answered.');
        } elseif ($code === AiFailure::UNAVAILABLE) {
            $this->error('The AI provider refuses this account (credit, spend limit, API key or model). AI requests are answered at once with the unavailable message until it answers again.');
        } else {
            $this->warn("The AI provider did not answer this time ({$code}).");
        }

        return self::SUCCESS;
    }
}
