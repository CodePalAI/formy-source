<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * Brings the API rows of eleven house templates up to the copy their pages
 * render. Four are the National Insurance pages revised on 2026-11-12 against
 * the Institute's own pages and forms: the termination letter, the employment
 * confirmation letter, form-250 and form-501. Seven are the tax and customs
 * form pages revised between 2026-11-05 and 2026-11-07: forms 101, 116, 119,
 * 135, 1345, 1346 and 5329. Their rows still held the copy those pages dropped,
 * among it a confirmation letter written "for National Insurance" with a stamp
 * the template does not set, and form-250's claim that treatment is paid "on
 * National Insurance's account", which no longer stands on its page.
 *
 * The two letters also take this change's edits to their forms: the
 * termination letter's date is the day the notice is given, and it asks for
 * the hearing's date; the confirmation letter's opening drops the stamp, its
 * purpose field says that an unemployment claim takes National Insurance's
 * own forms, בל/1514 or pages 5 and 6 of בל/1500, and its thank-you page
 * offers the signed letter as a PDF, as its page says.
 *
 * The same command and guards as the 2026-10-14 hotfix and the 2026-10-16
 * refresh: only rows that are still exactly as seeded are written, timestamps
 * stay as they were, every change is logged as a diff, and the replaced values
 * are kept under this file's name. `down()` gives any row that still holds this
 * file's copy the values it replaced.
 */
return new class () extends Migration {
    private const FILE = 'data/forms/templates/content-refresh-2026-11-12.json';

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
