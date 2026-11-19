<?php

use App\Console\Commands\Formy\RepairTemplateTaxonomyCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

/**
 * Repairs template industry/type slugs that match no hub page.
 *
 * 21 templates referenced 20 taxonomy slugs that are absent from
 * `resources/data/forms/templates/{industries,types}.json`. Nothing broke visibly —
 * the client filters unknown slugs out — so each of those templates just stopped
 * appearing on a hub it belongs to, losing that internal link. This is the same class
 * of quiet discoverability bug as the unseeded page-fallback catalog.
 *
 * The command is idempotent and only rewrites slugs it has an explicit mapping for.
 */
return new class () extends Migration {
    public function up(): void
    {
        Artisan::call(RepairTemplateTaxonomyCommand::class);
    }

    public function down(): void
    {
        // Not reversible: the pre-repair values matched no hub page, so restoring them
        // would only re-hide the templates. The repaired slugs are all valid taxonomy
        // entries and are safe to leave in place.
    }
};
