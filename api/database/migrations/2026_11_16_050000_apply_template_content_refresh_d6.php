<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * Brings the API rows of nine house templates up to the copy their pages
 * render (B8.2's D6). Five rows still made a claim their pages no longer
 * make: appointment-request and graduation-rsvp-guest-registration offered
 * Formy's own Zapier integration, which is off outside a pilot list;
 * personal-trainer-agreement said a form can also take the payment, which no
 * plan offers today; work-log's form said its photos and signature depend on
 * the plan, where only photos do (Lite and up); and political-petition's
 * description kept a stray dash. The
 * other four differ from their pages or content files with no claim:
 * rental-extension-addendum's row is older than its page,
 * freelance-service-agreement's lacks the link to the subcontractor agreement
 * that its page shows from the row, and gym-health-declaration's and
 * mortgage-pre-approval-application's forms drifted from their content files.
 *
 * The upstream catalog's records are not rows, so this file cannot write
 * them; the API edits their claims as it serves them
 * (upstream-claim-edits.json).
 *
 * The same command and guards as the 2026-10-14 hotfix and the earlier
 * refreshes: only rows that are still exactly as seeded are written,
 * timestamps stay as they were, every change is logged as a diff, and the
 * replaced values are kept under this file's name. `down()` gives any row
 * that still holds this file's copy the values it replaced.
 */
return new class () extends Migration {
    private const FILE = 'data/forms/templates/content-refresh-2026-11-16.json';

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
