<?php

namespace App\Console\Commands\Formy;

use App\Service\Templates\TemplateContentFiles;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Formy-only command. Seeds the local template catalog (every "fallback" record in
 * the client's `data/templates/content/<slug>.json`, read by TemplateContentFiles)
 * into the `templates` table. An owned template ("origin": "formy") is never seeded:
 * the API serves it from its file.
 *
 * Background: these templates shipped as client-side page fallbacks only. Their pages
 * rendered and were indexed, but because `/templates`, the type hubs and the in-app
 * picker all read the API catalog, they never appeared anywhere a user could find them.
 * The client now merges them in locally; seeding closes the gap on the server so the
 * API is the single catalog again.
 *
 * Behaviour:
 * - Insert-only. Slugs already present in `templates` are left untouched, so this never
 *   clobbers editorial changes made in the DB and is safe to re-run on every deploy.
 * - Once the revamps have made every local template owned, there is nothing left to seed
 *   and it succeeds. It fails only when the bundle has no content file at all, and so do
 *   the seed migrations that run it.
 * - Writes through the query builder rather than the Template model on purpose. The model
 *   runs `Purify::clean()` over `description` (which would strip the tables, divs and links
 *   these descriptions rely on) and Spatie's HasSlug regenerates `slug` from `name`. Both
 *   would make the stored row diverge from what the client fallback renders today.
 */
class SeedLocalTemplatesCommand extends Command
{
    protected $signature = 'formy:seed-local-templates
        {--dry-run : Report what would be inserted without writing}
        {--only= : Comma-separated list of slugs to consider}
    ';

    protected $description = 'Seed the local (page-fallback) template catalog into the templates table (Formy).';

    /** Array columns stored as jsonb. */
    private const JSON_COLUMNS = ['structure', 'questions', 'industries', 'types', 'related_templates'];

    public static function catalogPath(): string
    {
        return app(TemplateContentFiles::class)->root() . '/content';
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public static function catalog(): array
    {
        return app(TemplateContentFiles::class)->localCatalog();
    }

    public function handle(): int
    {
        $catalog = self::catalog();

        if ($catalog === []) {
            $files = app(TemplateContentFiles::class);

            if ($files->slugs() === []) {
                $this->error('Local template catalog is missing: no content file in ' . self::catalogPath());

                return self::FAILURE;
            }

            $owned = count($files->ownedSlugs());
            $this->info("Nothing to seed ({$owned} owned): every local template is Formy-owned.");

            return self::SUCCESS;
        }

        $only = array_filter(array_map('trim', explode(',', (string) $this->option('only'))));
        if ($only !== []) {
            $catalog = array_values(array_filter(
                $catalog,
                fn (array $template) => in_array($template['slug'] ?? null, $only, true)
            ));
        }

        $slugs = array_values(array_filter(array_map(
            fn (array $template) => $template['slug'] ?? null,
            $catalog
        )));

        $existing = DB::table('templates')->whereIn('slug', $slugs)->pluck('slug')->all();
        $existing = array_flip($existing);

        $rows = [];
        $now = now();

        foreach ($catalog as $template) {
            $slug = $template['slug'] ?? null;

            if (! is_string($slug) || $slug === '' || isset($existing[$slug])) {
                continue;
            }

            $rows[] = $this->toRow($template, $now);
        }

        $skipped = count($catalog) - count($rows);

        if ($rows === []) {
            $this->info("Nothing to seed: {$skipped} template(s) already present.");

            return self::SUCCESS;
        }

        if ($this->option('dry-run')) {
            foreach ($rows as $row) {
                $this->line("would insert: {$row['slug']}");
            }
            $this->info(count($rows) . ' template(s) would be inserted, ' . $skipped . ' already present.');

            return self::SUCCESS;
        }

        // Chunked: these rows carry large JSON structures and descriptions.
        foreach (array_chunk($rows, 25) as $chunk) {
            DB::table('templates')->insert($chunk);
        }

        $this->info('Seeded ' . count($rows) . ' template(s), skipped ' . $skipped . ' already present.');

        return self::SUCCESS;
    }

    /**
     * @param  array<string, mixed>  $template
     * @return array<string, mixed>
     */
    private function toRow(array $template, mixed $now): array
    {
        $row = [
            'name' => (string) ($template['name'] ?? ''),
            'slug' => (string) $template['slug'],
            'description' => (string) ($template['description'] ?? ''),
            'short_description' => $template['short_description'] ?? null,
            'image_url' => $template['image_url'] ?? null,
            'creator_id' => null,
            'publicly_listed' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ];

        foreach (self::JSON_COLUMNS as $column) {
            $value = $template[$column] ?? null;
            $row[$column] = json_encode(
                $value ?? ($column === 'structure' ? new \stdClass() : []),
                JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
            );
        }

        return $row;
    }
}
