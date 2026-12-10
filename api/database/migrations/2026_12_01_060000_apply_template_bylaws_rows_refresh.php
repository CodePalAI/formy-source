<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * Brings the house-committee election and residents meeting protocol rows
 * (ids 7 and 37) in line with their content files. Their short descriptions,
 * descriptions, questions and structures still hold the copy they were seeded
 * with on 2026-08-21; the files were rewritten to the standard bylaws in the
 * schedule to the Land Law on 2026-11-05 (the open item "The template records
 * the API serves" in that day's decision log). Each written column takes the
 * content file's fallback, as the page and the create flow already read it.
 *
 * Only the `templates` rows change. No schema, customer forms, signatures,
 * PDFs or emails change.
 *
 * The existing command requires production id/slug, creator, seed timestamp
 * and every expected-before hash to match, rechecking under the write lock.
 * It preserves timestamps, logs each diff and snapshots replaced columns.
 * `down()` restores only snapshotted fields while all after columns still
 * match; production reversal requires a reviewed forward release instead.
 */
return new class () extends Migration {
    private const FILE = 'data/forms/templates/content-refresh-2026-12-01-bylaws.json';

    public function up(): void
    {
        $this->runCommand([]);
    }

    public function down(): void
    {
        $this->runCommand(['--rollback' => true]);
    }

    /**
     * @param  array<string, mixed>  $options
     */
    private function runCommand(array $options): void
    {
        $output = new BufferedOutput();
        $status = Artisan::call(
            ApplyTemplateContentCommand::class,
            ['file' => resource_path(self::FILE)] + $options,
            $output,
        );

        foreach (preg_split('/\R/', trim($output->fetch())) ?: [] as $line) {
            if ($line !== '') {
                Log::info("Template content refresh: {$line}");
            }
        }

        if ($status !== 0) {
            throw new RuntimeException('formy:apply-template-content failed for ' . self::FILE . '; see the log.');
        }
    }
};
