<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * Seeds the API rows of local templates that production never seeded.
 *
 * Each is a local (page-fallback) template that no seed migration run on
 * production covered. Its page renders from the client fallback and the gallery
 * merges it in locally, but on 2026-11-29 the production API answered 404 for
 * it, so MCP, the in-app AI and
 * every other reader of `/templates` could not find it. The same gap
 * 2026_11_26_100100_seed_legal_matter_template closed for one template. Content
 * named these 40. The 41st, job-interview-evaluation, is left out: its related
 * list names a slug with no content file and no row, and it is seeded on its own
 * once that is fixed.
 *
 * The command is insert-only and skips a slug that already has a row, so a second
 * run changes nothing and an editorial row is never replaced. A fresh database
 * already holds every row from 2026_08_17 and writes nothing here. Its output is
 * logged, so the deploy log shows how many rows it seeded.
 *
 * A row's created_at and updated_at date its page in the sitemap and in the
 * page's dateModified, and the command stamps the time it runs. These pages do
 * not change, so each row this migration inserts is dated to its template's
 * first publish (the commit that first added it, in UTC), or one second before
 * where that equals the page's date: strictly earlier than the sitemap lastmod
 * and the JSON-LD dateModified production served on 2026-12-01, so both stay
 * as they are. A row that was already present keeps its own dates.
 */
return new class () extends Migration {
    public const SLUGS = [
        'asset-disposal-record-form-template',
        'cash-register-reconciliation-form-template',
        'catering-order-request-form-template',
        'child-pickup-authorization-form-template',
        'childcare-daily-parent-report-form-template',
        'childcare-incident-record-form-template',
        'classroom-observation-feedback-form-template',
        'conference-abstract-submission-form-template',
        'construction-change-order-form-template',
        'construction-punch-list-form-template',
        'custom-print-order-brief-form-template',
        'customer-repair-intake-form-template',
        'delivery-receipt-form-template',
        'design-proof-approval-form-template',
        'employee-offboarding-checklist-form-template',
        'employment-reference-check-form-template',
        'facility-cleaning-checklist-form-template',
        'material-requisition-form-template',
        'overtime-request-authorization-form-template',
        'pet-adoption-application-form-template',
        'pre-task-safety-assessment-form-template',
        'production-batch-log-form-template',
        'property-listing-intake-form-template',
        'quality-nonconformance-report-form-template',
        'remote-work-request-form-template',
        'renovation-project-scoping-form-template',
        'rental-enquiry-application-form-template',
        'rental-property-condition-inspection-form-template',
        'restaurant-table-request-form-template',
        'service-work-order-form-template',
        'shift-handover-report-form-template',
        'software-change-request-form-template',
        'sports-camp-registration-form-template',
        'supplier-performance-evaluation-form-template',
        'supplier-rfp-response-form-template',
        'tenant-maintenance-request-form-template',
        'toolbox-talk-attendance-form-template',
        'travel-agent-trip-brief-form-template',
        'user-research-interview-consent-form-template',
        'workplace-visitor-sign-in-form-template',
    ];

    /** UTC, per slug in SLUGS' order. */
    public const DATES = [
        'asset-disposal-record-form-template' => '2026-09-07 00:45:46',
        'cash-register-reconciliation-form-template' => '2026-09-07 05:35:45',
        'catering-order-request-form-template' => '2026-09-07 03:45:21',
        'child-pickup-authorization-form-template' => '2026-09-07 09:26:58',
        'childcare-daily-parent-report-form-template' => '2026-09-07 09:52:49',
        'childcare-incident-record-form-template' => '2026-09-07 10:18:53',
        'classroom-observation-feedback-form-template' => '2026-09-07 06:05:49',
        'conference-abstract-submission-form-template' => '2026-09-07 06:36:35',
        'construction-change-order-form-template' => '2026-09-06 21:53:39',
        'construction-punch-list-form-template' => '2026-09-06 22:22:55',
        'custom-print-order-brief-form-template' => '2026-09-07 05:18:05',
        'customer-repair-intake-form-template' => '2026-09-07 04:23:38',
        'delivery-receipt-form-template' => '2026-09-07 00:04:27',
        'design-proof-approval-form-template' => '2026-09-07 06:34:26',
        'employee-offboarding-checklist-form-template' => '2026-09-07 01:21:56',
        'employment-reference-check-form-template' => '2026-09-07 08:32:33',
        'facility-cleaning-checklist-form-template' => '2026-09-07 04:44:31',
        'material-requisition-form-template' => '2026-09-06 23:27:41',
        'overtime-request-authorization-form-template' => '2026-09-07 07:40:02',
        'pet-adoption-application-form-template' => '2026-09-07 06:03:02',
        'pre-task-safety-assessment-form-template' => '2026-09-07 07:37:57',
        'production-batch-log-form-template' => '2026-09-06 23:10:33',
        'property-listing-intake-form-template' => '2026-09-07 02:44:53',
        'quality-nonconformance-report-form-template' => '2026-09-06 22:42:25',
        'remote-work-request-form-template' => '2026-09-07 01:35:00',
        'renovation-project-scoping-form-template' => '2026-09-07 03:22:52',
        'rental-enquiry-application-form-template' => '2026-09-07 08:46:36',
        'rental-property-condition-inspection-form-template' => '2026-09-07 02:07:12',
        'restaurant-table-request-form-template' => '2026-09-07 04:04:17',
        'service-work-order-form-template' => '2026-09-07 00:58:49',
        'shift-handover-report-form-template' => '2026-09-07 04:57:00',
        'software-change-request-form-template' => '2026-09-07 07:02:55',
        'sports-camp-registration-form-template' => '2026-09-07 09:40:15',
        'supplier-performance-evaluation-form-template' => '2026-09-06 23:48:13',
        'supplier-rfp-response-form-template' => '2026-09-07 07:17:05',
        'tenant-maintenance-request-form-template' => '2026-09-07 02:28:20',
        'toolbox-talk-attendance-form-template' => '2026-09-06 22:26:58',
        'travel-agent-trip-brief-form-template' => '2026-09-07 05:44:36',
        'user-research-interview-consent-form-template' => '2026-09-07 10:22:23',
        'workplace-visitor-sign-in-form-template' => '2026-09-07 00:32:41',
    ];

    public function up(): void
    {
        $present = DB::table('templates')->whereIn('slug', self::SLUGS)->pluck('slug')->all();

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
            throw new RuntimeException('Local-only templates seeding failed.');
        }

        foreach (array_diff(self::SLUGS, $present) as $slug) {
            DB::table('templates')
                ->where('slug', $slug)
                ->whereNull('creator_id')
                ->update(['created_at' => self::DATES[$slug], 'updated_at' => self::DATES[$slug]]);
        }
    }

    public function down(): void
    {
        // Preserve pre-existing editorial rows and any changes made after seeding.
    }
};
