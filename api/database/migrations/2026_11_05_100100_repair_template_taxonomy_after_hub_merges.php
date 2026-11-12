<?php

use App\Console\Commands\Formy\RepairTemplateTaxonomyCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;

/**
 * Repairs template rows after the 2026-11-05 hub merges.
 *
 * The helpful content audit (2026-11) merged sixteen template hubs into the page that
 * serves their reader, and each hub's slug left `resources/data/forms/templates/
 * {industries,types}.json` with its 301. A row that still carried one of those slugs
 * would lose it silently, since unknown slugs are filtered out. RepairTemplateTaxonomyCommand
 * maps each one onto the slug its templates list under now, or drops the two whose
 * meaning no slug in the same column carries (`business_forms`, `summer_camp_surveys`).
 *
 * The command repairs every row, so it also maps the older stray slugs it already knew
 * on any row that still carries them. It is idempotent. The previous migration took
 * `web_design_forms` off the software licence request first, so the repair cannot
 * carry that template to the marketing hub. See
 * docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md.
 */
return new class () extends Migration {
    public function up(): void
    {
        Artisan::call(RepairTemplateTaxonomyCommand::class);
    }

    public function down(): void
    {
        // Not reversible: the merged slugs name hubs that answer a 301 now, so restoring
        // them would only take the templates off the hubs they list on.
    }
};
