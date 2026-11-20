<?php

namespace App\Console\Commands\Studio;

use App\Service\Studio\StudioTemplateDescriber;
use Illuminate\Console\Command;

/**
 * Switches Document Studio's "describe in words" on or off, without a
 * deploy: off until a real-model check (studio:describe-eval) is approved.
 *
 *   php artisan studio:describe --status
 *   php artisan studio:describe --on
 *   php artisan studio:describe --off
 */
class StudioDescribeCommand extends Command
{
    protected $signature = 'studio:describe {--on : offer it} {--off : stop offering it} {--status : say whether it is offered}';

    protected $description = 'Switches Document Studio\'s "describe in words" on or off (off by default), or says whether it is offered';

    public function handle(): int
    {
        if ($this->option('on') && $this->option('off')) {
            $this->error('Choose one of --on and --off.');

            return self::FAILURE;
        }

        if ($this->option('on') || $this->option('off')) {
            StudioTemplateDescriber::switchTo((bool) $this->option('on'), 'artisan');
        }

        $state = StudioTemplateDescriber::switchState();
        $this->line(sprintf('switch: %s%s', $state['on'] ? 'on' : 'off', $state['at'] ? " (since {$state['at']})" : ' (never switched: off)'));
        $this->line('model configured: ' . (StudioTemplateDescriber::modelConfigured() ? 'yes' : 'no'));
        $this->line('offered: ' . (StudioTemplateDescriber::available() ? 'yes' : 'no'));

        return self::SUCCESS;
    }
}
