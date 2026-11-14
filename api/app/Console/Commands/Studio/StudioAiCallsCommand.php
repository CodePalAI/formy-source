<?php

namespace App\Console\Commands\Studio;

use App\Service\Studio\StudioAiCalls;
use App\Service\Studio\StudioChat;
use Illuminate\Console\Command;
use InvalidArgumentException;

/**
 * Tunes how Document Studio's chat asks the model, without a deploy: each
 * leg's model and processing tier, the hedge's times, the quiet once-more
 * after a stall, and an understanding's bound. A key not set is the config,
 * as before; "null" takes one out.
 *
 *   php artisan studio:ai-calls --status
 *   php artisan studio:ai-calls --set=understand.hedge_tier=priority --set=retry.on=on
 *   php artisan studio:ai-calls --set=retry.model=gpt-5.4-mini --set=retry.tier=null
 *   php artisan studio:ai-calls --reset
 */
class StudioAiCallsCommand extends Command
{
    protected $signature = 'studio:ai-calls {--set=* : key=value, e.g. understand.hedge_tier=priority; "null" takes a key out} {--reset : take every key out (the config, as before)} {--status : say how each call is asked}';

    protected $description = 'Tunes Document Studio\'s chat model calls without a deploy - each leg\'s model and tier, the hedge, the once-more after a stall - or says how they are asked';

    public function handle(): int
    {
        $values = [];
        foreach ((array) $this->option('set') as $pair) {
            if (! str_contains((string) $pair, '=')) {
                $this->error("--set takes key=value, not \"{$pair}\".");

                return self::FAILURE;
            }
            [$key, $raw] = explode('=', (string) $pair, 2);
            try {
                $values[trim($key)] = StudioAiCalls::parse(trim($key), $raw);
            } catch (InvalidArgumentException $exception) {
                $this->error($exception->getMessage());

                return self::FAILURE;
            }
        }
        if ($this->option('reset')) {
            $values = array_fill_keys(array_keys(StudioAiCalls::stored()), null) + $values;
        }
        if ($values !== []) {
            StudioAiCalls::set($values, 'artisan');
        }

        $model = (string) config('studio.chat.model');
        foreach (StudioAiCalls::CALLS as $call) {
            $set = StudioAiCalls::call($call);
            $hedge = config("studio.chat.hedge.{$call}");
            $first = sprintf('%s: first on %s at the %s tier', $call, $model, $set['tier'] ?? 'default');
            if (! config('studio.chat.hedge_enabled') || StudioChat::hedgingSwitchedOff() || ! is_array($hedge)) {
                $this->line("{$first}; not hedged");

                continue;
            }
            $within = (int) ($set['within'] ?? $hedge['within']);
            if ($call === 'understand') {
                $within = min($within, StudioAiCalls::budget());
            }
            $this->line(sprintf('%s; again after %s s on %s at the %s tier; both over by %d s', $first, $set['after'] ?? $hedge['after'], $set['hedge_model'] ?? $model, $set['hedge_tier'] ?? 'default', $within));
        }
        $retry = StudioAiCalls::retry();
        $this->line(sprintf('once more after a stall: %s, up to %s s on %s at the %s tier', StudioAiCalls::retryOn() ? 'on' : 'off', $retry['within'] ?? ((array) config('studio.chat.timeouts.understand_retry', []))[0] ?? '?', $retry['model'] ?? $model, $retry['tier'] ?? 'default'));
        $this->line(sprintf('bound: an understanding\'s requests end within %d s', StudioAiCalls::budget()));
        $stored = StudioAiCalls::stored();
        $this->line($stored === []
            ? 'set: nothing (the config, as before)'
            : 'set: ' . implode(', ', array_map(static fn (string $key, mixed $value) => $key . '=' . (is_bool($value) ? ($value ? 'on' : 'off') : $value), array_keys($stored), $stored)) . ' (since ' . StudioAiCalls::changed() . ')');

        return self::SUCCESS;
    }
}
