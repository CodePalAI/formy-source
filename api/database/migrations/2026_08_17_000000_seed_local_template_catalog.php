<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

/**
 * Seeds the local (page-fallback) template catalog into `templates`.
 *
 * 33 template pages existed only as client-side page fallbacks: they rendered, sat in the
 * sitemap and were indexed, but never appeared in /templates, the type hubs or the in-app
 * picker because those read the API catalog. This puts them in the catalog for real.
 *
 * The command is insert-only and keyed on slug, so this is safe to re-run and will not
 * overwrite rows that already exist (or any editorial change made to them later).
 */
return new class () extends Migration {
    public function up(): void
    {
        Artisan::call(SeedLocalTemplatesCommand::class);
    }

    public function down(): void
    {
        $slugs = array_values(array_filter(array_map(
            fn (array $template) => $template['slug'] ?? null,
            SeedLocalTemplatesCommand::catalog()
        )));

        if ($slugs === []) {
            return;
        }

        // Only remove the house copies this migration could have created.
        DB::table('templates')
            ->whereIn('slug', $slugs)
            ->whereNull('creator_id')
            ->delete();
    }
};
