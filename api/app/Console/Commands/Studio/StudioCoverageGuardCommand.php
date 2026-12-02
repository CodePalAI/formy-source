<?php

namespace App\Console\Commands\Studio;

use App\Models\Studio\StudioDocument;
use App\Service\Studio\StudioCoverage;
use Illuminate\Console\Command;

/**
 * Switches Document Studio's coverage guard on or off, without a deploy:
 * on, a question's answer says what its request named that the search left
 * out («לא נכלל בחיפוש: …»), and such a reading is never kept for the day;
 * off (the default), answers are as before. `--try` shows what a request
 * names, as the guard reads it, with a workspace's folders; it asks no model
 * and changes nothing.
 *
 *   php artisan studio:coverage-guard --status
 *   php artisan studio:coverage-guard --on
 *   php artisan studio:coverage-guard --off
 *   php artisan studio:coverage-guard --try="אילו טפסים בתיקיית אבטלה מזכירים פקס בלי וואטסאפ?" --workspace=404
 */
class StudioCoverageGuardCommand extends Command
{
    protected $signature = 'studio:coverage-guard {--on : say what a question left out} {--off : do not (the default)} {--status : say whether it is on}'
        . ' {--try= : a request, to show what it names} {--workspace= : the workspace whose folders --try reads}';

    protected $description = 'Switches Document Studio\'s coverage guard («לא נכלל בחיפוש») on or off (off by default), or shows what a request names';

    public function handle(): int
    {
        if ($this->option('on') && $this->option('off')) {
            $this->error('Choose one of --on and --off.');

            return self::FAILURE;
        }

        if ($this->option('on') || $this->option('off')) {
            StudioCoverage::switchTo((bool) $this->option('on'), 'artisan');
        }

        $state = StudioCoverage::state();
        $this->line(sprintf('switch: %s%s', $state['on'] ? 'on' : 'off', $state['at'] ? " (since {$state['at']})" : ' (never switched: off)'));
        $this->line($state['on']
            ? 'a question\'s answer says what its request named that the search left out, and that reading is read again next time'
            : 'answers are as before');

        $request = $this->option('try');
        if (is_string($request) && trim($request) !== '') {
            $workspace = $this->option('workspace');
            $folders = $workspace === null ? [] : StudioDocument::query()->where('workspace_id', (int) $workspace)->whereNotNull('folder')
                ->toBase()->distinct()->orderBy('folder')->limit(500)->pluck('folder')->map(static fn ($folder) => (string) $folder)->all();
            $named = StudioCoverage::named($request, $folders);
            $this->line(sprintf('named (%d, with %d folders):', count($named), count($folders)));
            foreach ($named as $item) {
                $this->line(sprintf('  %s: %s', $item['kind'], $item['text']));
            }
        }

        return self::SUCCESS;
    }
}
