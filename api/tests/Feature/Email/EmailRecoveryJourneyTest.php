<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailJourneyEvent;
use App\Models\Email\EmailMessage;
use App\Models\User;
use App\Service\Email\Recovery\RecoveryDecision;
use App\Service\Email\Recovery\RecoveryJourneyReader;
use App\Service\Email\Recovery\RecoveryJourneyRecorder;
use App\Service\Email\Recovery\RecoveryPurpose;
use App\Service\Email\Recovery\RecoveryStage;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Str;

/**
 * Reading one person's email path, including the parts where nothing was sent.
 *
 * This is the half the send log cannot show. A customer writes in saying they
 * never heard from us; the log is empty; and the operator needs to know whether
 * that is a bug, a hold we chose, a clock that has not run out, or an account
 * that was never enrolled in the first place. Those four look identical from an
 * empty list and lead to four different replies.
 *
 * So most of what is tested here is the absence of a message being explained
 * correctly, and the refusal to invent history for people who predate any of
 * this.
 */
beforeEach(function () {
    $this->travelTo(Carbon::parse('2026-09-16 19:00:00', 'UTC'));

    Config::set('opnform.admin_emails', ['journey-admin@example.com']);
    Config::set('opnform.moderator_emails', ['journey-admin@example.com']);

    config()->set([
        'email.recovery.enabled' => true,
        'email.recovery.cohort_start' => now()->subDays(30)->toIso8601String(),
        'email.recovery.onboarding_window_days' => 14,
        'email.automations.enabled' => true,
        'email.send_window.timezone' => 'Asia/Jerusalem',
        'email.send_window.shabbat' => true,
        'email.send_window.holidays' => true,
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'email.sender_identity' => [
            'name' => 'Formy',
            'address' => 'רחוב הטסט 1, תל אביב',
            'contact' => 'support@formy.test',
        ],
    ]);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();
});

function journeyAdmin(): User
{
    return User::query()->firstWhere('email', 'journey-admin@example.com')
        ?? User::factory()->create([
            'email' => 'journey-admin@example.com',
            'email_verified_at' => now(),
        ]);
}

function journeyOf(User $user): array
{
    return test()->actingAs(journeyAdmin())
        ->getJson("/admin/users/{$user->id}/email-journey")
        ->assertSuccessful()
        ->json();
}

it('states the four onboarding facts from the account, not from a ledger', function () {
    $user = User::factory()->create([
        'created_at' => now()->subDays(6),
        'email_verified_at' => now()->subDays(5),
    ]);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'title' => 'טופס יצירת קשר',
        'visibility' => 'public',
    ]);
    $form->forceFill(['created_at' => now()->subDays(4), 'published_at' => now()->subDays(3)])->save();

    $body = journeyOf($user);

    expect($body['milestones']['registered_at'])->not->toBeNull()
        ->and($body['milestones']['verified_at'])->not->toBeNull()
        ->and($body['milestones']['first_form_title'])->toBe('טופס יצירת קשר')
        ->and($body['milestones']['first_published_at'])->not->toBeNull()
        // Never answered. Null must mean "has not happened", never "not recorded".
        ->and($body['milestones']['first_response_at'])->toBeNull()
        ->and($body['state']['stage'])->toBe('published_no_responses');
});

it('separates the several unrelated reasons a journey can be empty', function () {
    $recent = User::factory()->create([
        'created_at' => now()->subHours(2),
        'email_verified_at' => null,
    ]);

    expect(journeyOf($recent)['enrolment']['status'])
        ->toBe(RecoveryJourneyReader::ENROLMENT_ELIGIBLE);

    // Older than the cutover: honestly out of scope, not "nothing happened".
    $old = User::factory()->create([
        'created_at' => now()->subYear(),
        'email_verified_at' => null,
    ]);

    expect(journeyOf($old)['enrolment']['status'])
        ->toBe(RecoveryJourneyReader::ENROLMENT_PREDATES_COHORT);

    // An operator took this person over by hand.
    $paused = User::factory()->create([
        'created_at' => now()->subHours(2),
        'email_verified_at' => null,
        'email_recovery_paused_at' => now(),
    ]);

    expect(journeyOf($paused)['enrolment']['status'])
        ->toBe(RecoveryJourneyReader::ENROLMENT_PAUSED);

    // Nothing to recover from.
    $done = User::factory()->create([
        'created_at' => now()->subHours(2),
        'email_verified_at' => now()->subHour(),
    ]);
    $workspace = $this->createUserWorkspace($done);
    $form = $this->createForm($done, $workspace);
    $form->submissions()->create(['status' => 'completed', 'data' => []]);

    expect(journeyOf($done)['enrolment']['status'])
        ->toBe(RecoveryJourneyReader::ENROLMENT_COMPLETE);
});

it('reports the whole feature being off as its own answer', function () {
    config()->set('email.recovery.enabled', false);
    app(\App\Service\Email\Recovery\RecoveryPolicy::class)->flush();

    $user = User::factory()->create([
        'created_at' => now()->subHours(2),
        'email_verified_at' => null,
    ]);

    expect(journeyOf($user)['enrolment']['status'])
        ->toBe(RecoveryJourneyReader::ENROLMENT_DISABLED);
});

it('says what is coming next and when, rather than leaving a blank', function () {
    $user = User::factory()->create([
        'created_at' => now()->subMinutes(2),
        'email_verified_at' => null,
    ]);

    $next = journeyOf($user)['next'];

    expect($next['purpose'])->toBe(RecoveryPurpose::VerifyEmail->value)
        ->and($next['decision'])->toBe(RecoveryDecision::DEFER)
        ->and($next['reason'])->toBe(RecoveryDecision::REASON_NOT_DUE)
        ->and($next['template_key'])->toBe('transactional.recovery-verify-email-1')
        ->and($next['remaining_allowance'])->toBe(2)
        ->and($next['eligible_at'])->not->toBeNull();
});

it('answers "nothing is scheduled" for somebody who is not stuck', function () {
    $user = User::factory()->create([
        'created_at' => now()->subHours(2),
        'email_verified_at' => now()->subHour(),
    ]);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->submissions()->create(['status' => 'completed', 'data' => []]);

    $next = journeyOf($user)['next'];

    expect($next['purpose'])->toBeNull()
        ->and($next['decision'])->toBe(RecoveryDecision::SKIP)
        ->and($next['reason'])->toBe(RecoveryDecision::REASON_STAGE_COMPLETE)
        ->and($next['remaining_allowance'])->toBe(0);
});

it('shows a recorded hold with the reason it was held', function () {
    $user = User::factory()->create([
        'created_at' => now()->subHours(2),
        'email_verified_at' => null,
    ]);

    app(RecoveryJourneyRecorder::class)->record(
        $user,
        RecoveryDecision::defer(
            RecoveryDecision::REASON_USER_ACTIVE,
            now()->addMinutes(30),
            RecoveryPurpose::VerifyEmail,
            RecoveryStage::Unverified,
            1,
        ),
    );

    $held = collect(journeyOf($user)['timeline'])
        ->firstWhere('reason', RecoveryDecision::REASON_USER_ACTIVE);

    expect($held)->not->toBeNull()
        ->and($held['kind'])->toBe(RecoveryJourneyReader::KIND_DECISION)
        ->and($held['decision'])->toBe(RecoveryDecision::DEFER)
        ->and($held['next_eligible_at'])->not->toBeNull();
});

it('renders a repeated hold as one fact with a count', function () {
    // Seed an existing account, not a fresh signup that opens a welcome run.
    $user = User::factory()->createQuietly([
        'created_at' => now()->subHours(2),
        'email_verified_at' => null,
    ]);

    // A run is what makes two verdicts the *same* verdict. Without one, each
    // is a standalone statement about the account with nothing to merge into.
    $automation = EmailAutomation::query()->where('key', 'recovery.verify-email')->firstOrFail();
    $run = EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => $user->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
    ]);

    $recorder = app(RecoveryJourneyRecorder::class);

    foreach (range(1, 5) as $ignored) {
        $recorder->record($user, RecoveryDecision::defer(
            RecoveryDecision::REASON_USER_ACTIVE,
            now()->addMinutes(5),
            RecoveryPurpose::VerifyEmail,
            RecoveryStage::Unverified,
            1,
        ), $run);
    }

    $decisions = collect(journeyOf($user)['timeline'])
        ->where('kind', RecoveryJourneyReader::KIND_DECISION);

    expect($decisions)->toHaveCount(1)
        ->and($decisions->first()['automation']['id'])->toBe($automation->id)
        ->and($decisions->first()['repeat_count'])->toBe(5);
});

it('does not add a row to the journey just because somebody read it', function () {
    // The empty-history case must start empty, before the first read.
    $user = User::factory()->createQuietly([
        'created_at' => now()->subHours(2),
        'email_verified_at' => null,
    ]);

    expect(EmailJourneyEvent::query()->where('user_id', $user->id)->count())->toBe(0);

    journeyOf($user);
    journeyOf($user);

    expect(EmailJourneyEvent::query()->where('user_id', $user->id)->count())->toBe(0);
});

it('preserves the registration outcome when somebody reads the journey', function (string $at, ?string $holdReason) {
    $this->travelTo(Carbon::parse($at, 'UTC'));

    // Keep the real UserCreated listener and engine: a signup inside a closed
    // window already has a legitimate decision before an admin reads anything.
    $user = User::factory()->create(['email_verified_at' => null]);
    $run = EmailAutomationRun::query()
        ->where('user_id', $user->id)
        ->whereHas('automation', fn ($query) => $query->where('key', 'onboarding.welcome'))
        ->sole();
    $events = EmailJourneyEvent::query()->where('user_id', $user->id);
    $messages = EmailMessage::query()->where('user_id', $user->id);
    $runs = EmailAutomationRun::query()->where('user_id', $user->id);
    $held = $holdReason !== null;

    expect($events->count())->toBe($held ? 1 : 0)
        ->and($run->status)->toBe($held ? EmailAutomationRun::STATUS_ACTIVE : EmailAutomationRun::STATUS_COMPLETED)
        ->and($messages->count())->toBe($held ? 0 : 1);

    if ($held) {
        $event = $events->sole();

        expect($event->automation_run_id)->toBe($run->id)
            ->and($event->decision)->toBe(RecoveryDecision::DEFER)
            ->and($event->reason)->toBe(RecoveryDecision::REASON_SEND_WINDOW)
            ->and($event->purpose)->toBeNull()
            ->and($event->stage)->toBeNull()
            ->and($event->repeat_count)->toBe(1)
            ->and($event->context['detail'])->toBe($holdReason)
            ->and($event->context['trigger'])->toBe('user.registered')
            ->and($event->next_eligible_at->equalTo($run->next_run_at))->toBeTrue();
    }

    $beforeEvents = $events->orderBy('id')->get()->toArray();
    $beforeMessages = $messages->orderBy('id')->get()->toArray();
    $beforeRuns = $runs->orderBy('id')->get()->toArray();

    foreach (range(1, 2) as $ignored) {
        $this->travel(5)->minutes();
        $body = journeyOf($user);
        $decisions = collect($body['timeline'])->where('kind', RecoveryJourneyReader::KIND_DECISION);

        expect($body['counts']['decision_history_available'])->toBe($held)
            ->and($body['counts']['decisions'])->toBe($held ? 1 : 0)
            ->and($decisions)->toHaveCount($held ? 1 : 0);

        if ($held) {
            expect($decisions->first()['id'])->toBe('decision:'.$event->id)
                ->and($decisions->first()['automation']['key'])->toBe('onboarding.welcome')
                ->and($decisions->first()['repeat_count'])->toBe(1);
        }

        // Compare the full rows, not just counts: reads must not rewrite a hold,
        // increment its collapsed count, send mail, or reschedule the run.
        expect($events->get()->toArray())->toBe($beforeEvents)
            ->and($messages->get()->toArray())->toBe($beforeMessages)
            ->and($runs->get()->toArray())->toBe($beforeRuns);
    }
})->with([
    'open window' => ['2026-09-16 10:00:00', null],
    // A welcome answers the signup itself, so a fresh one skips quiet hours.
    'quiet hours' => ['2026-09-16 19:00:00', null],
    'Shabbat' => ['2026-09-19 10:00:00', 'shabbat'],
]);

it('lists real emails alongside the decisions', function () {
    $user = User::factory()->create([
        'created_at' => now()->subHours(2),
        'email_verified_at' => null,
    ]);

    EmailMessage::query()->create([
        'uuid' => Str::uuid()->toString(),
        'user_id' => $user->id,
        'to_email' => $user->email,
        'subject' => 'ברוכים הבאים',
        'template_key' => 'transactional.welcome',
        'category' => 'transactional',
        'status' => 'delivered',
        'sent_at' => now()->subHour(),
        'delivered_at' => now()->subHour(),
    ]);

    // Not `firstWhere`: a freshly registered account already has real mail in
    // the ledger, and the point is that this one joins it rather than replaces
    // it.
    $entry = collect(journeyOf($user)['timeline'])
        ->where('kind', RecoveryJourneyReader::KIND_MESSAGE)
        ->firstWhere('message.subject', 'ברוכים הבאים');

    expect($entry)->not->toBeNull()
        ->and($entry['message']['status'])->toBe('delivered');
});

it('shows an email once, under the decision that produced it', function () {
    $user = User::factory()->create([
        'created_at' => now()->subHours(2),
        'email_verified_at' => null,
    ]);

    $message = EmailMessage::query()->create([
        'uuid' => Str::uuid()->toString(),
        'user_id' => $user->id,
        'to_email' => $user->email,
        'subject' => 'אימות כתובת',
        'template_key' => 'transactional.recovery-verify-email-1',
        'category' => 'transactional',
        'status' => 'sent',
        'sent_at' => now()->subMinutes(30),
    ]);

    app(RecoveryJourneyRecorder::class)->record(
        $user,
        RecoveryDecision::send(RecoveryPurpose::VerifyEmail, RecoveryStage::Unverified, 1),
        null,
        null,
        $message,
    );

    $timeline = collect(journeyOf($user)['timeline']);

    $asMessage = $timeline
        ->where('kind', RecoveryJourneyReader::KIND_MESSAGE)
        ->firstWhere('message.subject', 'אימות כתובת');

    expect($asMessage)->toBeNull()
        ->and($timeline->firstWhere('kind', RecoveryJourneyReader::KIND_DECISION)['message']['subject'])
        ->toBe('אימות כתובת');
});

it('orders everything by when it happened, newest first', function () {
    $user = User::factory()->create([
        'created_at' => now()->subDays(3),
        'email_verified_at' => now()->subDays(2),
    ]);

    app(RecoveryJourneyRecorder::class)->record(
        $user,
        RecoveryDecision::defer(
            RecoveryDecision::REASON_NOT_DUE,
            now()->addMinutes(10),
            RecoveryPurpose::CreateForm,
            RecoveryStage::NoForm,
            1,
        ),
    );

    $times = collect(journeyOf($user)['timeline'])->pluck('occurred_at')->all();

    expect($times)->toBe(collect($times)->sortDesc()->values()->all())
        ->and(count($times))->toBeGreaterThanOrEqual(3);
});

it('is honest that a pre-recovery account simply has no decision history', function () {
    // Backdating created_at alone still fires today's registration listeners.
    $user = User::factory()->createQuietly([
        'created_at' => now()->subYear(),
        'email_verified_at' => now()->subYear(),
    ]);

    expect(EmailJourneyEvent::query()->where('user_id', $user->id)->count())->toBe(0);

    $body = journeyOf($user);

    expect($body['counts']['decision_history_available'])->toBeFalse()
        ->and($body['counts']['decisions'])->toBe(0)
        // The milestones are still real and still worth showing.
        ->and($body['milestones']['registered_at'])->not->toBeNull()
        ->and(collect($body['timeline'])->where('kind', RecoveryJourneyReader::KIND_MILESTONE))
        ->not->toBeEmpty();
});

it('records a manual send as a named admin decision', function (int $ageInDays) {
    $admin = journeyAdmin();
    $user = User::factory()->createQuietly([
        'created_at' => now()->subDays($ageInDays)->subHours(2),
        'email_verified_at' => now()->subDays($ageInDays)->subHour(),
    ]);

    app(RecoveryJourneyRecorder::class)->recordManual(
        $user,
        RecoveryDecision::SEND,
        null,
        $admin,
        RecoveryPurpose::CreateForm,
        RecoveryStage::NoForm,
    );

    $body = journeyOf($user);
    $entry = collect($body['timeline'])
        ->firstWhere('channel', EmailJourneyEvent::CHANNEL_MANUAL);

    expect($entry)->not->toBeNull()
        ->and($body['counts']['decision_history_available'])->toBeTrue()
        ->and($body['counts']['decisions'])->toBe(1)
        ->and($entry['actor']['name'])->toBe($admin->name);
})->with(['current account' => 0, 'pre-recovery account' => 365]);

it('refuses the journey to anybody who is not an admin', function () {
    $user = User::factory()->create();
    $intruder = User::factory()->create(['email_verified_at' => now()]);

    $this->actingAs($intruder)
        ->getJson("/admin/users/{$user->id}/email-journey")
        ->assertForbidden();
});
