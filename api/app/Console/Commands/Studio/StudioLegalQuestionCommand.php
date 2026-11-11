<?php

namespace App\Console\Commands\Studio;

use App\Service\Studio\StudioLegalQuestion;
use Illuminate\Console\Command;

/**
 * Switches Document Studio's legal question on or off, without a deploy:
 * off (the default), a plan that renames changes legal texts like any other;
 * on, it asks first what to do there, «לסמן לבדיקה» as its default.
 *
 *   php artisan studio:legal-question --status
 *   php artisan studio:legal-question --on
 *   php artisan studio:legal-question --off
 */
class StudioLegalQuestionCommand extends Command
{
    protected $signature = 'studio:legal-question {--on : ask it} {--off : do not ask it (the default)} {--status : say whether it is asked}';

    protected $description = 'Switches Document Studio\'s legal question («החלטה לפני שמתחילים») on or off (off by default), or says whether plans ask it';

    public function handle(): int
    {
        if ($this->option('on') && $this->option('off')) {
            $this->error('Choose one of --on and --off.');

            return self::FAILURE;
        }

        if ($this->option('on') || $this->option('off')) {
            StudioLegalQuestion::switchTo((bool) $this->option('on'), 'artisan');
        }

        $state = StudioLegalQuestion::state();
        $this->line(sprintf('switch: %s%s', $state['on'] ? 'on' : 'off', $state['at'] ? " (since {$state['at']})" : ' (never switched: off)'));
        $this->line($state['on']
            ? 'plans that rename ask what to do in legal texts first (default: mark for review)'
            : 'plans that rename change legal texts like any other; law names and protected terms stay as they are');

        return self::SUCCESS;
    }
}
