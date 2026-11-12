<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

/**
 * Seeds the API row of the subcontractor agreement, a local template added on
 * 2026-11-10. Its page renders from the client fallback, but without a row the
 * API answers 404 for it, so the in-app picker, MCP and the in-app AI could not
 * find it.
 *
 * The command is insert-only and skips a slug that already has a row, so a second
 * run changes nothing and an editorial row is never replaced.
 */
return new class () extends Migration {
    public function up(): void
    {
        $status = Artisan::call(SeedLocalTemplatesCommand::class, [
            '--only' => 'subcontractor-agreement-form-template',
        ]);

        if ($status !== 0) {
            throw new RuntimeException('Subcontractor agreement template seeding failed.');
        }
    }

    public function down(): void
    {
        // Preserve pre-existing editorial rows and any changes made after seeding.
    }
};
