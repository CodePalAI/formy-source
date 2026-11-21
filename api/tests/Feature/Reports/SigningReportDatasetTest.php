<?php

/*
 * TEST FIXTURES ONLY. Every workspace, form, signature and timestamp below is
 * invented for these tests, with floors lowered in config so a handful of rows
 * can exercise the rules. None of it is, or may ever be used as, data about
 * Formy's customers; the published report renders only a dataset produced
 * from production (docs/reports/README.md).
 */

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Template;
use App\Models\User;
use App\Service\Reports\CohortRules;
use App\Service\Reports\Distribution;
use App\Service\Reports\DurationSample;
use App\Service\Reports\ReadOnlySnapshot;
use App\Service\Reports\SigningReportDataset;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

const FIXTURE_MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const FIXTURE_DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';

function fixtureSignedSubmission(Form $form, string $createdAtUtc, ?string $userAgent, array $overrides = []): int
{
    return DB::table('form_submissions')->insertGetId([
        'public_id' => (string) Str::uuid(),
        'form_id' => $form->id,
        'data' => json_encode(['fixture-field' => 'FIXTURE ANSWER MUST NOT LEAK']),
        'status' => 'completed',
        'is_signed' => true,
        'meta' => json_encode(['signature_evidence' => array_filter([
            'signed_at' => Carbon::parse($createdAtUtc, 'UTC')->toIso8601String(),
            'user_agent' => $userAgent,
            'ip_address' => '203.0.113.77',
        ])]),
        'created_at' => $createdAtUtc,
        'updated_at' => $createdAtUtc,
        ...$overrides,
    ]);
}

function fixtureRoundParticipant(Form $form, int $workspaceIndex, string $completedAtUtc, int $invitedHoursBefore, string $kind): void
{
    $completed = Carbon::parse($completedAtUtc, 'UTC');
    $envelope = DB::table('form_submissions')->insertGetId([
        'public_id' => (string) Str::uuid(),
        'form_id' => $form->id,
        'data' => '{}',
        'status' => 'completed',
        'is_signed' => false,
        'routing_status' => 'completed',
        'routing_started_at' => $completed->copy()->subHours(3)->format('Y-m-d H:i:s'),
        'routing_completed_at' => $completed->format('Y-m-d H:i:s'),
        'created_at' => $completed->copy()->subHours(3)->format('Y-m-d H:i:s'),
        'updated_at' => $completed->format('Y-m-d H:i:s'),
    ]);
    DB::table('form_submission_participants')->insert([
        'form_submission_id' => $envelope,
        'routing_order' => 1,
        'action' => 'sign',
        'status' => 'completed',
        'decision' => 'approved',
        'email' => "fixture-signer-{$workspaceIndex}@signer-fixture.invalid",
        'name' => 'FIXTURE SIGNER NAME',
        'phone' => '+972500000000',
        'invited_at' => $completed->copy()->subHours($invitedHoursBefore)->format('Y-m-d H:i:s'),
        'first_viewed_at' => $completed->copy()->subMinutes(10)->format('Y-m-d H:i:s'),
        'completed_at' => $completed->format('Y-m-d H:i:s'),
        'signature' => $kind === 'typed' ? 'typed:FIXTURE SIGNER NAME' : 'data:image/png;base64,Rml4dHVyZQ==',
        'signature_kind' => $kind,
        'meta' => json_encode(['decided_ip' => '203.0.113.88', 'decided_user_agent' => FIXTURE_DESKTOP_UA]),
        'created_at' => $completed->copy()->subHours($invitedHoursBefore)->format('Y-m-d H:i:s'),
        'updated_at' => $completed->format('Y-m-d H:i:s'),
    ]);
}

function fixtureFormCreated(Form $form, User $actor, string $at, array $source): void
{
    $event = AdminAuditLog::create([
        'action' => 'form.created', 'category' => 'form', 'actor_type' => 'user',
        'actor_id' => $actor->id, 'target_type' => $form->getMorphClass(),
        'target_id' => (string) $form->id, 'status' => 'success',
        'meta' => ['title' => 'FIXTURE FORM TITLE MUST NOT LEAK', 'template_source' => ['contract' => 'template-origin-v1', ...$source]],
    ]);
    $event->forceFill(['created_at' => $at])->save();
}

function fixtureTemplate(string $slug): Template
{
    return Template::create([
        'slug' => $slug,
        'name' => 'Report fixture template',
        'short_description' => 'Report fixture',
        'description' => 'Report fixture',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
        'types' => ['report_fixture_type'],
    ]);
}

function fixtureDataset(): array
{
    return app(SigningReportDataset::class)->build('signing-fixture', '2026-09-01', '2026-10-01');
}

beforeEach(function () {
    // Fixture floors: three workspaces and four events per cell, at most half from one workspace.
    // The fixtures sit in September 2026, before the policy's floor
    // (`earliest_activity`), which has its own test below.
    config([
        'reports.signing.earliest_activity' => '2026-01-01',
        'reports.signing.approved_editions' => [
            'signing-fixture' => ['from' => '2026-09-01', 'to' => '2026-10-01'],
            'signing-2026-12' => ['from' => '2026-12-01', 'to' => '2027-01-01'],
        ],
        'reports.signing.min_workspaces' => 3,
        'reports.signing.min_events' => 4,
        'reports.signing.max_workspace_share' => 0.5,
        'opnform.admin_emails' => ['staff@staff-fixture.invalid'],
    ]);
    $this->travelTo(Carbon::parse('2026-10-17T12:00:00Z'));

    fixtureTemplate('fixture-template-a');
    fixtureTemplate('fixture-template-b');

    $this->owners = [];
    $this->forms = [];
    foreach (range(1, 4) as $index) {
        $owner = User::factory()->create(['email' => "owner-{$index}@business-fixture.invalid"]);
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace, ['title' => 'FIXTURE FORM TITLE MUST NOT LEAK']);
        $this->owners[$index] = $owner;
        $this->forms[$index] = $form;

        // In-form signatures, Tuesday 15 Sep 2026 at 10:30 in Israel (07:30 UTC): two phones, one desktop.
        fixtureSignedSubmission($form, '2026-09-15 07:30:00', FIXTURE_MOBILE_UA);
        fixtureSignedSubmission($form, '2026-09-15 07:30:00', FIXTURE_MOBILE_UA);
        fixtureSignedSubmission($form, '2026-09-15 07:30:00', FIXTURE_DESKTOP_UA);

        // Signing rounds, signed Wednesday 16 Sep 2026 at 14:00 in Israel (11:00 UTC):
        // invited 2 and 30 hours earlier; typed signatures in two workspaces only.
        fixtureRoundParticipant($form, $index, '2026-09-16 11:00:00', 2, $index <= 2 ? 'typed' : 'drawn');
        fixtureRoundParticipant($form, $index, '2026-09-16 11:00:00', 30, 'drawn');

        fixtureFormCreated($form, $owner, '2026-09-10 09:00:00', ['status' => 'public_template', 'slug' => 'fixture-template-a']);
        $blank = $this->createForm($owner, $workspace);
        fixtureFormCreated($blank, $owner, '2026-09-11 09:00:00', ['status' => 'not_selected']);
    }
    $second = $this->createForm($this->owners[1], $this->forms[1]->workspace);
    fixtureFormCreated($second, $this->owners[1], '2026-09-12 09:00:00', ['status' => 'public_template', 'slug' => 'fixture-template-b']);

    // Saved as partial in August and signed in the period (the Tuesday): counted.
    fixtureSignedSubmission($this->forms[1], '2026-08-30 07:30:00', FIXTURE_MOBILE_UA, [
        'meta' => json_encode(['signature_evidence' => ['signed_at' => '2026-09-15T07:30:00+00:00', 'user_agent' => FIXTURE_MOBILE_UA]]),
        'updated_at' => '2026-09-15 07:30:00',
    ]);
    // Never counted: signed after the period (though created in it), outside
    // the period, a protected questionnaire, a form switched out of protection,
    // a trashed form, a staff workspace.
    fixtureSignedSubmission($this->forms[2], '2026-09-30 07:30:00', FIXTURE_MOBILE_UA, [
        'meta' => json_encode(['signature_evidence' => ['signed_at' => '2026-10-01T07:30:00+00:00', 'user_agent' => FIXTURE_MOBILE_UA]]),
        'updated_at' => '2026-10-01 07:30:00',
    ]);
    fixtureSignedSubmission($this->forms[1], '2026-10-02 07:30:00', FIXTURE_MOBILE_UA);
    $formerlyProtected = $this->createForm($this->owners[3], $this->forms[3]->workspace);
    $toggle = AdminAuditLog::create([
        'action' => 'form.updated', 'category' => 'form', 'actor_type' => 'user',
        'actor_id' => $this->owners[3]->id, 'target_type' => $formerlyProtected->getMorphClass(),
        'target_id' => (string) $formerlyProtected->id, 'status' => 'success',
        'meta' => ['changed' => ['privacy_preset'], 'title' => 'FIXTURE FORM TITLE MUST NOT LEAK'],
    ]);
    $toggle->forceFill(['created_at' => '2026-09-20 09:00:00'])->save();
    foreach (range(1, 3) as $ignored) {
        fixtureSignedSubmission($formerlyProtected, '2026-09-15 07:30:00', FIXTURE_MOBILE_UA);
    }
    $protected = $this->createForm($this->owners[1], $this->forms[1]->workspace);
    DB::table('forms')->where('id', $protected->id)->update(['privacy_preset' => 'protected']);
    $trashed = $this->createForm($this->owners[2], $this->forms[2]->workspace);
    $staff = User::factory()->create(['email' => 'staff@staff-fixture.invalid']);
    $staffForm = $this->createForm($staff, $this->createUserWorkspace($staff));
    foreach ([$protected, $trashed, $staffForm] as $form) {
        foreach (range(1, 3) as $ignored) {
            fixtureSignedSubmission($form, '2026-09-15 07:30:00', FIXTURE_MOBILE_UA);
        }
    }
    fixtureFormCreated($staffForm, $staff, '2026-09-10 09:00:00', ['status' => 'public_template', 'slug' => 'fixture-template-a']);
    $trashed->delete();
});

it('publishes only aggregates of the eligible fixture workspaces', function () {
    $dataset = fixtureDataset();
    $metrics = $dataset['metrics'];
    $cells = fn (string $metric) => collect($metrics[$metric]['cells'])->mapWithKeys(fn ($cell) => [$cell['key'] => $cell['n'] ?? $cell['workspaces']])->all();

    expect($dataset['schema'])->toBe('formy.signing-report/1')
        ->and($dataset['period'])->toBe(['from' => '2026-09-01', 'to_exclusive' => '2026-10-01', 'timezone' => 'Asia/Jerusalem'])
        ->and($dataset['environment'])->toBe('testing')
        ->and($dataset['database']['read_only'])->toBeTrue()
        ->and($dataset)->not->toHaveKey('excluded_workspaces')
        ->and($cells('signature_type'))->toBe(['in_form' => 13, 'signing_round' => 8])
        ->and($cells('device'))->toBe(['mobile' => 9, 'desktop' => 12, 'other' => 0, 'unknown' => 0])
        ->and($metrics['device']['n'])->toBe(21)
        ->and($metrics['device']['workspaces'])->toBe(4)
        ->and(collect($metrics['device']['cells'])->firstWhere('key', 'mobile'))->toBe(['key' => 'mobile', 'n' => 9, 'workspaces' => 4, 'share' => 0.429])
        ->and($cells('device_in_form'))->toBe(['mobile' => 9, 'desktop' => 4, 'other' => 0, 'unknown' => 0])
        ->and(array_filter($cells('weekday')))->toBe(['tue' => 13, 'wed' => 8])
        ->and(array_filter($cells('hour')))->toBe(['10' => 13, '14' => 8])
        ->and($metrics['invite_to_sign']['minutes'])->toBe(['p25' => 120.0, 'median' => 960.0, 'p75' => 1800.0])
        ->and(array_filter($cells('invite_to_sign_buckets')))->toBe(['1h_to_24h' => 4, '1d_to_7d' => 4])
        ->and($metrics['open_to_sign']['minutes']['median'])->toBe(10.0)
        ->and($metrics['round_duration']['minutes']['median'])->toBe(180.0)
        ->and($cells('form_origin'))->toBe(['template' => 5, 'other' => 4])
        ->and($cells('form_templates'))->toBe(['fixture-template-a' => 4])
        ->and($cells('form_template_types'))->toBe(['report_fixture_type' => 4]);

    $json = json_encode($dataset);
    foreach ([
        'FIXTURE ANSWER MUST NOT LEAK', 'FIXTURE FORM TITLE MUST NOT LEAK', 'FIXTURE SIGNER NAME', 'signer-fixture.invalid',
        'business-fixture.invalid', 'staff-fixture.invalid', '203.0.113', '+972', 'iPhone', 'Windows NT', 'Rml4dHVyZQ',
        $this->forms[1]->slug, '"form_id"', '"workspace_id"', '"email"',
    ] as $private) {
        expect($json)->not->toContain($private);
    }
});

it('suppresses a cell under the floors, and the published cell its total would expose', function () {
    $dataset = fixtureDataset();

    // Typed signatures come from two workspaces (floor three); with the total
    // published, "drawn" would give "typed" away, so both are suppressed.
    expect($dataset['metrics']['signature_input'])->toMatchArray(['status' => 'suppressed', 'reason' => 'complementary'])
        ->and($dataset['metrics']['signature_input'])->not->toHaveKey('cells')
        ->and($dataset['suppressed'])->toContain(['metric' => 'signature_input', 'key' => 'typed', 'reason' => 'min_workspaces'])
        ->and($dataset['suppressed'])->toContain(['metric' => 'signature_input', 'key' => 'drawn', 'reason' => 'complementary'])
        // One workspace used template b: counted among the hidden cells, never named.
        ->and($dataset['suppressed'])->toContain(['metric' => 'form_templates', 'key' => 'other', 'reason' => 'min_workspaces', 'cells' => 1])
        ->and(json_encode($dataset))->not->toContain('fixture-template-b');
});

it('publishes a combined remainder only when it clears the floors itself', function () {
    $rules = new CohortRules(2, 3, 0.75);
    $table = new Distribution('fixture', 'signatures', ['a', 'b', 'c', 'd']);
    foreach ([1, 2, 3, 4] as $workspace) {
        $table->add('a', $workspace, 3);
    }
    $table->add('b', 1, 2);
    $table->add('b', 2, 2);
    $table->add('c', 1, 1);
    $table->add('c', 2, 1);
    $table->add('c', 3, 1);
    $table->add('d', 5, 1);

    $published = $table->publish($rules);

    // d fails (one workspace); d alone fails as a remainder, so the smallest
    // published cell (c, three events) joins it; c + d clears the floors.
    expect($published['metric']['n'])->toBe(20)
        ->and($published['metric']['cells'])->toBe([
            ['key' => 'a', 'n' => 12, 'workspaces' => 4, 'share' => 0.6],
            ['key' => 'b', 'n' => 4, 'workspaces' => 2, 'share' => 0.2],
        ])->and($published['metric']['remainder'])->toBe(['keys' => ['d', 'c'], 'n' => 4, 'workspaces' => 4, 'share' => 0.2])
        ->and($published['suppressed'])->toBe([
            ['metric' => 'fixture', 'key' => 'd', 'reason' => 'min_workspaces'],
            ['metric' => 'fixture', 'key' => 'c', 'reason' => 'complementary'],
        ]);
});

it('suppresses a cell one workspace dominates', function () {
    $table = new Distribution('fixture', 'signatures', ['a']);
    $table->add('a', 1, 10);
    $table->add('a', 2, 1);
    $table->add('a', 3, 1);

    expect($table->publish(new CohortRules(3, 3, 0.5))['metric'])->toBe([
        'unit' => 'signatures', 'status' => 'suppressed', 'reason' => 'dominance',
    ]);
});

it('suppresses device by signature type when either half hides a cell the total would expose', function () {
    $dataset = app(SigningReportDataset::class);
    $method = new ReflectionMethod(SigningReportDataset::class, 'suppressLinkedDeviceTables');
    $complete = ['unit' => 'signatures', 'status' => 'published', 'n' => 12, 'workspaces' => 4, 'cells' => [
        ['key' => 'mobile', 'n' => 8, 'share' => 0.667], ['key' => 'desktop', 'n' => 4, 'share' => 0.333],
    ]];
    $withRemainder = [...$complete, 'remainder' => ['keys' => ['other'], 'n' => 5, 'share' => 0.2]];

    $metrics = ['device_in_form' => $complete, 'device_signing_round' => $withRemainder];
    $suppressed = [];
    $method->invokeArgs($dataset, [&$metrics, &$suppressed]);
    expect($metrics['device_in_form'])->toBe(['unit' => 'signatures', 'status' => 'suppressed', 'reason' => 'linked'])
        ->and($metrics['device_signing_round']['status'])->toBe('suppressed')
        ->and($suppressed)->toContain(['metric' => 'device_in_form', 'key' => 'mobile', 'reason' => 'linked']);

    $metrics = ['device_in_form' => $complete, 'device_signing_round' => ['unit' => 'signatures', 'status' => 'suppressed', 'reason' => 'no_data']];
    $suppressed = [];
    $method->invokeArgs($dataset, [&$metrics, &$suppressed]);
    expect($metrics['device_in_form'])->toBe($complete)->and($suppressed)->toBe([]);
});

it('withholds quartiles when the rows they leave out would be a small cell of their own', function () {
    $rules = new CohortRules(2, 3, 0.75);
    $sample = new DurationSample('fixture', 'signing-round signatures');
    foreach ([1, 2, 3] as $workspace) {
        $sample->add(600, $workspace);
        $sample->add(1200, $workspace);
    }
    expect($sample->publish($rules)['metric']['status'])->toBe('published');

    // One row of the parent population had no invitation time: published n
    // would give that row away by subtraction.
    $sample->addMissing(4);
    expect($sample->publish($rules)['metric'])->toBe(['unit' => 'signing-round signatures', 'status' => 'suppressed', 'reason' => 'linked']);
});

it('interpolates quartiles exactly between observations', function () {
    expect(DurationSample::percentile([60, 120, 180, 240], 0.5))->toBe(150.0)
        ->and(DurationSample::percentile([60, 120, 180, 240], 0.25))->toBe(105.0)
        ->and(DurationSample::percentile([42], 0.75))->toBe(42.0);
});

it('runs every read in a snapshot the database refuses to write in', function () {
    expect(fn () => ReadOnlySnapshot::run(fn () => DB::table('workspaces')->insert(['name' => 'fixture write', 'icon' => 'x'])))
        ->toThrow(QueryException::class);
    expect(DB::table('workspaces')->where('name', 'fixture write')->exists())->toBeFalse();

    // The connection is writable again once the report is done.
    DB::table('workspaces')->insert(['name' => 'after the report', 'icon' => 'x']);
    expect(DB::table('workspaces')->where('name', 'after the report')->exists())->toBeTrue();
});

it('never lets a run lower the cohort floors', function () {
    config(['reports.signing.min_workspaces' => 50, 'reports.signing.min_events' => 1000]);

    expect(fn () => CohortRules::fromConfig(49, null))->toThrow(InvalidArgumentException::class)
        ->and(fn () => CohortRules::fromConfig(null, 999))->toThrow(InvalidArgumentException::class)
        ->and(CohortRules::fromConfig(80, 1500)->toArray())->toBe(['min_workspaces' => 80, 'min_events' => 1500, 'max_workspace_share' => 0.5]);

    $exit = Artisan::call('formy:signing-report-dataset', [
        '--slug' => 'signing-fixture', '--from' => '2026-09-01', '--to' => '2026-10-01', '--min-workspaces' => '10',
    ]);
    expect($exit)->toBe(2)->and(Artisan::output())->toContain('can only be raised');
});

it('reports only complete days within one year, under a valid slug', function (array $options) {
    $exit = Artisan::call('formy:signing-report-dataset', $options);

    expect($exit)->toBe(2);
})->with([
    'period not over' => [['--slug' => 'signing-2026', '--from' => '2026-01-01', '--to' => '2026-10-18']],
    'longer than a year' => [['--slug' => 'signing-2026', '--from' => '2025-01-01', '--to' => '2026-10-01']],
    'not a calendar date' => [['--slug' => 'signing-2026', '--from' => '2026-02-30', '--to' => '2026-10-01']],
    'empty period' => [['--slug' => 'signing-2026', '--from' => '2026-10-01', '--to' => '2026-10-01']],
    'slug with a path' => [['--slug' => '../signing', '--from' => '2026-09-01', '--to' => '2026-10-01']],
]);

it('refuses activity from before the privacy policy allows statistics (section 15, 1 December 2026)', function () {
    $shipped = (require base_path('config/reports.php'))['signing']['earliest_activity'];
    config(['reports.signing.earliest_activity' => $shipped]);
    $this->travelTo(Carbon::parse('2027-01-02T12:00:00Z'));

    expect($shipped)->toBe('2026-12-01');

    $exit = Artisan::call('formy:signing-report-dataset', ['--slug' => 'signing-2026', '--from' => '2026-11-30', '--to' => '2027-01-01']);
    expect($exit)->toBe(2)
        ->and(Artisan::output())->toContain('only from activity on or after 2026-12-01');

    $exit = Artisan::call('formy:signing-report-dataset', ['--slug' => 'signing-2026-12', '--from' => '2026-12-01', '--to' => '2027-01-01']);
    expect($exit)->toBe(0);
});

it('runs only an approved edition, over exactly its period', function () {
    $shipped = (require base_path('config/reports.php'))['signing'];
    config(['reports.signing.earliest_activity' => $shipped['earliest_activity'], 'reports.signing.approved_editions' => $shipped['approved_editions']]);

    // Tomer's decision of 2026-11-16: the first edition is Q1 2027, and nothing else.
    expect($shipped['approved_editions'])->toBe(['signing-2027-q1' => ['from' => '2027-01-01', 'to' => '2027-04-01']]);

    // Before the quarter is over, even the approved edition is refused.
    $this->travelTo(Carbon::parse('2027-03-31T12:00:00Z'));
    expect(Artisan::call('formy:signing-report-dataset', ['--slug' => 'signing-2027-q1', '--from' => '2027-01-01', '--to' => '2027-04-01']))->toBe(2);

    $this->travelTo(Carbon::parse('2027-04-05T08:00:00Z'));
    foreach ([
        ['signing-2027-q1', '2027-01-01', '2027-03-31'],
        ['signing-2027-q1', '2026-12-01', '2027-04-01'],
        ['signing-2027-q1', '2027-01-02', '2027-04-01'],
        ['signing-2026-12', '2026-12-01', '2027-01-01'],
        ['signing-2027', '2027-01-01', '2027-04-01'],
    ] as [$slug, $from, $to]) {
        $exit = Artisan::call('formy:signing-report-dataset', ['--slug' => $slug, '--from' => $from, '--to' => $to]);
        expect($exit)->toBe(2)
            ->and(Artisan::output())->toContain('not an approved edition');
    }

    $exit = Artisan::call('formy:signing-report-dataset', ['--slug' => 'signing-2027-q1', '--from' => '2027-01-01', '--to' => '2027-04-01']);
    expect($exit)->toBe(0)
        ->and(json_decode(trim(Artisan::output()), true)['period'])->toBe(['from' => '2027-01-01', 'to_exclusive' => '2027-04-01', 'timezone' => 'Asia/Jerusalem']);
});

it('prints the dataset as one JSON document and nothing else', function () {
    $exit = Artisan::call('formy:signing-report-dataset', ['--slug' => 'signing-fixture', '--from' => '2026-09-01', '--to' => '2026-10-01']);
    $output = trim(Artisan::output());

    expect($exit)->toBe(0)
        ->and(substr_count($output, "\n"))->toBe(0)
        ->and(json_decode($output, true)['metrics']['device']['n'])->toBe(21);
});

it('suppresses everything under the production floors', function () {
    config(['reports.signing.min_workspaces' => 50, 'reports.signing.min_events' => 1000, 'reports.signing.max_workspace_share' => 0.25]);

    $dataset = fixtureDataset();

    foreach ($dataset['metrics'] as $name => $metric) {
        expect($metric['status'], $name)->toBe('suppressed')
            ->and($metric, $name)->not->toHaveKey('cells');
    }
});
