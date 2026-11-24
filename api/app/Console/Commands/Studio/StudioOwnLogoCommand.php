<?php

namespace App\Console\Commands\Studio;

use App\Service\Studio\StudioOwnLogo;
use Illuminate\Console\Command;

/**
 * Switches whether Document Studio answers «באיזה לוגו?» itself, without a
 * deploy: on, call 1's line on replace_logo says code has the organisation's
 * new logo, and a request to replace the logo that the model asks back about
 * is asked once more, told so, in a workspace with its new logo; off (the
 * default), the chat reads and asks as before. `--try` says whether a request
 * is one to replace the logo with the workspace's own; it asks no model and
 * changes nothing.
 *
 *   php artisan studio:own-logo --status
 *   php artisan studio:own-logo --on
 *   php artisan studio:own-logo --off
 *   php artisan studio:own-logo --try="שנו את המוסד לביטוח לאומי להביטוח הלאומי והחליפו את הלוגו"
 */
class StudioOwnLogoCommand extends Command
{
    protected $signature = 'studio:own-logo {--on : answer «באיזה לוגו?» with the workspace\'s new logo} {--off : do not (the default)} {--status : say whether it is on}'
        . ' {--try= : a request, to say whether it is one to replace the logo with the workspace\'s own}';

    protected $description = 'Switches whether Document Studio answers «באיזה לוגו?» with the workspace\'s new logo (off by default), or reads a request';

    public function handle(): int
    {
        if ($this->option('on') && $this->option('off')) {
            $this->error('Choose one of --on and --off.');

            return self::FAILURE;
        }

        if ($this->option('on') || $this->option('off')) {
            StudioOwnLogo::switchTo((bool) $this->option('on'), 'artisan');
        }

        $state = StudioOwnLogo::state();
        $this->line(sprintf('switch: %s%s', $state['on'] ? 'on' : 'off', $state['at'] ? " (since {$state['at']})" : ' (never switched: off)'));
        $this->line($state['on']
            ? 'a request to replace the logo that the model asks «באיזה לוגו?» about is asked once more, told the studio has the workspace\'s new logo'
            : 'the chat reads and asks as before');

        $request = $this->option('try');
        if (is_string($request) && trim($request) !== '') {
            $this->line(StudioOwnLogo::replacesLogo($request)
                ? 'a request to replace the logo with the workspace\'s own: «באיזה לוגו?» would be answered'
                : 'not a request to replace the logo with the workspace\'s own: «באיזה לוגו?» would stay');
        }

        return self::SUCCESS;
    }
}
