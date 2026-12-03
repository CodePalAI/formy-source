<?php

namespace App\Console\Commands\Formy;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Formy-only command. Repairs `templates.industries` / `templates.types` entries that
 * reference taxonomy slugs which do not exist in `resources/data/forms/templates/
 * {industries,types}.json`.
 *
 * Background: a hub page (/templates/industry/{slug}, /templates/types/{slug}) lists the
 * templates whose `industries`/`types` array contains that slug, and the client's
 * `getTemplateIndustries()` filters unknown slugs out with `array_filter`. So an
 * unknown slug is not an error anywhere — it is simply dropped, and the template quietly
 * loses that category's hub listing and internal link. 21 live templates carried 20 such
 * slugs between them.
 *
 * Most are dimension mix-ups rather than typos: `wedding_forms`, `volunteer_forms` and
 * `legal_forms` are all valid *type* slugs that were written into `industries`. The rest
 * are near-misses for a real slug (`leave_request_forms` for `leave_forms`,
 * `bug_report_forms` for `report_forms`, `credit_card_application_form` for
 * `application_forms`).
 *
 * Behaviour:
 * - Idempotent. Rewrites each row to the repaired value and skips rows already correct,
 *   so this is safe to re-run on every deploy.
 * - Never drops a category by accident: a slug is only removed when its replacement is
 *   already present on the row, or when self::DROPPED lists it because its hub merged
 *   into a page no slug in the same column names. Only slugs listed in
 *   self::REPLACEMENTS or self::DROPPED are touched.
 * - Reports (and fails) on any unknown slug it has neither a mapping nor a drop for, so a
 *   newly imported template that invents a slug surfaces on deploy instead of silently
 *   losing its hubs.
 */
class RepairTemplateTaxonomyCommand extends Command
{
    protected $signature = 'formy:repair-template-taxonomy
        {--dry-run : Report what would change without writing}
    ';

    protected $description = 'Repair template industry/type slugs that match no hub (Formy).';

    /**
     * Unknown slug => the existing taxonomy slug that carries its meaning.
     *
     * Where the replacement is already on the row the unknown slug is just dropped; the
     * mapping is still declared so the command can tell "known-bad, handled" apart from
     * "never seen before".
     *
     * @var array<string, array<string, string>>
     */
    private const REPLACEMENTS = [
        'industries' => [
            // Valid *type* slugs that were written into `industries`.
            'wedding_forms' => 'event_forms',
            'volunteer_forms' => 'charity_forms',
            'legal_forms' => 'services_forms',
            // Categories Formy expresses under a different name.
            'event_management_forms' => 'event_planning_forms',
            'ticketing_forms' => 'event_forms',
            'library_forms' => 'education_forms',
            'scholarship_forms' => 'university_forms',
            'wholesale_forms' => 'retail_forms',
            'nonprofit_forms' => 'charity_forms',
            // Hubs the helpful content audit merged (2026-11-05), each onto the
            // industry its templates now list on.
            'advertising_forms' => 'marketing_forms',
            'aerospace_forms' => 'manufacturing_forms',
            'fitness_forms' => 'sports_forms',
            'gaming_forms' => 'entertainment_forms',
            'parent-teacher_conference_forms' => 'education_forms',
            'plastics_forms' => 'manufacturing_forms',
            'student_absence_reporting_form' => 'education_forms',
            'web_design_forms' => 'marketing_forms',
        ],
        'types' => [
            'leave_request_forms' => 'leave_forms',
            'bug_report_forms' => 'report_forms',
            'scholarship_forms' => 'application_forms',
            'customer_support_forms' => 'technical_support_forms',
            'inquiry_forms' => 'product_inquiry_forms',
            'exchange_forms' => 'request_forms',
            'exit_interview_forms' => 'interview_forms',
            'contract_proposal_submission_forms' => 'proposal_forms',
            'credit_forms' => 'loan_application_forms',
            'credit_card_application_form' => 'application_forms',
            'yearbook_forms' => 'alumni_forms',
            // Type hubs the helpful content audit merged (2026-11-05), each onto
            // the sibling type its templates already carry.
            'complaint_forms' => 'customer_feedback_forms',
            'return_forms' => 'request_forms',
            'rsvp_forms' => 'event_registration_forms',
            'signup_forms' => 'registration_forms',
            'ticket_submission_forms' => 'IT_helpdesk_forms',
            'job_application_forms' => 'application_forms',
        ],
    ];

    /**
     * Unknown slugs removed without a replacement: their hub merged into a page that no
     * slug in the same column names (/templates, or an industry hub for a type), so no
     * slug there carries their meaning.
     *
     * @var array<string, array<int, string>>
     */
    private const DROPPED = [
        // The business hub merged into /templates, which lists every template
        // (helpful content audit, 2026-11-05): "business" is not an industry.
        'industries' => ['business_forms'],
        // The summer camp surveys hub merged into the summer camps industry hub
        // (same audit): the camp templates it listed are registrations and
        // declarations rather than surveys, and no other type means "camp".
        'types' => ['summer_camp_surveys'],
    ];

    /**
     * @return array<string, array<string, string>>
     */
    public static function replacements(): array
    {
        return self::REPLACEMENTS;
    }

    /**
     * @return array<string, array<int, string>>
     */
    public static function dropped(): array
    {
        return self::DROPPED;
    }

    /**
     * The taxonomy slugs a hub page actually exists for.
     *
     * @return array<int, string>
     */
    public static function knownSlugs(string $column): array
    {
        $file = $column === 'industries' ? 'industries.json' : 'types.json';
        $path = resource_path('data/forms/templates/' . $file);

        if (! is_file($path)) {
            return [];
        }

        $decoded = json_decode((string) file_get_contents($path), true);

        return is_array($decoded) ? array_keys($decoded) : [];
    }

    /**
     * Repairs one slug list. Pure, so the specs can exercise it directly.
     *
     * @param  array<int, mixed>  $slugs
     * @param  array<string, bool>  $known
     * @param  array<string, string>  $replacements
     * @param  array<int, string>  $unmapped  Collects slugs with no replacement.
     * @param  array<int, string>  $dropped  Slugs to remove without a replacement.
     * @return array<int, string>
     */
    public static function repairSlugs(array $slugs, array $known, array $replacements, array &$unmapped, array $dropped = []): array
    {
        $repaired = [];

        foreach ($slugs as $slug) {
            if (! is_string($slug) || $slug === '') {
                continue;
            }

            if (isset($known[$slug])) {
                $repaired[] = $slug;

                continue;
            }

            if (in_array($slug, $dropped, true)) {
                continue;
            }

            if (! isset($replacements[$slug])) {
                $unmapped[] = $slug;
                // Keep it: dropping would silently discard editorial intent. It matches
                // no hub either way, and the failure below makes it visible.
                $repaired[] = $slug;

                continue;
            }

            $repaired[] = $replacements[$slug];
        }

        // Preserve first-seen order; a replacement may collide with a slug already there.
        return array_values(array_unique($repaired));
    }

    public function handle(): int
    {
        $known = [];
        foreach (['industries', 'types'] as $column) {
            $slugs = self::knownSlugs($column);

            if ($slugs === []) {
                $this->error("Taxonomy file for `{$column}` is missing or empty.");

                return self::FAILURE;
            }

            $known[$column] = array_fill_keys($slugs, true);
        }

        $dryRun = (bool) $this->option('dry-run');
        $unmapped = [];
        $changed = 0;
        $scanned = 0;

        DB::table('templates')
            ->select(['id', 'slug', 'industries', 'types'])
            ->orderBy('id')
            ->chunk(200, function ($templates) use ($known, $dryRun, &$unmapped, &$changed, &$scanned) {
                foreach ($templates as $template) {
                    $scanned++;
                    $update = [];

                    foreach (['industries', 'types'] as $column) {
                        $current = json_decode((string) ($template->{$column} ?? '[]'), true);
                        $current = is_array($current) ? $current : [];

                        $repaired = self::repairSlugs(
                            $current,
                            $known[$column],
                            self::REPLACEMENTS[$column],
                            $unmapped,
                            self::DROPPED[$column]
                        );

                        if ($repaired !== $current) {
                            $update[$column] = json_encode($repaired, JSON_UNESCAPED_UNICODE);
                        }
                    }

                    if ($update === []) {
                        continue;
                    }

                    $changed++;

                    if ($dryRun) {
                        $this->line("would repair: {$template->slug} " . json_encode($update, JSON_UNESCAPED_UNICODE));

                        continue;
                    }

                    // Query builder on purpose: the Template model runs Purify over
                    // `description` and Spatie's HasSlug regenerates `slug` from `name`,
                    // both of which would rewrite fields this command has no business
                    // touching. Same reasoning as SeedLocalTemplatesCommand.
                    DB::table('templates')->where('id', $template->id)->update($update);
                }
            });

        $unmapped = array_values(array_unique($unmapped));

        $verb = $dryRun ? 'would repair' : 'repaired';
        $this->info("Scanned {$scanned} template(s), {$verb} {$changed}.");

        if ($unmapped !== []) {
            $this->error(
                'No replacement declared for: ' . implode(', ', $unmapped) . '. '
                . 'These match no hub page and were left as-is; add them to the taxonomy '
                . 'or to RepairTemplateTaxonomyCommand::REPLACEMENTS or ::DROPPED.'
            );

            return self::FAILURE;
        }

        return self::SUCCESS;
    }
}
