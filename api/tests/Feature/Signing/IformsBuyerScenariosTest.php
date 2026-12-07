<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

beforeEach(function () {
    config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true]);
    Mail::fake();
    Http::preventStrayRequests();
});

it('fits ten reusable forms and independent unsigned intake without charging per recipient', function (
    string $tier,
    int $documents,
    int $allowance,
    int $participants
) {
    $owner = $this->actingAsUser($tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier));
    $workspace = $this->createUserWorkspace($owner);
    $emailId = (string) Str::uuid();
    $workId = (string) Str::uuid();
    $forms = collect();

    for ($i = 0; $i < 10; $i++) {
        $form = $this->createForm($owner, $workspace, [
            'visibility' => 'draft',
            'properties' => [
                ['id' => $emailId, 'type' => 'email', 'name' => 'Customer email', 'required' => true],
                ['id' => $workId, 'type' => 'text', 'name' => 'Completed work', 'required' => true],
            ],
        ]);
        $this->patchJson(route('open.dashboard.forms.visibility', $form), [
            'expected_revision' => $form->definition_revision, 'visibility' => 'public',
        ])
            ->assertSuccessful();
        $forms->push($form->fresh());
    }

    expect($workspace->forms()->where('visibility', 'public')->count())->toBe(10)
        ->and(PlanPolicy::tierForWorkspace($workspace))->toBe($tier)
        ->and(PlanPolicy::signedSubmissionsAllowance($workspace))->toBe($allowance)
        ->and(PlanPolicy::maxSigningSteps($workspace))->toBe($participants);

    // Historical volume is a fixture, not evidence of 2,000 browser submissions.
    $unsigned = array_fill(0, 2000, [
        'form_id' => $forms->first()->id,
        'data' => '{}',
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => false,
        'created_at' => now(),
        'updated_at' => now(),
    ]);
    foreach (array_chunk($unsigned, 200) as $chunk) {
        \Illuminate\Support\Facades\DB::table('form_submissions')->insert($chunk);
    }
    expect(PlanPolicy::signedSubmissionsUsed($workspace->fresh()))->toBe(0);

    for ($i = 0; $i < $documents - 2; $i++) {
        $forms[1]->submissions()->create([
            'data' => [],
            'status' => FormSubmission::STATUS_COMPLETED,
            'is_signed' => true,
        ]);
    }

    $form = $forms->last();
    $form->update(['signing_flow_enabled' => true]);
    FormSigningStep::factory()->forForm($form)->atOrder(1)->fromField($emailId)->create();
    FormSigningStep::factory()->forForm($form)->atOrder(2)->approving()->create([
        'assigned_email' => 'reviewer@example.test',
    ]);
    PlanPolicy::assertCanConfigureSigningSteps($workspace, 2);
    $form->refresh();
    $this->actingAsGuest();

    foreach (['first', 'second'] as $instance) {
        $this->postJson(route('forms.answer', $form->slug), [
            $emailId => "{$instance}@example.test",
            $workId => "{$instance} independent work",
            'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();
    }
    $submissions = $form->submissions()->orderBy('id')->get();
    expect($submissions)->toHaveCount(2)
        ->and(PlanPolicy::signedSubmissionsUsed($workspace->fresh()))->toBe($documents);

    foreach ($submissions as $index => $submission) {
        $instance = $index === 0 ? 'first' : 'second';
        $other = $index === 0 ? 'second' : 'first';
        $signer = $submission->participants()->where('routing_order', 1)->firstOrFail();
        $reviewer = $submission->participants()->where('routing_order', 2)->firstOrFail();
        expect($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
            ->and($signer->email)->toBe("{$instance}@example.test")
            ->and($signer->signature)->toBeNull()
            ->and($reviewer->completed_at)->toBeNull();

        $token = SigningFlowService::make()->issueTokenFor($signer);
        $view = $this->getJson(route('signing.show', $token))
            ->assertOk()
            ->assertJsonPath('state', 'actionable')
            ->assertJsonPath("document.answers.{$workId}", "{$instance} independent work");
        expect(json_encode($view->json('document')))->not->toContain("{$other} independent work");

        $this->postJson(route('signing.submit', $token), [
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
            'signature' => "typed:{$instance} customer",
            'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
        ])->assertOk();
        expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
            ->and($signer->fresh()->signature)->toBe("typed:{$instance} customer");

        $reviewToken = SigningFlowService::make()->issueTokenFor($reviewer->fresh());
        $this->postJson(route('signing.submit', $reviewToken), [
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        ])->assertOk();
        expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
            ->and($submission->fresh()->routing_completed_at)->not->toBeNull()
            ->and($submission->participants()->where('status', FormSubmissionParticipant::STATUS_COMPLETED)->count())->toBe(2)
            ->and(PlanPolicy::signedSubmissionsUsed($workspace->fresh()))->toBe($documents);
    }

    expect($submissions[0]->data[$workId])->not->toBe($submissions[1]->data[$workId]);
    Http::assertNothingSent();
})->with([
    'Free: four of five documents' => ['free', 4, 5, 3],
    'Lite: twenty of twenty-five documents' => ['lite', 20, 25, 5],
    'Basic: one hundred of one hundred fifty documents' => ['basic', 100, 150, 10],
]);
