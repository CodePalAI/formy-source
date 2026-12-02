<?php

use App\Models\AdminAuditLog;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Template;
use App\Models\User;
use App\Service\Forms\TemplateActivationReport;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** A public catalog row of its own, so the report never depends on which templates the repo owns. */
function activationReportTemplate(string $slug): Template
{
    return Template::create([
        'slug' => $slug,
        'name' => 'Report fixture',
        'short_description' => 'Report fixture',
        'description' => 'Report fixture',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
    ]);
}

beforeEach(function () {
    $this->travelTo(Carbon::parse('2026-09-05T12:00:00Z'));
    $this->reportUser = User::factory()->create(['email' => 'buyer@business-fixture.invalid', 'created_at' => now()->subDays(10)]);
    $this->reportWorkspace = $this->createUserWorkspace($this->reportUser);
    $this->reportTemplate = activationReportTemplate('report-source-fixture-template');
    $this->reportForm = $this->createForm($this->reportUser, $this->reportWorkspace, [
        'visibility' => 'draft', 'created_at' => now()->subDays(9), 'published_at' => now()->subDays(8),
    ]);
    $event = AdminAuditLog::create([
        'action' => 'form.created', 'category' => 'form', 'actor_type' => 'user',
        'actor_id' => $this->reportUser->id, 'target_type' => $this->reportForm->getMorphClass(),
        'target_id' => (string) $this->reportForm->id, 'status' => 'success',
        'created_at' => $this->reportForm->created_at,
        'meta' => ['template_source' => ['contract' => 'template-origin-v1', 'status' => 'public_template', 'slug' => $this->reportTemplate->slug]],
    ]);
    $event->forceFill(['created_at' => $this->reportForm->created_at])->save();
});

function templateActivationFixtureReport(): array
{
    return app(TemplateActivationReport::class)->report(
        Carbon::parse('2026-08-01T00:00:00Z'),
        Carbon::parse('2026-09-05T12:00:00Z'),
        Carbon::parse('2026-09-05T12:00:00Z'),
    );
}

function sourceReportRow(array $report, string $status = 'public_template'): array
{
    return collect($report['sources'])->firstWhere('status', $status);
}

it('reports exact aggregate creation and publication with mature horizons and no private identifiers', function () {
    $report = templateActivationFixtureReport();
    $row = sourceReportRow($report);
    expect($report['cohort_accounts'])->toBe(1)
        ->and($report['public_template_accounts_created'])->toBe(['as_of' => 1, 'd7' => 1, 'd30' => 0])
        ->and($report['mature_accounts'])->toBe(['d7' => 1, 'd30' => 0])
        ->and($row['as_of']['created_forms'])->toBe(1)
        ->and($row['d7']['accounts_created'])->toBe(1)
        ->and($row['d7']['accounts_published'])->toBe(1)
        ->and($row['d30']['accounts_created'])->toBe(0);
    $json = json_encode($report);
    foreach ([$this->reportUser->email, $this->reportForm->slug, 'target_id', 'workspace_id', 'actor_id'] as $private) {
        expect($json)->not->toContain($private);
    }
});

it('counts an account only once across multiple public template sources', function () {
    $template = activationReportTemplate('report-other-fixture-template');
    $form = $this->createForm($this->reportUser, $this->reportWorkspace, [
        'created_at' => now()->subDays(8),
    ]);
    $event = AdminAuditLog::where('action', 'form.created')->firstOrFail()->replicate();
    $event->target_id = (string) $form->id;
    $event->meta = ['template_source' => [
        'contract' => 'template-origin-v1', 'status' => 'public_template', 'slug' => $template->slug,
    ]];
    $event->created_at = $form->created_at;
    $event->save();

    $report = templateActivationFixtureReport();
    expect($report['public_template_accounts_created'])->toBe(['as_of' => 1, 'd7' => 1, 'd30' => 0])
        ->and($report['sources'])->toHaveCount(2)
        ->and(collect($report['sources'])->sum('d7.accounts_created'))->toBe(2)
        ->and(collect($report['sources'])->sum('d7.created_forms'))->toBe(2);
});

it('requires an exact text target match rather than numeric identifier coercion', function () {
    $event = AdminAuditLog::where('action', 'form.created')->firstOrFail()->replicate();
    $event->target_id = '0'.$this->reportForm->id;
    $event->created_at = $this->reportForm->created_at;
    $event->save();

    expect(templateActivationFixtureReport()['unlinked_creation_events'])->toBe(1);
});

it('does not count failed or impersonated events as unlinked author creation evidence', function () {
    foreach (['failure', 'impersonated', 'admin'] as $kind) {
        $event = AdminAuditLog::where('action', 'form.created')->firstOrFail()->replicate();
        $event->target_id = 'unavailable-'.$kind;
        $event->status = $kind === 'failure' ? 'failure' : 'success';
        $event->impersonator_id = $kind === 'impersonated' ? $this->reportUser->id : null;
        $event->actor_type = $kind === 'admin' ? 'admin' : 'user';
        $event->created_at = $this->reportForm->created_at;
        $event->save();
    }

    expect(templateActivationFixtureReport()['unlinked_creation_events'])->toBe(0);
});

it('withholds source slugs that became private or were deleted', function () {
    $this->reportTemplate->update(['publicly_listed' => false]);
    expect(sourceReportRow(templateActivationFixtureReport(), 'unavailable')['as_of']['created_forms'])->toBe(1);
    expect(json_encode(templateActivationFixtureReport()))->not->toContain($this->reportTemplate->slug);
    $this->reportTemplate->delete();
    expect(json_encode(templateActivationFixtureReport()))->not->toContain($this->reportTemplate->slug);
});

it('keeps missing source evidence unknown and reports unlinked deleted forms', function () {
    $legacy = $this->createForm($this->reportUser, $this->reportWorkspace);
    expect(sourceReportRow(templateActivationFixtureReport(), 'unknown')['as_of']['created_forms'])->toBe(1);
    $legacy->delete();
    expect(sourceReportRow(templateActivationFixtureReport(), 'unknown')['as_of']['created_forms'])->toBe(1);
    $this->reportForm->delete();
    $this->reportForm->forceDelete();
    expect(templateActivationFixtureReport()['unlinked_creation_events'])->toBe(1);
});

it('counts a completed current-revision external chain once, not owner signatures or PDFs', function () {
    foreach (['owner', 'external', 'partial', 'old_revision', 'approval', 'pdf'] as $kind) {
        $submission = $this->reportForm->submissions()->make([
            'data' => [], 'status' => FormSubmission::STATUS_COMPLETED, 'is_signed' => true,
            'revision' => 1, 'routing_status' => $kind === 'partial' ? 'in_progress' : 'completed',
            'routing_completed_at' => now()->subDays(5),
        ]);
        $submission->forceFill(['created_at' => now()->subDays(6)])->saveQuietly();
        if ($kind === 'pdf') {
            continue;
        }
        foreach ([1, 2] as $order) {
            FormSubmissionParticipant::create([
                'form_submission_id' => $submission->id, 'revision' => $kind === 'old_revision' ? 0 : 1,
                'routing_order' => $order, 'action' => $kind === 'approval' ? 'approve' : 'sign',
                'status' => 'completed', 'completed_at' => now()->subDays(5), 'signature' => 'synthetic',
                'email' => $kind === 'owner' ? $this->reportUser->email : "recipient{$order}@external-fixture.invalid",
                'name' => 'Synthetic recipient',
            ]);
        }
    }
    $row = sourceReportRow(templateActivationFixtureReport());
    expect($row['as_of']['recipient_completed_documents'])->toBe(1)
        ->and($row['d7']['recipient_completed_documents'])->toBe(1)
        ->and($row['d7']['accounts_recipient_completed'])->toBe(1);
});

it('does not turn late creation into D7 activation', function () {
    $this->reportForm->created_at = now()->subDay();
    $this->reportForm->published_at = now()->subDay();
    $this->reportForm->saveQuietly();
    $row = sourceReportRow(templateActivationFixtureReport());
    expect($row['as_of']['created_forms'])->toBe(1)->and($row['d7']['created_forms'])->toBe(0);
});

it('counts mature D30 use without treating it as D7 use', function () {
    $this->reportUser->forceFill(['created_at' => now()->subDays(33)])->saveQuietly();
    $row = sourceReportRow(templateActivationFixtureReport());
    expect($row['d7']['created_forms'])->toBe(0)
        ->and($row['d30']['accounts_created'])->toBe(1)
        ->and($row['d30']['accounts_published'])->toBe(1);
});

it('excludes blocked and configured staff accounts and does not report their sources', function () {
    $this->reportUser->forceFill(['blocked_at' => now()])->saveQuietly();
    expect(templateActivationFixtureReport()['cohort_accounts'])->toBe(0);
    expect(templateActivationFixtureReport()['excluded_accounts'])->toBe(1);
    expect(templateActivationFixtureReport()['sources'])->toBe([]);
    $this->reportUser->forceFill(['blocked_at' => null])->saveQuietly();
    config(['opnform.template_editor_emails' => [$this->reportUser->email]]);
    expect(templateActivationFixtureReport()['cohort_accounts'])->toBe(0);
});

it('exposes a read-only aggregate command and rejects invalid calendar bounds', function () {
    $before = AdminAuditLog::count();
    $this->artisan('formy:template-activation', [
        '--from' => '2026-08-01T00:00:00Z', '--to' => '2026-09-01T00:00:00Z',
        '--as-of' => '2026-09-05T12:00:00Z',
    ])->expectsOutputToContain('"cohort_accounts": 1')->assertSuccessful();
    expect(AdminAuditLog::count())->toBe($before);
    $this->artisan('formy:template-activation', [
        '--from' => '2026-02-30T00:00:00Z', '--to' => '2026-09-01T00:00:00Z',
        '--as-of' => '2026-09-05T12:00:00Z',
    ])->assertExitCode(2);
});

it('requires bounded, nonfuture observation windows', function () {
    expect(fn () => app(TemplateActivationReport::class)->report(now(), now()->subDay(), now()))
        ->toThrow(InvalidArgumentException::class);
    expect(fn () => app(TemplateActivationReport::class)->report(now()->subYears(2), now(), now()))
        ->toThrow(InvalidArgumentException::class);
});

function templateStageEvent(array $data, Carbon $time): AdminAuditLog
{
    $event = new AdminAuditLog($data + ['status' => 'success', 'category' => 'form', 'actor_type' => 'guest']);
    $event->created_at = $time;
    $event->save();

    return $event;
}

function templateSelectionMeta(string $slug): array
{
    return [
        'path' => '/templates/[template]', 'reported_by' => 'client',
        'properties' => [
            'template_contract' => 'public-template-selection-v1',
            'source_family' => 'template_detail_visibility_unknown', 'template_slug' => $slug,
        ],
    ];
}

it('reports independent persisted selections and registration declarations with current public withholding', function () {
    templateStageEvent([
        'action' => 'template.selected', 'session_id' => 'synthetic-browser',
        'meta' => templateSelectionMeta($this->reportTemplate->slug),
    ], now()->subDays(11));
    templateStageEvent([
        'action' => 'template.selected', 'session_id' => null,
        'meta' => templateSelectionMeta($this->reportTemplate->slug),
    ], now()->subDays(11));
    templateStageEvent([
        'action' => 'auth.registered', 'category' => 'auth', 'actor_type' => 'user',
        'actor_id' => $this->reportUser->id, 'session_id' => 'synthetic-browser',
        'meta' => ['template_registration' => [
            'contract' => 'template-registration-v1', 'status' => 'public_template',
            'slug' => $this->reportTemplate->slug, 'destination' => 'template',
        ]],
    ], $this->reportUser->created_at);
    $stages = templateActivationFixtureReport()['stages'];
    expect($stages['selected']['observed_events'])->toBe(2)
        ->and($stages['selected']['distinct_browser_identifiers'])->toBe(1)
        ->and($stages['selected']['events_without_browser_identifier'])->toBe(1)
        ->and($stages['signup_intent']['accounts_with_contract'])->toBe(1)
        ->and($stages['signup_intent']['sources'][0]['accounts'])->toBe(1)
        ->and($stages['signup_linkage'])->toBe('unavailable_without_exact_flow');
    $this->reportTemplate->update(['publicly_listed' => false]);
    expect(json_encode(templateActivationFixtureReport()))->not->toContain($this->reportTemplate->slug);
});

it('never retrocredits anonymous A selection to B on the same browser', function (bool $otherActorObserved) {
    if ($otherActorObserved) {
        $other = User::factory()->create(['email' => 'other@business-fixture.invalid', 'created_at' => now()->subDays(60)]);
        templateStageEvent([
            'action' => 'auth.login', 'actor_type' => 'user', 'actor_id' => $other->id, 'session_id' => 'shared-browser',
        ], $this->reportUser->created_at->copy()->subMinutes(2));
    }
    templateStageEvent([
        'action' => 'auth.registered', 'category' => 'auth', 'actor_type' => 'user',
        'actor_id' => $this->reportUser->id, 'session_id' => 'shared-browser',
        'meta' => ['template_registration' => [
            'contract' => 'template-registration-v1', 'status' => 'not_selected', 'destination' => 'welcome',
        ]],
    ], $this->reportUser->created_at);
    $before = templateActivationFixtureReport();
    templateStageEvent([
        'action' => 'template.selected', 'session_id' => 'shared-browser',
        'meta' => templateSelectionMeta($this->reportTemplate->slug),
    ], $this->reportUser->created_at->copy()->subMinute());
    $after = templateActivationFixtureReport();
    expect($after['stages']['signup_intent'])->toEqual($before['stages']['signup_intent'])
        ->and($after['public_template_accounts_created'])->toEqual($before['public_template_accounts_created'])
        ->and($after['stages']['signup_intent']['sources'][0]['status'])->toBe('not_selected')
        ->and($after['stages']['signup_linkage'])->toBe('unavailable_without_exact_flow')
        ->and($after['stages']['selected']['observed_events'])->toBe(1);
})->with([false, true]);

it('keeps a registration source switch separate from authenticated creation evidence', function () {
    $other = activationReportTemplate('report-other-fixture-template');
    templateStageEvent([
        'action' => 'auth.registered', 'category' => 'auth', 'actor_type' => 'user', 'actor_id' => $this->reportUser->id,
        'meta' => ['template_registration' => [
            'contract' => 'template-registration-v1', 'status' => 'public_template',
            'slug' => $other->slug, 'destination' => 'checkout',
        ]],
    ], $this->reportUser->created_at);
    $report = templateActivationFixtureReport();
    expect($report['stages']['signup_intent']['sources'][0]['template_slug'])->toBe($other->slug)
        ->and($report['stages']['signup_intent']['sources'][0]['destinations'])->toBe(['checkout' => 1])
        ->and($report['sources'][0]['template_slug'])->toBe($this->reportTemplate->slug)
        ->and($report['public_template_accounts_created']['d7'])->toBe(1);
});

it('preserves legacy orphan creation and publication but makes recipient membership coverage unavailable', function () {
    $member = User::factory()->create(['email' => 'member@business-fixture.invalid']);
    $this->reportWorkspace->users()->attach($member->id, ['role' => 'admin']);
    $submission = $this->reportForm->submissions()->make([
        'data' => [], 'status' => FormSubmission::STATUS_COMPLETED, 'revision' => 1,
        'routing_status' => FormSubmission::ROUTING_COMPLETED, 'routing_completed_at' => now()->subDays(5),
    ]);
    $submission->forceFill(['created_at' => now()->subDays(6)])->saveQuietly();
    FormSubmissionParticipant::create([
        'form_submission_id' => $submission->id, 'revision' => 1, 'routing_order' => 1,
        'action' => 'sign', 'status' => 'completed', 'completed_at' => now()->subDays(5),
        'signature' => 'synthetic', 'email' => $member->email, 'name' => 'Synthetic member',
    ]);
    expect(sourceReportRow(templateActivationFixtureReport())['as_of']['recipient_completed_documents'])->toBe(0);
    // Legacy orphan rows predate model-level cleanup, which now removes forms too.
    DB::table('workspaces')->where('id', $this->reportWorkspace->id)->delete();
    expect($this->reportForm->fresh())->not->toBeNull()
        ->and($this->reportForm->fresh()->workspace)->toBeNull();
    $report = templateActivationFixtureReport();
    $row = sourceReportRow($report);
    expect($row['as_of']['created_forms'])->toBe(1)
        ->and($row['as_of']['published_forms'])->toBe(1)
        ->and($row['as_of']['recipient_completed_documents'])->toBeNull()
        ->and($row['as_of']['accounts_recipient_completed'])->toBeNull()
        ->and($row['as_of']['recipient_completion_coverage'])->toBe('unavailable')
        ->and($row['as_of']['recipient_completion_unavailable_forms'])->toBe(1)
        ->and($row['as_of']['accounts_recipient_completion_unavailable'])->toBe(1)
        ->and($row['d7']['recipient_completion_coverage'])->toBe('unavailable')
        ->and($report['public_template_accounts_created']['d7'])->toBe(1);
});

it('keeps creation events unlinked after normal workspace cleanup removes their forms', function () {
    $this->reportWorkspace->delete();
    expect($this->reportForm->fresh())->toBeNull();

    $report = templateActivationFixtureReport();
    expect($report['sources'])->toBe([])
        ->and($report['unlinked_creation_events'])->toBe(1)
        ->and($report['public_template_accounts_created'])->toBe(['as_of' => 0, 'd7' => 0, 'd30' => 0]);
});
