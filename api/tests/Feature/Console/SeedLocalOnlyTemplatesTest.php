<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use App\Service\Templates\TemplateContentFiles;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * 2026_12_01_070000_seed_local_only_templates: local templates whose production
 * API row was never seeded. Each slug answered 404 on production's
 * /api/templates/<slug> on 2026-11-29 (the runbook's pre-check). The list is the
 * one content named: all 41 such templates but job-interview-evaluation, which
 * is seeded on its own once its related list is fixed. See
 * docs/deployment/template-content-refresh-2026-11-16.md, "Local-only templates seed".
 *
 * The rows it inserts are dated to their templates' first publish, so their
 * pages keep the sitemap lastmod and dateModified they have.
 */
const LOCAL_ONLY_SEED_MIGRATION = 'migrations/2026_12_01_070000_seed_local_only_templates.php';

const LOCAL_ONLY_SEED_SLUGS = [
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

/** UTC: each template's first publish, or one second before its page date where they are equal. */
const LOCAL_ONLY_SEED_DATES = [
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

/** Each page's sitemap lastmod as production served it on 2026-12-01 (its JSON-LD dateModified was the same instant). */
const LOCAL_ONLY_SEED_PAGE_DATES = [
    'asset-disposal-record-form-template' => '2026-10-20T17:44:48Z',
    'cash-register-reconciliation-form-template' => '2026-10-20T17:44:48Z',
    'catering-order-request-form-template' => '2026-10-20T17:44:48Z',
    'child-pickup-authorization-form-template' => '2026-11-15T05:33:26Z',
    'childcare-daily-parent-report-form-template' => '2026-11-15T05:33:26Z',
    'childcare-incident-record-form-template' => '2026-10-20T17:44:48Z',
    'classroom-observation-feedback-form-template' => '2026-11-26T21:06:11Z',
    'conference-abstract-submission-form-template' => '2026-11-15T08:50:13Z',
    'construction-change-order-form-template' => '2026-11-15T08:50:13Z',
    'construction-punch-list-form-template' => '2026-11-15T08:50:13Z',
    'custom-print-order-brief-form-template' => '2026-11-15T05:33:26Z',
    'customer-repair-intake-form-template' => '2026-10-20T17:44:48Z',
    'delivery-receipt-form-template' => '2026-11-26T21:06:11Z',
    'design-proof-approval-form-template' => '2026-11-15T08:50:13Z',
    'employee-offboarding-checklist-form-template' => '2026-10-20T18:41:22Z',
    'employment-reference-check-form-template' => '2026-11-15T05:33:26Z',
    'facility-cleaning-checklist-form-template' => '2026-11-15T05:33:26Z',
    'material-requisition-form-template' => '2026-11-15T05:33:26Z',
    'overtime-request-authorization-form-template' => '2026-09-07T07:40:03Z',
    'pet-adoption-application-form-template' => '2026-11-15T05:33:26Z',
    'pre-task-safety-assessment-form-template' => '2026-09-07T07:37:58Z',
    'production-batch-log-form-template' => '2026-11-15T05:33:26Z',
    'property-listing-intake-form-template' => '2026-11-15T08:50:13Z',
    'quality-nonconformance-report-form-template' => '2026-11-15T05:33:26Z',
    'remote-work-request-form-template' => '2026-09-07T01:35:01Z',
    'renovation-project-scoping-form-template' => '2026-09-07T03:22:53Z',
    'rental-enquiry-application-form-template' => '2026-09-07T09:14:59Z',
    'rental-property-condition-inspection-form-template' => '2026-11-15T08:50:13Z',
    'restaurant-table-request-form-template' => '2026-09-07T04:04:18Z',
    'service-work-order-form-template' => '2026-09-07T08:54:27Z',
    'shift-handover-report-form-template' => '2026-11-15T05:33:26Z',
    'software-change-request-form-template' => '2026-11-15T05:33:26Z',
    'sports-camp-registration-form-template' => '2026-11-27T22:02:07Z',
    'supplier-performance-evaluation-form-template' => '2026-09-07T08:54:27Z',
    'supplier-rfp-response-form-template' => '2026-11-15T05:33:26Z',
    'tenant-maintenance-request-form-template' => '2026-09-07T02:28:21Z',
    'toolbox-talk-attendance-form-template' => '2026-11-15T05:33:26Z',
    'travel-agent-trip-brief-form-template' => '2026-11-15T05:33:26Z',
    'user-research-interview-consent-form-template' => '2026-09-07T10:22:24Z',
    'workplace-visitor-sign-in-form-template' => '2026-09-07T08:54:27Z',
];

function localOnlySeedMigration(): object
{
    return require database_path(LOCAL_ONLY_SEED_MIGRATION);
}

/** @return array<string, array<string, mixed>> the catalog record of each listed slug */
function localOnlySeedRecords(): array
{
    $catalog = collect(SeedLocalTemplatesCommand::catalog())->keyBy('slug');

    return collect(LOCAL_ONLY_SEED_SLUGS)->mapWithKeys(fn (string $slug) => [$slug => $catalog->get($slug)])->all();
}

/** The paths the site redirects (301) or answers 410 Gone for. */
function localOnlySeedGonePaths(): array
{
    $js = file_get_contents(base_path('../client/lib/seo/indexability-contract.js'));
    $paths = [];
    foreach (['LEGACY_MARKETING_REDIRECTS = Object.freeze({', 'RETIRED_MARKETING_PAGES = freezeRetiredPages({'] as $marker) {
        $start = strpos($js, $marker);
        expect($start)->not->toBeFalse();
        preg_match_all("~^  '(/[^']*)':~m", substr($js, $start, strpos($js, "\n})", $start) - $start), $matches);
        $paths = array_merge($paths, $matches[1]);
    }
    expect($paths)->not->toBeEmpty();

    return $paths;
}

/** Captures every Log::info line the migration writes. */
function localOnlySeedLogLines(callable $run): array
{
    $lines = [];
    Log::shouldReceive('info')->andReturnUsing(function (string $message) use (&$lines) {
        $lines[] = $message;
    });
    $run();

    return $lines;
}

it('names exactly content\'s list, each a local template with a content file', function () {
    $files = app(TemplateContentFiles::class);

    expect(localOnlySeedMigration()::SLUGS)->toBe(LOCAL_ONLY_SEED_SLUGS)
        ->and(LOCAL_ONLY_SEED_SLUGS)->toHaveCount(40)
        ->and(array_unique(LOCAL_ONLY_SEED_SLUGS))->toBe(LOCAL_ONLY_SEED_SLUGS)
        ->and(LOCAL_ONLY_SEED_SLUGS)->not->toContain('job-interview-evaluation-form-template');
    expect(localOnlySeedMigration()::DATES)->toBe(LOCAL_ONLY_SEED_DATES)
        ->and(array_keys(LOCAL_ONLY_SEED_DATES))->toBe(LOCAL_ONLY_SEED_SLUGS)
        ->and(array_keys(LOCAL_ONLY_SEED_PAGE_DATES))->toBe(LOCAL_ONLY_SEED_SLUGS);
    foreach (localOnlySeedRecords() as $slug => $record) {
        expect($slug)->toEndWith('-form-template')
            ->and(is_file($files->root() . "/content/{$slug}.json"))->toBeTrue($slug)
            ->and($files->content($slug))->not->toBeNull($slug)
            ->and($files->isOwned($slug))->toBeFalse($slug)
            ->and($record)->not->toBeNull($slug)
            ->and($record['slug'])->toBe($slug);
    }
});

it('dates every row strictly before its page\'s live date, so no page moves', function () {
    foreach (LOCAL_ONLY_SEED_DATES as $slug => $date) {
        $pinned = CarbonImmutable::createFromFormat('Y-m-d H:i:s', $date, 'UTC');
        $page = CarbonImmutable::parse(LOCAL_ONLY_SEED_PAGE_DATES[$slug]);

        expect($pinned->format('Y-m-d H:i:s'))->toBe($date, $slug)
            ->and($pinned->lessThan($page))->toBeTrue("{$slug}: {$date} is not before {$page->toIso8601String()}")
            ->and($pinned->greaterThanOrEqualTo($page->subYear()))->toBeTrue($slug);
    }
});

it('seeds records whose links, image and related templates all resolve', function () {
    $files = app(TemplateContentFiles::class);
    $known = array_flip($files->slugs());
    $gone = localOnlySeedGonePaths();

    foreach (localOnlySeedRecords() as $slug => $record) {
        $html = ($record['description'] ?? '') . ($record['short_description'] ?? '');
        preg_match_all('~\b(?:href|src)\s*=\s*"([^"]*)"~i', $html, $matches);
        foreach ($matches[1] as $url) {
            expect(preg_match('~^(?:#|/(?!/)|https://)~', $url))->toBe(1, "{$slug}: {$url}");
            if (str_starts_with($url, '/')) {
                expect($gone)->not->toContain(strtok($url, '?#'), "{$slug}: {$url}");
            }
        }

        expect($record['image_url'])->toStartWith('/img/templates/', $slug)
            ->and(is_file(base_path('../client/public' . $record['image_url'])))->toBeTrue("{$slug}: {$record['image_url']}");

        foreach ($record['related_templates'] ?? [] as $related) {
            expect(isset($known[$related]))->toBeTrue("{$slug}: related {$related} has no content file");
        }
    }
});

it('inserts exactly the listed rows as their fallbacks, without touching any other row', function () {
    DB::table('templates')->whereIn('slug', LOCAL_ONLY_SEED_SLUGS)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    foreach (LOCAL_ONLY_SEED_SLUGS as $slug) {
        $this->getJson("/templates/{$slug}")->assertNotFound();
    }
    $count = count(LOCAL_ONLY_SEED_SLUGS);

    $lines = localOnlySeedLogLines(fn () => localOnlySeedMigration()->up());

    expect($lines)->toBe(["Template seed: Seeded {$count} template(s), skipped 0 already present."])
        ->and(DB::table('templates')->whereNotIn('slug', LOCAL_ONLY_SEED_SLUGS)->orderBy('id')->get()->toArray())->toEqual($existing)
        ->and(DB::table('templates')->whereIn('slug', LOCAL_ONLY_SEED_SLUGS)->count())->toBe($count);

    $listed = collect($this->getJson('/templates?summary=true')->assertSuccessful()->json())->pluck('slug');
    foreach (localOnlySeedRecords() as $slug => $record) {
        $row = DB::table('templates')->where('slug', $slug)->first();
        expect($row->name)->toBe($record['name'])
            ->and($row->description)->toBe($record['description'])
            ->and($row->short_description)->toBe($record['short_description'] ?? null)
            ->and($row->image_url)->toBe($record['image_url'])
            ->and($row->creator_id)->toBeNull()
            ->and((bool) $row->publicly_listed)->toBeTrue()
            ->and((string) $row->created_at)->toBe(LOCAL_ONLY_SEED_DATES[$slug], $slug)
            ->and((string) $row->updated_at)->toBe(LOCAL_ONLY_SEED_DATES[$slug], $slug);
        foreach (['structure', 'questions', 'industries', 'types', 'related_templates'] as $column) {
            $expected = $record[$column] ?? [];
            expect(json_decode($row->{$column}, true))->toEqual($expected, "{$slug}.{$column}");
        }

        $served = $this->getJson("/templates/{$slug}")
            ->assertSuccessful()
            ->assertJsonPath('slug', $slug)
            ->assertJsonPath('name', $record['name'])
            ->assertJsonPath('structure.properties', $record['structure']['properties']);
        expect(CarbonImmutable::parse($served->json('updated_at'))->equalTo(CarbonImmutable::parse(LOCAL_ONLY_SEED_DATES[$slug], 'UTC')))->toBeTrue($slug)
            ->and($listed)->toContain($slug);
    }

    $sitemap = collect($this->getJson('/sitemap-urls')->assertSuccessful()->json())->keyBy('loc');
    foreach (LOCAL_ONLY_SEED_DATES as $slug => $date) {
        expect($sitemap->get("/templates/{$slug}")['lastmod'] ?? null)
            ->toBe(CarbonImmutable::parse($date, 'UTC')->toIso8601String(), $slug);
    }
});

it('dates only the rows it inserts and leaves a present row\'s dates alone', function () {
    [$inserted, $present] = array_chunk(LOCAL_ONLY_SEED_SLUGS, 20);
    DB::table('templates')->whereIn('slug', $inserted)->delete();
    DB::table('templates')->whereIn('slug', $present)->update([
        'created_at' => '2026-08-17 00:00:00',
        'updated_at' => '2026-11-30 12:00:00',
    ]);
    $before = DB::table('templates')->whereNotIn('slug', $inserted)->orderBy('id')->get()->toArray();

    $lines = localOnlySeedLogLines(fn () => localOnlySeedMigration()->up());

    expect($lines)->toBe(['Template seed: Seeded 20 template(s), skipped 20 already present.'])
        ->and(DB::table('templates')->whereNotIn('slug', $inserted)->orderBy('id')->get()->toArray())->toEqual($before);
    foreach ($inserted as $slug) {
        $row = DB::table('templates')->where('slug', $slug)->first();
        expect((string) $row->created_at)->toBe(LOCAL_ONLY_SEED_DATES[$slug], $slug)
            ->and((string) $row->updated_at)->toBe(LOCAL_ONLY_SEED_DATES[$slug], $slug);
    }
});

it('never replaces a present row, and a second run, down() and a fresh database write nothing', function () {
    $count = count(LOCAL_ONLY_SEED_SLUGS);
    $editorial = LOCAL_ONLY_SEED_SLUGS[0];

    // A fresh database: 2026_08_17 seeded every local template already.
    expect(DB::table('templates')->whereIn('slug', LOCAL_ONLY_SEED_SLUGS)->count())->toBe($count);
    DB::table('templates')->where('slug', $editorial)->update(['name' => 'Editorial name']);
    $before = DB::table('templates')->orderBy('id')->get()->toArray();

    $lines = localOnlySeedLogLines(function () {
        $migration = localOnlySeedMigration();
        $migration->up();
        $migration->down();
    });

    expect($lines)->toBe(["Template seed: Nothing to seed: {$count} template(s) already present."])
        ->and(DB::table('templates')->orderBy('id')->get()->toArray())->toEqual($before)
        ->and(DB::table('templates')->where('slug', $editorial)->value('name'))->toBe('Editorial name');
});

it('fails the migration when its seed command fails', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->with(SeedLocalTemplatesCommand::class, ['--only' => implode(',', LOCAL_ONLY_SEED_SLUGS)], Mockery::type(BufferedOutput::class))
        ->andReturn(1);

    expect(fn () => localOnlySeedMigration()->up())
        ->toThrow(RuntimeException::class, 'Local-only templates seeding failed.');
});
