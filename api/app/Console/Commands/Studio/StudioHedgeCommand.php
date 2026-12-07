<?php

namespace App\Console\Commands\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use App\Service\Studio\StudioAiCalls;
use App\Service\Studio\StudioChat;
use Illuminate\Console\Command;

/**
 * Switches off hedging the chat's model calls (asking a slow call again on
 * a fresh connection), or back to what the config says, without a deploy.
 *
 *   php artisan studio:hedge --status
 *   php artisan studio:hedge --off
 *   php artisan studio:hedge --on
 */
class StudioHedgeCommand extends Command
{
    protected $signature = 'studio:hedge {--on : hedge as the config says} {--off : never hedge, whatever the config says} {--status : say whether calls are hedged}';

    protected $description = 'Switches off hedging Document Studio\'s chat model calls without a deploy, or back on, or says whether they are hedged';

    public function handle(): int
    {
        if ($this->option('on') && $this->option('off')) {
            $this->error('Choose one of --on and --off.');

            return self::FAILURE;
        }

        if ($this->option('on') || $this->option('off')) {
            StudioChat::switchHedging((bool) $this->option('off'), 'artisan');
        }

        $state = (array) (Setting::get(SettingsKey::STUDIO_HEDGE) ?? []);
        $this->line(sprintf('switch: %s%s', ($state['off'] ?? false) === true ? 'off' : 'on', isset($state['at']) ? " (since {$state['at']})" : ' (never switched)'));
        $this->line('config: ' . (config('studio.chat.hedge_enabled') ? 'on' : 'off (FORMY_STUDIO_HEDGE=false)'));
        foreach ((array) config('studio.chat.hedge', []) as $call => $hedge) {
            $this->line(is_array($hedge)
                ? sprintf('%s: asked again after %s s, both over by %d s', $call, $hedge['after'], $hedge['within'])
                : "{$call}: not hedged");
        }
        $this->line('hedged: ' . (config('studio.chat.hedge_enabled') && ! StudioChat::hedgingSwitchedOff() ? 'yes' : 'no (waits ' . implode(' s + ', (array) config('studio.chat.timeouts.understand')) . ' s)'));
        if (StudioAiCalls::stored() !== []) {
            $this->line('tuned without a deploy too: php artisan studio:ai-calls --status');
        }

        return self::SUCCESS;
    }
}
