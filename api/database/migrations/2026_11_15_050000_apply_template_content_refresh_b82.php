<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * Brings the API rows of 28 house templates up to the copy their pages render
 * (B8.2's D5). Twenty-five rows still offered a feature above Free without
 * its plan, or one Formy does not serve, or hedged on the plan: file uploads
 * and photos without the Lite plan, Formy's Zapier app, a pest control log
 * "sent automatically" to the customer, alerts to a team on a petition, a
 * hedge on Free's 30 fields, and a hedge on signing, which every plan has.
 * Their pages have named the plan or dropped the line since; where a page
 * shows its row's words (subcontractor-agreement's lead,
 * maintenance-agreement's description), its content file has. One of them,
 * subcontractor-agreement's, also still relayed the Ministry of Labor's pages
 * on www.gov.il, which its page stopped doing on 2026-11-14. The other three
 * differ from their pages with no claim: health-declaration's row is older
 * than its page, and game-merchandise-purchase and
 * work-completion-confirmation are B8.1's sync templates that have a row.
 *
 * health-declaration also takes this change's edit to its form: "save and
 * continue later" is off, next to the autosave and partial responses its page
 * says are off. Only forms made from the template after this runs get it; a
 * form made before keeps its own setting.
 *
 * The same command and guards as the 2026-10-14 hotfix and the 2026-10-16 and
 * 2026-11-12 refreshes: only rows that are still exactly as seeded are
 * written, timestamps stay as they were, every change is logged as a diff,
 * and the replaced values are kept under this file's name. `down()` gives any
 * row that still holds this file's copy the values it replaced.
 */
return new class () extends Migration {
    private const FILE = 'data/forms/templates/content-refresh-2026-11-15.json';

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
