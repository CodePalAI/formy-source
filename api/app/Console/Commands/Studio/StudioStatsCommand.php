<?php

namespace App\Console\Commands\Studio;

use App\Models\Studio\StudioRun;
use App\Models\Workspace;
use App\Service\Studio\StudioLibrary;
use Illuminate\Console\Command;

/**
 * The library's health at a glance, for demo preparation and support:
 *
 *   php artisan studio:stats 42
 */
class StudioStatsCommand extends Command
{
    protected $signature = 'studio:stats {workspace : Workspace id} {--json : Print the raw numbers as JSON}';

    protected $description = 'Print a workspace\'s Document Studio library health (the KPI strip) and recent runs.';

    public function handle(StudioLibrary $library): int
    {
        $workspace = Workspace::find((int) $this->argument('workspace'));

        if ($workspace === null) {
            $this->error('No workspace with id ' . $this->argument('workspace') . '.');

            return self::FAILURE;
        }

        $stats = $library->stats($workspace);
        $runs = StudioRun::forWorkspace($workspace)->latest()->limit(5)->get(['id', 'status', 'instruction', 'counts', 'created_at']);

        if ($this->option('json')) {
            $this->line(json_encode([
                'workspace' => $workspace->id,
                'stats' => $stats,
                'runs' => $runs->map(fn (StudioRun $run) => $run->only(['id', 'status', 'instruction', 'counts']))->all(),
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

            return self::SUCCESS;
        }

        $this->info("Workspace {$workspace->id} — {$workspace->name}");
        $this->table(['Measure', 'Documents'], [
            ['In the library', $stats['total']],
            ['Inspected / still checking / failed', "{$stats['inspected']} / {$stats['pending']} / {$stats['failed']}"],
            ['Old name (occurrences)', "{$stats['old_name']} ({$stats['old_name_occurrences']})"],
            ['Old logo', $stats['old_logo']],
            ['Fax without WhatsApp', $stats['fax_no_whatsapp']],
            ['Untagged PDF / tagged PDF', "{$stats['untagged']} / {$stats['tagged']}"],
            ['Outdated version date', $stats['outdated_year']],
            ['Waiting for review', $stats['pending_review']],
        ]);
        $this->line('Formats: ' . json_encode($stats['formats']) . '   Languages: ' . json_encode($stats['languages']));

        if ($runs->isNotEmpty()) {
            $this->table(['Run', 'Status', 'Done', 'Green/Yellow/Red', 'Request'], $runs->map(fn (StudioRun $run) => [
                substr($run->id, 0, 8),
                $run->status,
                ($run->counts['done'] ?? 0) . '/' . ($run->counts['total'] ?? 0),
                ($run->counts['green'] ?? 0) . '/' . ($run->counts['yellow'] ?? 0) . '/' . ($run->counts['red'] ?? 0),
                mb_substr((string) $run->instruction, 0, 60),
            ])->all());
        }

        return self::SUCCESS;
    }
}
