<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

/**
 * Seeds the API rows of two local templates that merged pages now answer 301 to.
 *
 * Both became local (page-fallback) templates after the full catalog seed of
 * 2026_08_17, and no seed migration ever named them. Their pages render from the
 * client fallback, but the API answers 404, so the in-app picker, MCP and the
 * in-app AI cannot find them:
 * - employee-equipment-handover-form-template, the target of the
 *   it-equipment-loan-request-form-template merge (released 2026-11-06; that
 *   source's row is unlisted by 2026_11_06_100000_unlist_merged_templates);
 * - personal-data-deletion-request-form-template, the target of
 *   live-chat-transcript-request-form-template, which the API only proxied from
 *   upstream and stops serving once its content file is gone.
 *
 * The command is insert-only and skips a slug that already has a row, so a second
 * run changes nothing and an editorial row is never replaced.
 */
return new class () extends Migration {
    public function up(): void
    {
        $status = Artisan::call(SeedLocalTemplatesCommand::class, [
            '--only' => 'employee-equipment-handover-form-template,personal-data-deletion-request-form-template',
        ]);

        if ($status !== 0) {
            throw new RuntimeException('Merge target template seeding failed.');
        }
    }

    public function down(): void
    {
        // Preserve pre-existing editorial rows and any changes made after seeding.
    }
};
