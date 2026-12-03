<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

/**
 * Seeds the API rows of six local templates added on 2026-11-25 from production
 * usage gaps (docs/seo/decision-log/2026-11-25-gap-templates.md). Their pages
 * render from the client fallback, but without a row the API answers 404 for
 * them, so the in-app picker, MCP and the in-app AI could not find them.
 *
 * The command is insert-only and skips a slug that already has a row, so a second
 * run changes nothing and an editorial row is never replaced.
 */
return new class () extends Migration {
    public const SLUGS = [
        'cosmetic-treatment-health-declaration-form-template',
        'annual-activity-registration-form-template',
        'two-party-agreement-form-template',
        'contract-addendum-form-template',
        'event-rsvp-form-template',
        'simple-contact-form-template',
    ];

    public function up(): void
    {
        $status = Artisan::call(SeedLocalTemplatesCommand::class, [
            '--only' => implode(',', self::SLUGS),
        ]);

        if ($status !== 0) {
            throw new RuntimeException('Gap templates seeding failed.');
        }
    }

    public function down(): void
    {
        // Preserve pre-existing editorial rows and any changes made after seeding.
    }
};
