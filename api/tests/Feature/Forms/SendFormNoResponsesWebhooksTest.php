<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Email\EmailAutomationEngine;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

/**
 * The sweep still decides which forms are two days old and empty; only the
 * sink changed. The last two tests here are the interesting ones — they cover
 * the property this migration was worth doing for: a reminder scheduled today
 * re-checks its own premise before it sends.
 */
function seedNoResponsesJourney(array $conditions = ['form.still_has_no_responses']): EmailAutomation
{
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.form-no-responses-test',
        'category' => 'lifecycle',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = EmailAutomation::factory()->create(['trigger_event' => 'form.no_responses']);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send($template->key, $conditions)
        ->create(['position' => 1]);

    return $automation;
}

function createNoResponseForm(User $user, array $attributes = [])
{
    $workspace = createUserWorkspace($user);

    return createForm($user, $workspace, $attributes);
}

beforeEach(function () {
    Mail::fake();
    // Exercised in EmailSendWindowTest; here it must not make the result depend
    // on what day the suite happens to run.
    config()->set('email.send_window.categories', []);
});

it('opens a journey for a form created two days ago with no responses', function () {
    Queue::fake();
    seedNoResponsesJourney();

    $user = User::factory()->create();
    $form = createNoResponseForm($user);
    $form->forceFill(['created_at' => Carbon::now()->subDays(2)->subMinutes(5)])->save();

    $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();

    $run = EmailAutomationRun::query()->first();
    expect($run)->not->toBeNull();
    expect($run->subject_id)->toBe($form->id);
    expect($form->fresh()->no_responses_2d_checked_at)->not->toBeNull();
});

it('claims the form without touching updated_at, which keys respondents\' saved drafts', function () {
    Queue::fake();
    seedNoResponsesJourney();

    $user = User::factory()->create();
    $form = createNoResponseForm($user);
    $form->forceFill(['created_at' => Carbon::now()->subDays(2)->subMinutes(5)])->save();
    $updatedAt = $form->fresh()->updated_at;
    $draftKey = $form->fresh()->form_pending_submission_key;

    Carbon::setTestNow(Carbon::now()->addMinutes(7));
    try {
        $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();
    } finally {
        Carbon::setTestNow();
    }

    $claimed = $form->fresh();
    expect($claimed->no_responses_2d_checked_at)->not->toBeNull();
    expect($claimed->updated_at->equalTo($updatedAt))->toBeTrue();
    expect($claimed->form_pending_submission_key)->toBe($draftKey);
});

it('opens nothing when the form has a response', function () {
    Queue::fake();
    seedNoResponsesJourney();

    $user = User::factory()->create();
    $form = createNoResponseForm($user);
    $form->forceFill(['created_at' => Carbon::now()->subDays(2)->subMinutes(5)])->save();
    $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);

    $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();

    expect(EmailAutomationRun::query()->count())->toBe(0);
    expect($form->fresh()->no_responses_2d_checked_at)->toBeNull();
});

it('does not enrol the same form twice', function () {
    Queue::fake();
    seedNoResponsesJourney();

    $user = User::factory()->create();
    $form = createNoResponseForm($user);
    $form->forceFill(['created_at' => Carbon::now()->subDays(2)->subMinutes(5)])->save();

    $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();
    $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();

    expect(EmailAutomationRun::query()->count())->toBe(1);
});

it('ignores forms outside the outage-safety lookback window', function () {
    Queue::fake();
    seedNoResponsesJourney();

    $user = User::factory()->create();
    $form = createNoResponseForm($user);
    $form->forceFill(['created_at' => Carbon::now()->subDays(4)])->save();

    $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();

    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('sends the reminder to the form owner without any outbound request', function () {
    Queue::fake();
    Http::fake();
    seedNoResponsesJourney();

    $user = User::factory()->create(['email' => 'owner@test.app']);
    $form = createNoResponseForm($user, ['title' => 'טופס משוב']);
    $form->forceFill(['created_at' => Carbon::now()->subDays(2)->subMinutes(5)])->save();

    $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();

    Http::assertNothingSent();
    Mail::assertSentCount(1);
    expect(EmailAutomationRun::query()->first()->email)->toBe('owner@test.app');
});

it('cancels the reminder when a response arrives before it is due', function () {
    Queue::fake();

    // A wait, then a conditional send — the shape every real nudge has.
    $template = EmailTemplate::factory()->create([
        'key' => 'lifecycle.form-no-responses-delayed',
        'category' => 'lifecycle',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'form.no_responses']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send($template->key, ['form.still_has_no_responses'])
        ->create(['position' => 2]);

    $user = User::factory()->create();
    $form = createNoResponseForm($user);
    $form->forceFill(['created_at' => Carbon::now()->subDays(2)->subMinutes(5)])->save();

    $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();
    expect(EmailAutomationRun::query()->count())->toBe(1);

    // The thing the reminder was about happens while it is still waiting. Under
    // Make.com the send had already been committed to.
    $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);

    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertNothingSent();
    expect(EmailAutomationRun::query()->first()->status)->toBe(EmailAutomationRun::STATUS_EXITED);
});
