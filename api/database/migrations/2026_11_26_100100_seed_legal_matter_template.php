<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

/**
 * Seeds the API row of the legal matter client enquiry, the local template the
 * retired legal petition template now answers 301 to.
 *
 * It became a local (page-fallback) template on 2026-09-07, after the full
 * catalog seed of 2026_08_17, and no seed migration ever named it. Its page
 * renders from the client fallback, but on 2026-11-26 the production API
 * answered 404 for it, so the in-app picker, MCP and the in-app AI could not
 * find the template the petition's old URL leads to. See
 * docs/seo/decision-log/2026-11-26-us-only-templates-retired.md.
 *
 * The command is insert-only and skips a slug that already has a row, so a second
 * run changes nothing and an editorial row is never replaced.
 */
return new class () extends Migration {
    public function up(): void
    {
        $status = Artisan::call(SeedLocalTemplatesCommand::class, [
            '--only' => 'legal-matter-client-enquiry-form-template',
        ]);

        if ($status !== 0) {
            throw new RuntimeException('Legal matter template seeding failed.');
        }
    }

    public function down(): void
    {
        // Preserve pre-existing editorial rows and any changes made after seeding.
    }
};
