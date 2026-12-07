<?php

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Forms\ActivationReportWindow;
use App\Service\Forms\CreatorActivationReport;
use App\Service\Revenue\RevenueMetricsReport;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-09-09T12:00:00Z'));
});

function creatorActivationUser(array $attributes = []): User
{
    return User::factory()->create($attributes + [
        'email' => Str::uuid().'@business-fixture.invalid',
        'created_at' => '2026-08-01 00:00:00',
    ]);
}

function creatorActivationForm(User $user, string $created = '2026-08-01 00:00:00', ?string $published = '2026-08-02 00:00:00'): Form
{
    $form = test()->createForm($user, test()->createUserWorkspace($user), [
        'visibility' => 'draft', 'created_at' => $created,
    ]);
    $form->forceFill(['publication_observed_at' => $published, 'published_at' => $published])->saveQuietly();

    return $form;
}

function creatorActivationResponse(Form $form, string $created = '2026-08-03 00:00:00', ?string $completed = '2026-08-03 00:00:00', array $attributes = []): FormSubmission
{
    $submission = $form->submissions()->make($attributes + [
        'status' => FormSubmission::STATUS_COMPLETED, 'data' => [],
    ]);
    $submission->forceFill(['created_at' => $created, 'completed_at' => $completed])->saveQuietly();

    return $submission;
}

function creatorActivationAudit(array $attributes, string $time): AdminAuditLog
{
    $event = new AdminAuditLog($attributes + [
        'status' => AdminAuditLog::STATUS_SUCCESS, 'actor_type' => AdminAuditLog::ACTOR_USER, 'category' => 'form',
    ]);
    $event->created_at = $time;
    $event->save();

    return $event;
}

function creatorActivationFixtureReport(): array
{
    return app(CreatorActivationReport::class)->report(
        CarbonImmutable::parse('2026-08-01T00:00:00Z'),
        CarbonImmutable::parse('2026-09-09T12:00:00Z'),
        CarbonImmutable::parse('2026-09-09T12:00:00Z'),
    );
}

it('uses half-open signups and only exactly mature D7 and D30 denominators', function () {
    foreach ([
        '2026-07-31 23:59:59', '2026-08-01 00:00:00', '2026-08-10 12:00:00',
        '2026-08-10 12:00:01', '2026-09-02 12:00:00', '2026-09-02 12:00:01',
        '2026-09-09 12:00:00',
    ] as $signup) {
        creatorActivationUser(['created_at' => $signup]);
    }
    $totals = creatorActivationFixtureReport()['totals'];

    expect($totals['cohort_accounts'])->toBe(5)
        ->and($totals['as_of']['eligible_accounts'])->toBe(5)
        ->and($totals['d7']['eligible_accounts'])->toBe(4)
        ->and($totals['d7']['immature_accounts'])->toBe(1)
        ->and($totals['d30']['eligible_accounts'])->toBe(2)
        ->and($totals['d30']['immature_accounts'])->toBe(3)
        ->and($totals['d7']['accounts_without_observed_activation'])->toBe(4)
        ->and($totals['d7']['activation'])->toBe([
            'status' => 'observed_lower_bound', 'numerator' => 0, 'denominator' => 4, 'rate' => 0.0,
        ]);
});

it('withholds rates rather than treating immature creators as failures', function () {
    $user = creatorActivationUser(['created_at' => '2026-09-08 00:00:00']);
    creatorActivationResponse(
        creatorActivationForm($user, '2026-09-08 00:00:00', '2026-09-08 01:00:00'),
        '2026-09-08 02:00:00',
        '2026-09-08 02:00:00',
    );
    $totals = creatorActivationFixtureReport()['totals'];

    expect($totals['as_of']['accounts_completed_response'])->toBe(1)
        ->and($totals['d7']['activation'])->toBe([
            'status' => 'no_eligible_accounts', 'numerator' => 0, 'denominator' => 0, 'rate' => null,
        ])->and($totals['d30']['accounts_completed_response'])->toBe(0);
});

it('counts inclusive horizon endpoints but not one second later', function (string $completed, int $d7, int $d30) {
    creatorActivationResponse(creatorActivationForm(creatorActivationUser()), '2026-08-03 00:00:00', $completed);
    $totals = creatorActivationFixtureReport()['totals'];
    expect($totals['d7']['accounts_completed_response'])->toBe($d7)
        ->and($totals['d30']['accounts_completed_response'])->toBe($d30);
})->with([
    ['2026-08-08 00:00:00', 1, 1],
    ['2026-08-08 00:00:01', 0, 1],
    ['2026-08-31 00:00:00', 0, 1],
    ['2026-08-31 00:00:01', 0, 0],
]);

it('normalizes timezone-qualified bounds without mutating inputs or using calendar-day maturity', function () {
    creatorActivationResponse(creatorActivationForm(creatorActivationUser()));
    $from = CarbonImmutable::parse('2026-08-01T03:00:00+03:00');
    $to = CarbonImmutable::parse('2026-09-09T15:00:00+03:00');
    $report = app(CreatorActivationReport::class)->report($from, $to, $to);

    expect($report)->toBe(creatorActivationFixtureReport())
        ->and($from->format('P'))->toBe('+03:00');

    $user = creatorActivationUser(['created_at' => '2026-03-06 17:00:00']);
    creatorActivationResponse(
        creatorActivationForm($user, '2026-03-06 17:00:00', '2026-03-06 18:00:00'),
        '2026-03-06 19:00:00',
        '2026-03-13 17:00:00'
    );
    $dst = app(CreatorActivationReport::class)->report(
        CarbonImmutable::parse('2026-03-06T12:00:00-05:00'),
        CarbonImmutable::parse('2026-03-07T12:00:00-05:00'),
        CarbonImmutable::parse('2026-03-13T13:00:00-04:00'),
    );
    expect($dst['totals']['d7']['accounts_completed_response'])->toBe(1);
});

it('requires publication and completion on the same creator-owned form', function () {
    $user = creatorActivationUser();
    creatorActivationForm($user);
    creatorActivationResponse(creatorActivationForm($user, published: null));

    $totals = creatorActivationFixtureReport()['totals']['d7'];
    expect($totals['accounts_created'])->toBe(1)
        ->and($totals['accounts_published'])->toBe(1)
        ->and($totals['accounts_completed_response'])->toBe(0)
        ->and($totals['accounts_with_missing_publication_evidence'])->toBe(1);
});

it('rejects out-of-order form and response histories', function (string $created, string $published, string $completed) {
    creatorActivationResponse(creatorActivationForm(creatorActivationUser(), $created, $published), $completed, $completed);
    expect(creatorActivationFixtureReport()['totals']['d7']['accounts_completed_response'])->toBe(0);
})->with([
    ['2026-07-31 00:00:00', '2026-08-02 00:00:00', '2026-08-03 00:00:00'],
    ['2026-08-03 00:00:00', '2026-08-02 00:00:00', '2026-08-04 00:00:00'],
    ['2026-08-01 00:00:00', '2026-08-04 00:00:00', '2026-08-03 00:00:00'],
]);

it('counts an owner-entered record without requiring an external signer or completed routing', function () {
    $user = creatorActivationUser();
    foreach ([1, 2] as $number) {
        creatorActivationResponse(creatorActivationForm($user), attributes: [
            'data' => ['email' => $user->email, 'private_answer' => 'Owner business receipt 93847'],
            'routing_status' => FormSubmission::ROUTING_IN_PROGRESS,
        ]);
    }
    $report = creatorActivationFixtureReport();
    expect($report['totals']['d7']['accounts_completed_response'])->toBe(1)
        ->and($report['totals']['d7']['completed_response_forms'])->toBe(2)
        ->and(json_encode($report))->not->toContain($user->email, 'Owner business receipt', 'private_answer');
});

it('keeps delayed partial completions out of earlier windows and ignores current partial rows', function () {
    $form = creatorActivationForm(creatorActivationUser());
    creatorActivationResponse($form, '2026-08-03 00:00:00', '2026-08-09 00:00:00', ['completion_time' => 5]);
    creatorActivationResponse($form, '2026-08-03 00:00:00', null, ['status' => FormSubmission::STATUS_PARTIAL]);
    $report = creatorActivationFixtureReport();
    expect($report['totals']['d7']['accounts_completed_response'])->toBe(0)
        ->and($report['totals']['d7']['undated_completed_responses'])->toBe(0)
        ->and($report['totals']['d30']['accounts_completed_response'])->toBe(1);
});

it('does not accept a response predating its form or a failed publication audit', function () {
    $user = creatorActivationUser();
    $form = creatorActivationForm($user, '2026-08-02 00:00:00', '2026-08-03 00:00:00');
    creatorActivationResponse($form, '2026-08-01 00:00:00', '2026-08-04 00:00:00');
    $draft = creatorActivationForm($user, published: null);
    creatorActivationResponse($draft);
    creatorActivationAudit([
        'action' => 'form.visibility_changed', 'actor_id' => $user->id, 'status' => 'failure',
        'target_type' => $draft->getMorphClass(), 'target_id' => (string) $draft->id,
        'meta' => ['changes' => ['visibility' => ['to' => 'public']]],
    ], '2026-08-02 00:00:00');
    expect(creatorActivationFixtureReport()['totals']['d7']['accounts_completed_response'])->toBe(0);
});

it('does not mistake backfilled publication or email milestone timestamps for completion evidence', function () {
    $form = creatorActivationForm(creatorActivationUser(), published: null);
    $form->forceFill(['visibility' => 'public', 'published_at' => '2026-08-02 00:00:00'])->saveQuietly();
    creatorActivationResponse($form, completed: null, attributes: ['completion_time' => 120]);
    DB::table('form_email_events')->insert([
        'form_id' => $form->id, 'event_key' => 'form.first_submission',
        'created_at' => '2026-08-03 00:00:00', 'updated_at' => '2026-08-03 00:00:00', 'processed_at' => now(),
    ]);
    $totals = creatorActivationFixtureReport()['totals']['d7'];

    expect($totals['accounts_published'])->toBe(0)
        ->and($totals['accounts_completed_response'])->toBe(0)
        ->and($totals['unverified_legacy_publication_forms'])->toBe(1)
        ->and($totals['undated_completed_responses'])->toBe(1)
        ->and($totals['accounts_with_undated_completed_responses'])->toBe(1)
        ->and($totals['accounts_without_observed_activation'])->toBe(1);
});

it('uses successful exact-target historical creation and completion audits without reading answers', function () {
    $user = creatorActivationUser();
    $form = creatorActivationForm($user, published: null);
    $submission = creatorActivationResponse($form, completed: null);
    creatorActivationAudit([
        'action' => 'form.created', 'actor_id' => $user->id, 'target_type' => $form->getMorphClass(),
        'target_id' => (string) $form->id, 'meta' => ['visibility' => 'public'],
    ], '2026-08-01 00:00:00');
    $event = creatorActivationAudit([
        'action' => 'submission.created', 'actor_type' => 'guest', 'target_type' => $submission->getMorphClass(),
        'target_id' => '0'.$submission->id, 'meta' => ['form_id' => $form->id, 'status' => 'completed'],
    ], '2026-08-03 00:00:00');
    expect(creatorActivationFixtureReport()['totals']['d7']['accounts_completed_response'])->toBe(0);

    $event->update(['target_id' => (string) $submission->id]);
    $report = creatorActivationFixtureReport();
    expect($report['totals']['d7']['accounts_completed_response'])->toBe(1)
        ->and($report['totals']['d7']['undated_completed_responses'])->toBe(0);

    $event->update(['meta' => ['form_id' => $form->id, 'status' => 'partial']]);
    expect(creatorActivationFixtureReport()['totals']['d7']['accounts_completed_response'])->toBe(0);
});

it('excludes configured staff and retained role snapshots only from the new population', function () {
    $regular = creatorActivationUser();
    creatorActivationResponse(creatorActivationForm($regular));
    creatorActivationUser(['blocked_at' => now()]);
    foreach (['example.test', 'example.com', 'formy.co.il', 'codepal.ai'] as $domain) {
        creatorActivationUser(['email' => 'fixture@'.$domain]);
    }
    foreach (['admin', 'moderator', 'template_editor'] as $role) {
        $configured = creatorActivationUser();
        config(["opnform.{$role}_emails" => [' '.strtoupper($configured->email).' ']]);
        $historical = creatorActivationUser();
        creatorActivationAudit([
            'action' => 'auth.login', 'category' => 'auth', 'actor_id' => $historical->id,
            'actor_type' => 'user', 'actor_role' => $role,
        ], '2026-08-02 00:00:00');
    }
    $baseCount = app(RevenueMetricsReport::class)->eligibleUsers()->count();
    $report = creatorActivationFixtureReport();

    expect($baseCount)->toBe(4)
        ->and($report['totals']['cohort_accounts'])->toBe(1)
        ->and($report['excluded_accounts'])->toBe(['base_policy' => 8, 'retained_staff_role' => 3])
        ->and(app(RevenueMetricsReport::class)->eligibleUsers()->count())->toBe($baseCount);
});

it('does not let durable timestamps bypass contradictory or impersonated form creation evidence', function (string $kind) {
    $user = creatorActivationUser();
    $other = creatorActivationUser(['created_at' => '2026-07-01 00:00:00']);
    $form = creatorActivationForm($user);
    creatorActivationResponse($form);
    creatorActivationAudit([
        'action' => 'form.created', 'actor_id' => $kind === 'different_creator' ? $other->id : $user->id,
        'impersonator_id' => $kind === 'impersonated' ? $other->id : null,
        'target_type' => $form->getMorphClass(), 'target_id' => (string) $form->id, 'meta' => ['visibility' => 'draft'],
    ], '2026-08-01 00:00:00');

    $metrics = creatorActivationFixtureReport()['totals']['d7'];
    expect($metrics['eligible_accounts'])->toBe(1)
        ->and($metrics['excluded_or_unordered_forms'])->toBe(1)
        ->and($metrics['accounts_completed_response'])->toBe(0);
})->with(['different_creator', 'impersonated']);

it('rejects staff or impersonated publication and completion audits without a timestamp-coincidence loophole', function (string $stage, int $delay) {
    $user = creatorActivationUser();
    $staff = creatorActivationUser(['created_at' => '2026-07-01 00:00:00']);
    $form = creatorActivationForm($user);
    $submission = creatorActivationResponse($form);
    creatorActivationAudit([
        'action' => $stage === 'publication' ? 'form.visibility_changed' : 'submission.created',
        'actor_id' => $user->id, 'impersonator_id' => $staff->id,
        'target_type' => $stage === 'publication' ? $form->getMorphClass() : $submission->getMorphClass(),
        'target_id' => (string) ($stage === 'publication' ? $form->id : $submission->id),
        'meta' => $stage === 'publication'
            ? ['changes' => ['visibility' => ['from' => 'draft', 'to' => 'public']]]
            : ['form_id' => $form->id, 'status' => 'completed'],
    ], CarbonImmutable::parse($stage === 'publication' ? '2026-08-02 00:00:00' : '2026-08-03 00:00:00')
        ->addSeconds($delay)->toDateTimeString());

    expect(creatorActivationFixtureReport()['totals']['d7']['accounts_completed_response'])->toBe(0);
})->with([['publication', 0], ['completion', 0], ['publication', 1], ['completion', 1]]);

it('keeps unknown first touch unknown and withholds arbitrary source labels and private landing paths', function () {
    foreach ([
        [],
        ['acquisition_channel' => 'direct', 'first_landing_page' => '/'],
        ['acquisition_channel' => 'organic', 'first_referrer_domain' => 'google.co.il', 'first_landing_page' => '/features/digital-signature'],
        ['acquisition_channel' => 'paid', 'first_utm_source' => 'google', 'first_landing_page' => '/pricing'],
        ['acquisition_channel' => 'referral', 'first_referrer_domain' => 'chatgpt.com', 'first_landing_page' => '/tools/quote-generator'],
        ['acquisition_channel' => 'referral', 'first_utm_source' => 'chatgpt', 'first_landing_page' => '/solutions/small-business'],
        ['first_utm_source' => 'private-person@business-fixture.invalid', 'first_landing_page' => '/forms/private-93847?answer=secret#token'],
        ['acquisition_channel' => 'referral', 'first_utm_source' => 'form', 'first_utm_campaign' => 'form_93847', 'first_landing_page' => '/made-with-formy'],
    ] as $attributes) {
        $user = creatorActivationUser($attributes + ['acquisition_data' => ['gclid' => 'private-click-93847']]);
        creatorActivationResponse(creatorActivationForm($user));
    }
    $report = creatorActivationFixtureReport();
    $dimensions = collect($report['segments'])->pluck('acquisition');
    expect($report['totals']['cohort_accounts'])->toBe(8)
        ->and(collect($report['segments'])->sum('d7.accounts_completed_response'))->toBe(8)
        ->and($dimensions->where('channel', 'unknown'))->toHaveCount(2)
        ->and($dimensions->where('channel', 'direct'))->toHaveCount(1)
        ->and($dimensions->firstWhere('source', 'other_recorded')['landing_family'])->toBe('application_withheld')
        ->and($dimensions->firstWhere('source', 'google.co.il')['source_basis'])->toBe('first_referrer_domain')
        ->and($dimensions->firstWhere('source', 'chatgpt.com')['landing_family'])->toBe('tools')
        ->and($dimensions->firstWhere('source', 'chatgpt')['landing_family'])->toBe('solutions')
        // The form credit is a first-party source worth reporting; the form id
        // in its campaign tag is never part of the aggregate.
        ->and($dimensions->firstWhere('source', 'form')['source_basis'])->toBe('first_utm_source')
        ->and(json_encode($report))->not->toContain('private-person', 'private-93847', 'private-click-93847', 'answer=secret', 'form_93847');
});

it('reports stored AI-assistant first touches as their own channel and keeps assistant sources visible', function () {
    foreach ([
        ['acquisition_channel' => 'social', 'first_utm_source' => 'chatgpt.com'],
        ['acquisition_channel' => 'referral', 'first_referrer_domain' => 'perplexity.ai'],
        ['acquisition_channel' => 'organic', 'first_referrer_domain' => 'gemini.google.com'],
        ['acquisition_channel' => 'ai_assistant', 'first_referrer_domain' => 'claude.ai'],
        ['acquisition_channel' => 'paid', 'first_utm_source' => 'chatgpt.com', 'first_utm_medium' => 'cpc'],
        ['acquisition_channel' => 'organic', 'first_referrer_domain' => 'google.co.il'],
    ] as $attributes) {
        creatorActivationResponse(creatorActivationForm(creatorActivationUser($attributes)));
    }
    $dimensions = collect(creatorActivationFixtureReport()['segments'])->pluck('acquisition');

    expect($dimensions->where('channel', 'ai_assistant')->pluck('source')->sort()->values()->all())
        ->toBe(['chatgpt.com', 'claude.ai', 'gemini.google.com', 'perplexity.ai'])
        ->and($dimensions->firstWhere('channel', 'paid')['source'])->toBe('chatgpt.com')
        ->and($dimensions->firstWhere('channel', 'organic')['source'])->toBe('google.co.il');
});

it('retains soft-deleted evidence but reports hard-deletion gaps without resurrecting a form', function () {
    $user = creatorActivationUser();
    $form = creatorActivationForm($user);
    creatorActivationResponse($form);
    creatorActivationAudit([
        'action' => 'form.created', 'actor_id' => $user->id, 'target_type' => $form->getMorphClass(),
        'target_id' => (string) $form->id, 'meta' => ['visibility' => 'draft'],
    ], '2026-08-01 00:00:00');
    $form->delete();
    $totals = creatorActivationFixtureReport()['totals']['d7'];
    expect($totals['accounts_completed_response'])->toBe(1)
        ->and($totals['currently_soft_deleted_forms'])->toBe(1);

    $form->forceDelete();
    $totals = creatorActivationFixtureReport()['totals']['d7'];
    expect($totals['accounts_completed_response'])->toBe(0)
        ->and($totals['unlinked_creation_events'])->toBe(1)
        ->and($totals['accounts_without_observed_activation'])->toBe(1);
});

it('rejects excessive, reversed, future and fractional observation windows', function () {
    foreach ([
        ['2026-08-01', '2026-07-31', '2026-09-09'],
        ['2026-08-01', '2026-09-10', '2026-09-09'],
        ['2026-08-01', '2026-09-09', '2026-09-10'],
        ['2026-01-01', '2026-04-04 00:00:01', '2026-09-09'],
        ['2025-08-01', '2025-08-02', '2026-09-09'],
        ['2026-08-01 00:00:00.1', '2026-08-02', '2026-09-09'],
    ] as $bounds) {
        expect(fn () => app(CreatorActivationReport::class)->report(...array_map(fn ($date) => CarbonImmutable::parse($date), $bounds)))
            ->toThrow(InvalidArgumentException::class);
    }
    foreach (['2026-02-30T00:00:00Z', '2026-08-01', '2026-08-01T00:00:00+25:00'] as $value) {
        expect(fn () => ActivationReportWindow::timestamp($value))->toThrow(InvalidArgumentException::class);
    }
});

it('fails instead of truncating cohorts above the account cap', function () {
    $rows = [];
    for ($i = 0; $i < 10001; $i++) {
        $rows[] = ['name' => 'Fixture', 'email' => "creator{$i}@business-fixture.invalid", 'password' => 'not-used', 'created_at' => '2026-08-01 00:00:00'];
    }
    foreach (array_chunk($rows, 500) as $batch) {
        DB::table('users')->insert($batch);
    }
    expect(fn () => creatorActivationFixtureReport())->toThrow(InvalidArgumentException::class, 'maximum 10000 accounts');
});

it('offers an authorized read-only API and command with strict bounds', function () {
    $user = creatorActivationUser();
    creatorActivationResponse(creatorActivationForm($user));
    $query = ['from' => '2026-08-01T00:00:00Z', 'to' => '2026-09-01T00:00:00Z', 'as_of' => '2026-09-09T12:00:00Z'];
    $url = '/admin/analytics/creator-activation?'.http_build_query($query);
    $this->getJson($url)->assertUnauthorized();
    $this->actingAs($user)->getJson($url)->assertForbidden();
    $admin = creatorActivationUser(['created_at' => '2026-07-01 00:00:00']);
    config(['opnform.admin_emails' => [$admin->email]]);
    $response = $this->actingAs($admin)->getJson($url)->assertSuccessful()
        ->assertJsonPath('contract', CreatorActivationReport::CONTRACT)
        ->assertJsonPath('totals.d7.activation.numerator', 1)
        ->assertJsonPath('totals.d7.activation.denominator', 1);
    expect($response->headers->get('Cache-Control'))->toContain('no-store');
    $this->getJson('/admin/analytics/creator-activation')->assertUnprocessable()->assertJsonValidationErrors(['from', 'to', 'as_of']);
    $this->getJson('/admin/analytics/creator-activation?'.http_build_query(array_replace($query, ['from' => '2026-02-30T00:00:00Z'])))
        ->assertUnprocessable()->assertJsonValidationErrors('from');
    $this->getJson('/admin/analytics/creator-activation?'.http_build_query(array_replace($query, ['as_of' => '2026-09-10T00:00:00Z'])))
        ->assertUnprocessable()->assertJsonValidationErrors('from');

    $before = [Form::count(), FormSubmission::count(), AdminAuditLog::count()];
    $this->artisan('formy:creator-activation', [
        '--from' => $query['from'], '--to' => $query['to'], '--as-of' => $query['as_of'],
    ])->expectsOutputToContain('"contract": "completed-response-activation-v1"')->assertSuccessful();
    expect([Form::count(), FormSubmission::count(), AdminAuditLog::count()])->toBe($before);
    $this->artisan('formy:creator-activation', [
        '--from' => '2026-02-30T00:00:00Z', '--to' => $query['to'], '--as-of' => $query['as_of'],
    ])->assertExitCode(2);
    $this->artisan('formy:creator-activation')->assertExitCode(2);
});
