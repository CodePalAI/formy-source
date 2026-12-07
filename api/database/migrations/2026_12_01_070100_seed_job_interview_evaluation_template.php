<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * Seeds the API row of the job interview evaluation, a local (page-fallback)
 * template that no seed migration run on production covered: on 2026-11-29 the
 * production API answered 404 for it, so MCP and the in-app AI could not find it.
 *
 * It was held out of 2026_12_01_070000_seed_local_only_templates until its
 * related list stopped naming international-job-application-form-template,
 * which has no content file and no row. The commit before this one fixes that.
 *
 * The command is insert-only and skips a slug that already has a row, so a second
 * run changes nothing and an editorial row is never replaced. A fresh database
 * already holds the row from 2026_08_17 and writes nothing here. Its output is
 * logged, so the deploy log shows whether it seeded the row.
 */
return new class () extends Migration {
    public const SLUGS = [
        'job-interview-evaluation-form-template',
    ];

    public function up(): void
    {
        $output = new BufferedOutput();
        $status = Artisan::call(SeedLocalTemplatesCommand::class, [
            '--only' => implode(',', self::SLUGS),
        ], $output);

        foreach (preg_split('/\R/', trim($output->fetch())) ?: [] as $line) {
            if ($line !== '') {
                Log::info("Template seed: {$line}");
            }
        }

        if ($status !== 0) {
            throw new RuntimeException('Job interview evaluation template seeding failed.');
        }
    }

    public function down(): void
    {
        // Preserve pre-existing editorial rows and any changes made after seeding.
    }
};
