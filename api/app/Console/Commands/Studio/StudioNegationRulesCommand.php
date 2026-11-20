<?php

namespace App\Console\Commands\Studio;

use App\Service\Studio\StudioNegationRules;
use Illuminate\Console\Command;

/**
 * Switches Document Studio's "not" rules on or off, without a deploy: off
 * (the default), the chat reads a request's "not" exactly as before; on, a
 * few exact sentence shapes are read as they are meant (4(b), design v10):
 * «טרם עודכנו למספר X», «כל הטפסים, להוציא אלה ש…», «אלא אם כן…», «لم/لن…»,
 * «جميع النماذج سوى…», and «באילו טפסים כתוב T?» after a question that said
 * "not". Such a reading is never kept for the day.
 *
 *   php artisan studio:negation-rules --status
 *   php artisan studio:negation-rules --on
 *   php artisan studio:negation-rules --off
 */
class StudioNegationRulesCommand extends Command
{
    protected $signature = 'studio:negation-rules {--on : read the narrow "not" patterns} {--off : read "not" as before (the default)} {--status : say whether they are read}';

    protected $description = 'Switches Document Studio\'s narrow "not" rules on or off (off by default), or says whether they are read';

    public function handle(): int
    {
        if ($this->option('on') && $this->option('off')) {
            $this->error('Choose one of --on and --off.');

            return self::FAILURE;
        }

        if ($this->option('on') || $this->option('off')) {
            StudioNegationRules::switchTo((bool) $this->option('on'), 'artisan');
        }

        $state = StudioNegationRules::state();
        $this->line(sprintf('switch: %s%s', $state['on'] ? 'on' : 'off', $state['at'] ? " (since {$state['at']})" : ' (never switched: off)'));
        $this->line($state['on']
            ? 'the chat reads the narrow "not" patterns; a reading they change is never kept for the day'
            : 'the chat reads "not" as before');

        return self::SUCCESS;
    }
}
