<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Forms\CreatorActivationReport;
use App\Service\Forms\CreatorReturnReport;
use App\Service\Forms\CreatorReturnReportWindow;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-09-09T12:00:00Z'));
    Http::preventStrayRequests();
    Event::fake([FormSubmitted::class]);
});

function returnCreator(array $attributes = []): User
{
    return User::factory()->create($attributes + [
        'email' => Str::uuid().'@business-fixture.invalid', 'created_at' => '2026-01-01 00:00:00',
    ]);
}

function returnForm(User $user, array $attributes = []): Form
{
    $form = test()->createForm($user, test()->createUserWorkspace($user), [
        'visibility' => 'draft',
        'properties' => [['id' => 'record', 'name' => 'Business record', 'type' => 'text']],
    ]);
    $form->forceFill($attributes + [
        'created_at' => '2026-01-02 00:00:00', 'publication_observed_at' => '2026-01-03 00:00:00',
    ])->saveQuietly();

    return $form;
}

function returnResponse(Form $form, ?string $completed = '2026-08-03 00:00:00', array $attributes = []): FormSubmission
{
    $submission = $form->submissions()->make([
        'status' => 'completed', 'data' => ['record' => 'PRIVATE_RECEIPT_92817'],
    ]);
    $submission->forceFill($attributes + [
        'completed_at' => $completed, 'created_at' => '2026-07-01 00:00:00',
    ])->saveQuietly();

    return $submission;
}

function returnAudit(Form|FormSubmission $target, string $action, string $time, array $attributes = []): AdminAuditLog
{
    $event = new AdminAuditLog($attributes + [
        'action' => $action, 'category' => $target instanceof Form ? 'form' : 'submission',
        'status' => 'success', 'actor_type' => $target instanceof Form ? 'user' : 'guest',
        'actor_id' => $target instanceof Form ? $target->creator_id : null,
        'target_id' => (string) $target->id, 'target_type' => $target->getMorphClass(),
        'meta' => $target instanceof Form
            ? ['visibility' => 'public']
            : ['form_id' => $target->form_id, 'status' => 'completed'],
    ]);
    $event->created_at = $time;
    $event->save();

    return $event;
}

function returnReport(array $bounds = []): array
{
    $bounds += [
        'from' => '2026-08-01T00:00:00Z', 'to' => '2026-09-01T00:00:00Z',
        'as_of' => '2026-09-09T12:00:00Z', 'history_from' => '2026-07-01T00:00:00Z',
    ];

    return app(CreatorReturnReport::class)->report(...array_map(
        fn ($key) => CarbonImmutable::parse($bounds[$key]),
        ['from', 'to', 'as_of', 'history_from'],
    ));
}

it('requires another response in the inclusive elapsed 24-hour through 30-day interval', function (string $return, int $expected) {
    $form = returnForm(returnCreator());
    returnResponse($form);
    returnResponse($form, $return);
    $totals = returnReport()['totals'];

    expect($totals['cohort_accounts'])->toBe(1)
        ->and($totals['mature_accounts'])->toBe(1)
        ->and($totals['observed_returning_accounts'])->toBe($expected)
        ->and($totals['return_24h_30d'])->toBe([
            'status' => 'observed_lower_bound', 'reason' => null,
            'numerator' => $expected, 'denominator' => 1, 'rate' => (float) $expected,
        ]);
})->with([
    ['2026-08-03 00:00:00', 0],
    ['2026-08-03 23:59:59', 0],
    ['2026-08-04 00:00:00', 1],
    ['2026-09-02 00:00:00', 1],
    ['2026-09-02 00:00:01', 0],
]);

it('uses activation rather than signup as the anchor and retains much older accounts and drafts', function () {
    $user = returnCreator(['created_at' => '2022-01-01 00:00:00']);
    $form = returnForm($user, ['created_at' => '2023-01-01 00:00:00', 'publication_observed_at' => '2023-02-01 00:00:00']);
    returnResponse($form, attributes: ['created_at' => '2024-01-01 00:00:00']);
    returnResponse($form, '2026-08-04 00:00:00', ['created_at' => '2024-02-01 00:00:00']);
    $report = returnReport();

    expect($report['population']['eligible_candidate_accounts'])->toBe(1)
        ->and($report['totals']['cohort_accounts'])->toBe(1)
        ->and($report['totals']['return_24h_30d']['numerator'])->toBe(1)
        ->and($report['totals']['coverage']['left_censored_accounts'])->toBe(1)
        ->and($report['evidence_policy']['first_ever_activation'])->toContain('unavailable');
});

it('vetoes cohort admission when retained evidence proves earlier activation even before history_from', function (string $earlier, string $bucket, bool $auditOnly) {
    $user = returnCreator(['created_at' => '2024-01-01 00:00:00']);
    $form = returnForm($user, ['created_at' => '2024-01-02 00:00:00', 'publication_observed_at' => '2024-01-03 00:00:00']);
    $old = returnResponse($form, $auditOnly ? null : $earlier, ['created_at' => '2024-02-01 00:00:00']);
    if ($auditOnly) {
        returnAudit($old, 'submission.created', $earlier);
    }
    returnResponse($form);
    returnResponse($form, '2026-08-04 00:00:00');
    $report = returnReport();

    expect($report['population']['eligible_candidate_accounts'])->toBe(1)
        ->and($report['population']['selection'][$bucket])->toBe(1)
        ->and($report['totals']['cohort_accounts'])->toBe(0)
        ->and($report['totals']['return_24h_30d']['rate'])->toBeNull();
})->with([
    ['2026-07-31 23:59:59', 'first_observed_between_history_and_cohort', false],
    ['2026-06-30 23:59:59', 'first_observed_before_history', false],
    ['2024-03-01 00:00:00', 'first_observed_before_history', true],
]);

it('selects first observed activation on a half-open cohort without clipping historical evidence to it', function () {
    foreach (['2026-07-31 23:59:59', '2026-08-01 00:00:00', '2026-08-31 23:59:59', '2026-09-01 00:00:00'] as $completed) {
        returnResponse(returnForm(returnCreator()), $completed);
    }
    $report = returnReport();
    expect($report['population']['eligible_candidate_accounts'])->toBe(3)
        ->and($report['population']['selection']['first_observed_between_history_and_cohort'])->toBe(1)
        ->and($report['totals']['cohort_accounts'])->toBe(2)
        ->and($report['totals']['mature_accounts'])->toBe(1)
        ->and($report['totals']['immature_accounts'])->toBe(1);
});

it('requires the full thirty-day opportunity even when an immature creator already returned', function () {
    foreach (['2026-08-10 12:00:00', '2026-08-10 12:00:01'] as $anchor) {
        $form = returnForm(returnCreator());
        returnResponse($form, $anchor);
        returnResponse($form, '2026-08-12 00:00:00');
    }
    $totals = returnReport()['totals'];

    expect($totals['cohort_accounts'])->toBe(2)
        ->and($totals['mature_accounts'])->toBe(1)
        ->and($totals['immature_accounts'])->toBe(1)
        ->and($totals['observed_returning_accounts'])->toBe(2)
        ->and($totals['mature_returning_accounts'])->toBe(1)
        ->and($totals['immature_observed_returning_accounts'])->toBe(1)
        ->and($totals['return_24h_30d']['denominator'])->toBe(1);
});

it('does not count a future-dated completion as an observed immature return', function () {
    $form = returnForm(returnCreator());
    returnResponse($form);
    returnResponse($form, '2026-08-04 00:00:00');
    $totals = returnReport(['to' => '2026-08-03T00:00:01Z', 'as_of' => '2026-08-03T23:59:59Z'])['totals'];

    expect($totals['cohort_accounts'])->toBe(1)
        ->and($totals['immature_accounts'])->toBe(1)
        ->and($totals['observed_returning_accounts'])->toBe(0)
        ->and($totals['return_24h_30d']['rate'])->toBeNull();
});

it('finds earlier activation across all eligible owned forms rather than only the dated seed form', function () {
    $owner = returnCreator();
    $older = returnForm($owner);
    returnResponse($older, '2026-06-01 00:00:00', ['created_at' => '2026-05-01 00:00:00']);
    $recent = returnForm($owner);
    returnResponse($recent);
    returnResponse($recent, '2026-08-04 00:00:00');
    $report = returnReport();

    expect($report['population']['selection']['first_observed_before_history'])->toBe(1)
        ->and($report['totals']['cohort_accounts'])->toBe(0);
});

it('reports unavailable rates for empty or entirely immature cohorts, not zero retention', function (bool $withReturn) {
    if ($withReturn) {
        $form = returnForm(returnCreator());
        returnResponse($form, '2026-08-20 00:00:00');
        returnResponse($form, '2026-08-21 00:00:00');
    }
    $totals = returnReport()['totals'];
    expect($totals['observed_returning_accounts'])->toBe((int) $withReturn)
        ->and($totals['return_24h_30d'])->toBe([
            'status' => 'unavailable', 'reason' => 'no_mature_accounts', 'numerator' => 0, 'denominator' => 0, 'rate' => null,
        ]);
})->with([false, true]);

it('uses UTC elapsed days across DST and normalizes equivalent timezone inputs', function () {
    $form = returnForm(returnCreator());
    returnResponse($form);
    returnResponse($form, '2026-08-04 00:00:00');
    expect(returnReport([
        'from' => '2026-08-01T03:00:00+03:00', 'to' => '2026-09-01T03:00:00+03:00',
        'as_of' => '2026-09-09T15:00:00+03:00', 'history_from' => '2026-07-01T03:00:00+03:00',
    ]))->toBe(returnReport());

    $dst = returnForm(returnCreator());
    returnResponse($dst, '2026-03-06 17:00:00', ['created_at' => '2026-03-01 00:00:00']);
    returnResponse($dst, '2026-03-07 17:00:00', ['created_at' => '2026-03-01 00:00:00']);
    $report = returnReport([
        'from' => '2026-03-06T12:00:00-05:00', 'to' => '2026-03-07T12:00:00-05:00',
        'as_of' => '2026-04-05T13:00:00-04:00', 'history_from' => '2026-03-01T00:00:00Z',
    ]);
    expect($report['totals']['return_24h_30d']['numerator'])->toBe(1)
        ->and($report['totals']['mature_accounts'])->toBe(1);
});

it('counts returns on any eligible creator-owned published form, including owner-entered business records', function () {
    $owner = returnCreator();
    $firstForm = returnForm($owner);
    $otherForm = returnForm($owner);
    returnResponse($firstForm);
    returnResponse($otherForm, '2026-08-04 00:00:00', [
        'routing_status' => 'in_progress', 'data' => ['email' => $owner->email, 'record' => 'PRIVATE_OWNER_QUOTE_92817'],
    ]);
    returnResponse($otherForm, '2026-08-05 00:00:00');
    $report = returnReport();

    expect($report['totals']['return_24h_30d']['numerator'])->toBe(1)
        ->and($report['totals']['cohort_accounts'])->toBe(1)
        ->and(json_encode($report))->not->toContain($owner->email, 'PRIVATE_OWNER_QUOTE', 'PRIVATE_RECEIPT');
});

it('does not count another creators form or a form published after the proposed return', function (string $kind) {
    $user = returnCreator();
    returnResponse(returnForm($user));
    $other = returnForm($kind === 'other_owner' ? returnCreator(['email' => 'staff@example.test']) : $user, [
        'publication_observed_at' => match ($kind) {
            'unpublished' => null,
            'late_publication' => '2026-08-05 00:00:00',
            default => '2026-01-03 00:00:00',
        },
    ]);
    if ($kind === 'other_owner') {
        $user->workspaces()->attach($other->workspace_id, ['role' => 'admin']);
    }
    returnResponse($other, '2026-08-04 00:00:00');
    expect(returnReport()['totals']['return_24h_30d']['numerator'])->toBe(0);
})->with(['other_owner', 'unpublished', 'late_publication']);

it('requires signup creation publication and completion ordering for the anchor', function (array $attributes) {
    returnResponse(returnForm(returnCreator(), $attributes));
    $report = returnReport();
    expect($report['population']['selection']['without_qualifying_activation'])->toBe(1)
        ->and($report['totals']['cohort_accounts'])->toBe(0);
})->with([
    [['created_at' => '2025-12-31 00:00:00']],
    [['created_at' => '2026-01-04 00:00:00', 'publication_observed_at' => '2026-01-03 00:00:00']],
    [['publication_observed_at' => '2026-08-04 00:00:00']],
]);

it('does not count the first response, duplicate audits, retries or a completed edit as return', function () {
    $form = returnForm(returnCreator());
    $form->update(['visibility' => 'public']);
    $this->travelTo(CarbonImmutable::parse('2026-08-03T00:00:00Z'));
    $job = new StoreFormSubmissionJob($form, ['record' => 'Initial receipt']);
    $job->handle();
    $first = FormSubmission::findOrFail($job->submissionId);
    returnAudit($first, 'submission.created', '2026-08-03 00:00:00');
    returnAudit($first, 'submission.created', '2026-08-03 00:00:00');

    $this->travelTo(CarbonImmutable::parse('2026-08-04T00:00:00Z'));
    $job = StoreFormSubmissionJob::forOwner(
        $form->creator,
        $first,
        $form->definition_revision,
        $first->submission_revision,
        ['record' => 'Amended receipt'],
    );
    $job->handle();
    expect(fn () => $job->handle())->toThrow(\App\Exceptions\SubmissionRevisionException::class);
    returnAudit($first, 'submission.completed', '2026-08-04 00:00:00');
    $this->travelTo(CarbonImmutable::parse('2026-09-09T12:00:00Z'));
    $report = returnReport();

    expect($report['totals']['cohort_accounts'])->toBe(1)
        ->and($report['totals']['return_24h_30d']['numerator'])->toBe(0)
        ->and($first->fresh()->completed_at->format('Y-m-d H:i:s'))->toBe('2026-08-03 00:00:00')
        ->and(FormSubmission::count())->toBe(1);
});

it('uses delayed completion rather than partial-row creation for distinct response timing', function () {
    $form = returnForm($this->createUserOnTier('pro', returnCreator()));
    $form->update(['visibility' => 'public', 'enable_partial_submissions' => true]);
    $this->travelTo(CarbonImmutable::parse('2026-07-01T00:00:00Z'));
    $job = new StoreFormSubmissionJob($form, ['record' => 'First draft', 'is_partial' => true]);
    $job->handle();
    $first = $job->committedSubmission();
    $job = new StoreFormSubmissionJob($form, ['record' => 'Other draft', 'is_partial' => true]);
    $job->handle();
    $second = $job->committedSubmission();

    foreach ([[$first, '2026-08-03T00:00:00Z'], [$second, '2026-08-04T00:00:00Z']] as [$reviewed, $date]) {
        $this->travelTo(CarbonImmutable::parse($date));
        $job = StoreFormSubmissionJob::forOwner(
            $form->creator,
            $reviewed,
            $form->definition_revision,
            $reviewed->submission_revision,
            ['record' => 'Final business record'],
        );
        $job->handle();
    }
    $this->travelTo(CarbonImmutable::parse('2026-09-09T12:00:00Z'));
    expect(returnReport()['totals']['return_24h_30d']['numerator'])->toBe(1);
});

it('reuses audited publication and completion while requiring exact target and form matches', function () {
    $form = returnForm(returnCreator(), ['publication_observed_at' => null]);
    returnAudit($form, 'form.created', '2026-01-03 00:00:00');
    $first = returnResponse($form, null);
    $second = returnResponse($form, null);
    returnAudit($first, 'submission.created', '2026-08-03 00:00:00');
    $event = returnAudit($second, 'submission.completed', '2026-08-04 00:00:00', ['target_id' => '0'.$second->id]);

    expect(returnReport()['totals']['cohort_accounts'])->toBe(1)
        ->and(returnReport()['totals']['return_24h_30d']['numerator'])->toBe(0);
    $event->update(['target_id' => (string) $second->id, 'meta' => ['form_id' => '0'.$form->id, 'status' => 'completed']]);
    expect(returnReport()['totals']['return_24h_30d']['numerator'])->toBe(0);
    $event->update(['meta' => ['form_id' => $form->id, 'status' => 'completed']]);
    expect(returnReport()['totals']['return_24h_30d']['numerator'])->toBe(1);
    $event->update(['status' => 'failure']);
    expect(returnReport()['totals']['return_24h_30d']['numerator'])->toBe(0);
});

it('does not fabricate legacy activation or returns from backfilled dates and exposes unknown evidence', function () {
    $user = returnCreator();
    $form = returnForm($user, ['publication_observed_at' => null, 'published_at' => '2026-01-03 00:00:00', 'visibility' => 'public']);
    returnResponse($form);
    $report = returnReport();
    expect($report['population']['candidate_coverage']['unverified_legacy_publication_forms'])->toBe(1)
        ->and($report['population']['selection']['without_qualifying_activation'])->toBe(1)
        ->and($report['totals']['return_24h_30d']['rate'])->toBeNull();

    $form->forceFill(['publication_observed_at' => '2026-01-03 00:00:00'])->saveQuietly();
    returnResponse($form, null, ['completion_time' => 86400, 'updated_at' => '2026-08-04 00:00:00']);
    DB::table('form_email_events')->insert([
        'form_id' => $form->id, 'event_key' => 'form.first_submission',
        'created_at' => '2026-08-04 00:00:00', 'updated_at' => '2026-08-04 00:00:00',
    ]);
    $report = returnReport();
    expect($report['totals']['coverage']['undated_completed_responses'])->toBe(1)
        ->and($report['totals']['coverage']['accounts_with_undated_completed_responses'])->toBe(1)
        ->and($report['totals']['return_24h_30d']['numerator'])->toBe(0)
        ->and($report['totals']['mature_accounts_without_observed_return'])->toBe(1);
});

it('withholds the unseeded legacy population rather than enumerating missing dates as failed activation', function () {
    returnResponse(returnForm(returnCreator()), null);
    $report = returnReport();
    expect($report['population']['candidate_accounts'])->toBe(0)
        ->and($report['population']['unseeded_population']['status'])->toBe('unavailable')
        ->and($report['totals']['return_24h_30d']['rate'])->toBeNull();
});

it('preserves existing configured and historical staff exclusion with old prehistory role evidence', function () {
    $regular = returnCreator();
    returnResponse(returnForm($regular));
    foreach (['admin', 'moderator', 'template_editor'] as $role) {
        $configured = returnCreator();
        config(["opnform.{$role}_emails" => [' '.strtoupper($configured->email).' ']]);
        returnResponse(returnForm($configured));
        $historical = returnCreator(['created_at' => '2024-01-01 00:00:00']);
        $form = returnForm($historical);
        returnResponse($form);
        returnAudit($form, 'auth.login', '2024-02-01 00:00:00', [
            'category' => 'auth', 'actor_id' => $historical->id, 'actor_role' => $role,
        ]);
    }
    returnResponse(returnForm(returnCreator(['blocked_at' => now()])));
    returnResponse(returnForm(returnCreator(['email' => 'fixture@example.test'])));
    $report = returnReport();

    expect($report['population']['excluded_candidate_accounts'])->toBe(['base_policy' => 5, 'retained_staff_role' => 3])
        ->and($report['totals']['cohort_accounts'])->toBe(1)
        ->and($report['exclusion_policy'])->toBe(CreatorActivationReport::EXCLUSION_POLICY);
});

it('excludes impersonated creation publication and completion, including delayed audit writes', function (string $stage) {
    $owner = returnCreator();
    $form = returnForm($owner);
    returnResponse($form);
    $second = returnResponse($form, '2026-08-04 00:00:00');
    $staff = returnCreator(['email' => 'staff@example.test']);
    if ($stage === 'creation') {
        returnAudit($form, 'form.created', '2026-01-02 00:00:01', ['impersonator_id' => $staff->id]);
    } elseif ($stage === 'publication') {
        returnAudit($form, 'form.visibility_changed', '2026-01-03 00:00:01', [
            'impersonator_id' => $staff->id, 'meta' => ['changes' => ['visibility' => ['to' => 'public']]],
        ]);
    } else {
        returnAudit($second, 'submission.completed', '2026-08-04 00:00:01', [
            'actor_type' => 'user', 'actor_id' => $owner->id, 'impersonator_id' => $staff->id,
        ]);
    }
    $report = returnReport();
    expect($report['totals']['cohort_accounts'])->toBe($stage === 'completion' ? 1 : 0)
        ->and($report['totals']['return_24h_30d']['numerator'])->toBe(0);
})->with(['creation', 'publication', 'completion']);

it('preserves AI-assistant sources and channel, solutions landing and unknown attribution without exposing private values', function () {
    foreach ([
        [],
        ['acquisition_channel' => 'social', 'first_utm_source' => 'chatgpt', 'first_landing_page' => '/solutions/private-slug'],
        ['first_referrer_domain' => 'chatgpt.com', 'first_landing_page' => '/solutions/receipt'],
        ['first_referrer_domain' => 'chat.openai.com'],
        ['acquisition_channel' => 'referral', 'first_referrer_domain' => 'perplexity.ai'],
        ['acquisition_channel' => 'direct', 'first_landing_page' => '/'],
        ['first_utm_source' => 'PRIVATE_OWNER_92817@business-fixture.invalid', 'first_landing_page' => '/forms/private-link-92817?token=secret'],
    ] as $attributes) {
        $form = returnForm(returnCreator($attributes + ['acquisition_data' => ['gclid' => 'PRIVATE_CLICK_92817']]));
        returnResponse($form);
        returnResponse($form, '2026-08-04 00:00:00');
    }
    $report = returnReport();
    $segments = collect($report['segments']);
    expect($segments->sum('cohort_accounts'))->toBe($report['totals']['cohort_accounts'])
        ->and($segments->sum('mature_returning_accounts'))->toBe($report['totals']['mature_returning_accounts'])
        ->and($segments->pluck('acquisition.source'))->toContain('chatgpt', 'chatgpt.com', 'chat.openai.com', 'perplexity.ai', 'unknown', 'other_recorded')
        ->and($segments->firstWhere('acquisition.source', 'chatgpt')['acquisition']['landing_family'])->toBe('solutions')
        // A legacy `social` ChatGPT signup is reported as the assistant it came from.
        ->and($segments->firstWhere('acquisition.source', 'chatgpt')['acquisition']['channel'])->toBe('ai_assistant')
        ->and($segments->firstWhere('acquisition.source', 'perplexity.ai')['acquisition']['channel'])->toBe('ai_assistant')
        // Untracked stays unknown even when a referrer was kept.
        ->and($segments->firstWhere('acquisition.source', 'chatgpt.com')['acquisition']['channel'])->toBe('unknown')
        ->and($segments->where('acquisition.channel', 'direct'))->toHaveCount(1)
        ->and(json_encode($report))->not->toContain('PRIVATE_OWNER_92817', 'PRIVATE_CLICK_92817', 'private-link-92817', 'private-slug', 'submission_id');
});

it('retains soft-deleted activity without resurrecting hard-deleted forms and responses', function () {
    $owner = returnCreator();
    $firstForm = returnForm($owner);
    returnResponse($firstForm);
    returnAudit($firstForm, 'form.created', '2026-01-02 00:00:00', ['meta' => ['visibility' => 'draft']]);
    $other = returnForm($owner);
    $return = returnResponse($other, '2026-08-04 00:00:00');
    returnAudit($return, 'submission.created', '2026-08-04 00:00:00');
    $firstForm->delete();
    $report = returnReport();
    expect($report['totals']['return_24h_30d']['numerator'])->toBe(1)
        ->and($report['totals']['coverage']['currently_soft_deleted_forms'])->toBe(1);

    $firstForm->forceDelete();
    $report = returnReport();
    expect($report['totals']['return_24h_30d']['numerator'])->toBe(0)
        ->and($report['totals']['coverage']['unlinked_creation_events'])->toBe(1)
        ->and($report['totals']['coverage']['accounts_with_unlinked_creation_events'])->toBe(1);
    $return->delete();
    expect(returnReport()['totals']['cohort_accounts'])->toBe(0);
    $owner->delete();
    expect(returnReport()['population']['candidate_accounts'])->toBe(0);
});

it('rejects malformed reversed future overlong and fractional return windows', function (array $bounds) {
    expect(fn () => returnReport($bounds))->toThrow(InvalidArgumentException::class);
})->with([
    [['from' => '2026-09-02T00:00:00Z']],
    [['history_from' => '2026-08-02T00:00:00Z']],
    [['as_of' => '2026-08-31T00:00:00Z']],
    [['as_of' => '2026-09-10T00:00:00Z']],
    [['from' => '2026-03-01T00:00:00Z', 'history_from' => '2026-03-01T00:00:00Z']],
    [['history_from' => '2025-09-08T00:00:00Z']],
    [['history_from' => '2026-07-01T00:00:00.1Z']],
]);

it('validates all four RFC3339 timestamps and accepts exact time bounds', function () {
    foreach (['2026-02-30T00:00:00Z', '2026-08-01', '2026-08-01T00:00:00+25:00', '2026-08-01T00:00:00.1Z'] as $raw) {
        expect(fn () => CreatorReturnReportWindow::timestamp($raw))->toThrow(InvalidArgumentException::class);
    }
    $asOf = CarbonImmutable::parse('2026-09-09T12:00:00Z');
    $window = new CreatorReturnReportWindow($asOf->subDays(93), $asOf, $asOf, $asOf->subDays(366));
    expect($window->historyFrom->diffInSeconds($window->asOf))->toBe(366 * 86400.0);
});

it('fails closed when the eligible dated-candidate account cap is exceeded', function () {
    $user = returnCreator();
    $form = returnForm($user);
    returnResponse($form);
    for ($batch = 0; $batch < 20; $batch++) {
        $users = $forms = $submissions = [];
        for ($i = 0; $i < 500; $i++) {
            $id = 100000 + $batch * 500 + $i;
            $users[] = ['id' => $id, 'name' => 'Fixture', 'email' => "fixture{$id}@business-fixture.invalid", 'password' => 'unused', 'created_at' => '2022-01-01 00:00:00'];
            $forms[] = ['id' => $id, 'creator_id' => $id, 'workspace_id' => $form->workspace_id, 'title' => 'Fixture', 'slug' => "fixture-{$id}", 'created_at' => '2023-01-01 00:00:00', 'properties' => '[]'];
            $submissions[] = ['id' => $id, 'form_id' => $id, 'data' => '[]', 'status' => 'completed', 'created_at' => '2024-01-01 00:00:00', 'completed_at' => '2026-08-03 00:00:00'];
        }
        DB::table('users')->insert($users);
        DB::table('forms')->insert($forms);
        DB::table('form_submissions')->insert($submissions);
    }
    expect(fn () => returnReport())->toThrow(InvalidArgumentException::class, 'maximum 10000 accounts');
});

it('fails closed on capped supporting records including prehistory evidence', function (string $source, int $limit) {
    $form = returnForm(returnCreator());
    $submission = returnResponse($form);
    for ($batch = 0; $batch < $limit / 500; $batch++) {
        $rows = [];
        for ($i = 0; $i < 500; $i++) {
            $id = 100000 + $batch * 500 + $i;
            $rows[] = match ($source) {
                'forms' => [
                    'creator_id' => $form->creator_id, 'workspace_id' => $form->workspace_id, 'title' => 'Fixture', 'slug' => "fixture-{$id}",
                    'properties' => '[]', 'created_at' => '2026-01-01 00:00:00',
                ],
                'submissions' => [
                    'form_id' => $form->id, 'status' => 'partial', 'data' => '[]', 'created_at' => '2026-01-01 00:00:00',
                ],
                default => [
                    'action' => 'submission.created', 'category' => 'submission', 'status' => 'success', 'actor_type' => 'guest',
                    'target_type' => $submission->getMorphClass(), 'target_id' => (string) $submission->id,
                    'created_at' => '2026-06-01 00:00:00', 'meta' => '{"status":"partial"}',
                ],
            };
        }
        DB::table(match ($source) {
            'forms' => 'forms', 'submissions' => 'form_submissions', default => 'admin_audit_logs',
        })->insert($rows);
    }
    if ($source === 'audit') {
        returnAudit($submission, 'submission.created', '2026-08-03 00:00:00');
    }
    expect(fn () => returnReport())->toThrow(InvalidArgumentException::class, "maximum {$limit}");
})->with([['forms', 50000], ['submissions', 100000], ['audit', 50000]]);

it('exposes only no-store admin aggregate API results and validates all bounds', function () {
    $owner = returnCreator();
    $form = returnForm($owner);
    returnResponse($form);
    returnResponse($form, '2026-08-04 00:00:00');
    $query = [
        'from' => '2026-08-01T00:00:00Z', 'to' => '2026-09-01T00:00:00Z',
        'as_of' => '2026-09-09T12:00:00Z', 'history_from' => '2026-07-01T00:00:00Z',
    ];
    $url = '/admin/analytics/creator-return?'.http_build_query($query);
    $this->getJson($url)->assertUnauthorized();
    $this->actingAs($owner)->getJson($url)->assertForbidden();
    $admin = returnCreator(['email' => 'admin@example.test']);
    config(['opnform.admin_emails' => [$admin->email]]);
    $response = $this->actingAs($admin)->getJson($url)->assertSuccessful()
        ->assertJsonPath('contract', CreatorReturnReport::CONTRACT)
        ->assertJsonPath('totals.return_24h_30d.numerator', 1)
        ->assertJsonPath('totals.return_24h_30d.denominator', 1);
    expect($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($response->getContent())->not->toContain($owner->email, $form->slug, 'PRIVATE_RECEIPT_92817', 'submission_id');
    $this->getJson('/admin/analytics/creator-return')->assertUnprocessable()
        ->assertJsonValidationErrors(['from', 'to', 'as_of', 'history_from']);
    foreach ([
        ['history_from' => '2026-02-30T00:00:00Z'],
        ['history_from' => '2026-08-02T00:00:00Z'],
        ['as_of' => '2026-09-10T00:00:00Z'],
    ] as $invalid) {
        $this->getJson('/admin/analytics/creator-return?'.http_build_query(array_replace($query, $invalid)))->assertUnprocessable();
    }
    $this->mock(CreatorReturnReport::class)->shouldReceive('report')->once()
        ->andThrow(new InvalidArgumentException('Narrow the cohort: maximum 100000 submissions per report.'));
    $this->getJson($url)->assertUnprocessable()->assertJsonValidationErrors('from');
});

it('provides read-only aggregate Artisan JSON and exit two for invalid or oversized requests', function () {
    $form = returnForm(returnCreator());
    returnResponse($form);
    returnResponse($form, '2026-08-04 00:00:00');
    $options = [
        '--from' => '2026-08-01T00:00:00Z', '--to' => '2026-09-01T00:00:00Z',
        '--as-of' => '2026-09-09T12:00:00Z', '--history-from' => '2026-07-01T00:00:00Z',
    ];
    $before = [User::count(), Form::count(), FormSubmission::count(), AdminAuditLog::count()];
    $this->artisan('formy:creator-return', $options)
        ->expectsOutput(json_encode(returnReport(), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR))
        ->assertSuccessful();
    expect([User::count(), Form::count(), FormSubmission::count(), AdminAuditLog::count()])->toBe($before);
    $this->artisan('formy:creator-return')->assertExitCode(2);
    $this->artisan('formy:creator-return', array_replace($options, ['--history-from' => '2026-02-30T00:00:00Z']))->assertExitCode(2);
    $this->artisan('formy:creator-return', array_replace($options, ['--from' => $options['--to']]))->assertExitCode(2);
    $this->mock(CreatorReturnReport::class)->shouldReceive('report')->once()
        ->andThrow(new InvalidArgumentException('Narrow the cohort: maximum 10000 accounts per report.'));
    $this->artisan('formy:creator-return', $options)->assertExitCode(2);
});
