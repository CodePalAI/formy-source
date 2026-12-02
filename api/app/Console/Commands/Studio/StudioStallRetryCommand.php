<?php

namespace App\Console\Commands\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use App\Service\Studio\StudioAiCalls;
use App\Service\Studio\StudioChat;
use Illuminate\Console\Command;

/**
 * Switches on or off asking an understanding the model never answered once
 * more, quietly, before the stall's fallback, without a deploy. Off until
 * it is switched on. The same switch as `studio:ai-calls --set=retry.on=on`,
 * which also sets the once-more's model, tier and wait.
 *
 *   php artisan studio:stall-retry --status
 *   php artisan studio:stall-retry --on
 *   php artisan studio:stall-retry --off
 */
class StudioStallRetryCommand extends Command
{
    protected $signature = 'studio:stall-retry {--on : ask once more} {--off : do not (the default)} {--status : say whether a stalled understanding is asked once more}';

    protected $description = 'Switches Document Studio\'s quiet once-more after a stalled understanding on or off (off by default), or says whether it is on';

    public function handle(): int
    {
        if ($this->option('on') && $this->option('off')) {
            $this->error('Choose one of --on and --off.');

            return self::FAILURE;
        }

        if ($this->option('on') || $this->option('off')) {
            StudioChat::switchStallRetry((bool) $this->option('on'), 'artisan');
        }

        $set = StudioAiCalls::get('retry.on') !== null;
        $state = (array) (Setting::get(SettingsKey::STUDIO_STALL_RETRY) ?? []);
        $since = $set ? StudioAiCalls::changed() : ($state['at'] ?? null);
        $this->line(sprintf('switch: %s%s', StudioChat::stallRetryOn() ? 'on' : 'off', $since !== null ? " (since {$since})" : ' (never switched: off)'));
        $retry = StudioAiCalls::retry();
        $seconds = $retry['within'] ?? ((array) config('studio.chat.timeouts.understand_retry', []))[0] ?? '?';
        $this->line(StudioChat::stallRetryOn()
            ? sprintf('a stalled understanding is asked once more for up to %s s before its fallback, on %s at the %s tier', $seconds, $retry['model'] ?? config('studio.chat.model'), $retry['tier'] ?? 'default')
            : 'a stalled understanding goes to its fallback at once');

        return self::SUCCESS;
    }
}
