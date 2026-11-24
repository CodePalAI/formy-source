<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Takes `web_design_forms` off the software licence request template.
 *
 * The helpful content audit (2026-11) merged the web design hub into
 * /solutions/agency-forms, and RepairTemplateTaxonomyCommand maps the slug onto
 * `marketing_forms`, where the hub's design templates list now. The software licence
 * request carried the tag without being a design form (fix 1 of the web design
 * record), so it loses the tag here, before the repair migration that follows could
 * carry it to the marketing hub. The template keeps `it_forms`.
 *
 * Most installs proxy this template from upstream, so the row may not exist; then this
 * does nothing. See docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md.
 */
return new class () extends Migration {
    public function up(): void
    {
        DB::table('templates')
            ->where('slug', 'software-license-request-form-template')
            ->select(['id', 'industries'])
            ->get()
            ->each(function ($template) {
                $industries = json_decode((string) ($template->industries ?? '[]'), true);

                if (! is_array($industries) || ! in_array('web_design_forms', $industries, true)) {
                    return;
                }

                // Query builder on purpose, as in RepairTemplateTaxonomyCommand: the model
                // would regenerate the slug and purify the description on the way in.
                DB::table('templates')->where('id', $template->id)->update([
                    'industries' => json_encode(
                        array_values(array_diff($industries, ['web_design_forms'])),
                        JSON_UNESCAPED_UNICODE
                    ),
                ]);
            });
    }

    public function down(): void
    {
        // Not reversible: the tag named a hub that answers a 301 now, and the repair
        // migration that follows would map it onto the marketing hub.
    }
};
