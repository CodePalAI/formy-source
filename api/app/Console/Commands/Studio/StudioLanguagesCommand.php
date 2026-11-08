<?php

namespace App\Console\Commands\Studio;

use App\Models\Studio\StudioDocument;
use App\Service\Studio\StudioTextAnalyzer;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;

/**
 * Reads every document's language again from its stored text, with the rule
 * inspection now uses: the Arabic a PDF prints as presentation forms counts,
 * so a bilingual Hebrew–Arabic form is `mixed`, not `he`.
 *
 *   php artisan studio:languages 404 --dry-run
 *   php artisan studio:languages 404
 */
class StudioLanguagesCommand extends Command
{
    protected $signature = 'studio:languages {workspace? : Workspace id; every workspace when left out} {--dry-run : Report what would change, change nothing}';

    protected $description = 'Read Document Studio documents\' language again from their stored text.';

    public function handle(StudioTextAnalyzer $analyzer): int
    {
        $query = StudioDocument::query()->whereNotNull('current_version_id')->with('currentVersion:id,text_excerpt');
        if ($this->argument('workspace') !== null) {
            $query->where('workspace_id', (int) $this->argument('workspace'));
        }

        $before = [];
        $after = [];
        $changed = 0;
        $dryRun = (bool) $this->option('dry-run');

        $query->chunkById(200, function (Collection $documents) use ($analyzer, $dryRun, &$before, &$after, &$changed) {
            foreach ($documents as $document) {
                $language = $analyzer->language((string) $document->currentVersion?->text_excerpt) ?? $document->language;
                $before[$document->language ?? '—'] = ($before[$document->language ?? '—'] ?? 0) + 1;
                $after[$language ?? '—'] = ($after[$language ?? '—'] ?? 0) + 1;

                if ($language !== $document->language) {
                    $changed++;
                    if (! $dryRun) {
                        $document->forceFill(['language' => $language])->save();
                    }
                }
            }
        });

        ksort($before);
        ksort($after);
        $this->line('Before: ' . json_encode($before, JSON_UNESCAPED_UNICODE));
        $this->line('After:  ' . json_encode($after, JSON_UNESCAPED_UNICODE));
        $this->info(($dryRun ? 'Would change ' : 'Changed ') . $changed . ' document(s).');

        return self::SUCCESS;
    }
}
