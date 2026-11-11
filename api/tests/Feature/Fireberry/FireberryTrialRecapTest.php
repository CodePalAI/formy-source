<?php

use App\Mail\Fireberry\FireberryTrialRecapMail;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerTrial;
use App\Service\Fireberry\Billing\PartnerTrialService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;

/*
| The trial speaks for itself on day 10, day 13 and when it ends — inside the
| lifecycle send window, once each, with what Formy actually did.
*/

beforeEach(function () {
    config(['fireberry.enabled' => true, 'formy.pricing_enabled' => true]);
    Mail::fake();
    // A Tuesday morning in Israel, so day 10 (Thursday) and day 13 (Sunday)
    // both fall inside the lifecycle send window.
    $this->travelTo(Carbon::parse('2026-10-20 07:00:00', 'UTC'));

    $this->owner = $this->createUser(['email' => 'owner@example.test', 'email_verified_at' => now()]);
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->connection = PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => '6faa241f-590b-47d8-bff9-9f61076c8ee2',
        'workspace_id' => $this->workspace->id, 'owner_user_id' => $this->owner->id, 'status' => 'verified',
        'session_version' => 1, 'test_completions' => 0,
    ]);
});

it('recaps day 10 and day 13 once each, with what was sent', function () {
    $trial = PartnerTrialService::make()->start($this->connection);
    expect($trial)->toBeInstanceOf(PartnerTrial::class);

    $form = $this->createForm($this->owner, $this->workspace, ['visibility' => 'public']);
    FillLink::query()->create([
        'form_id' => $form->id, 'workspace_id' => $this->workspace->id, 'token_hash' => 'h1', 'status' => 'sent',
        'channel' => 'sms', 'is_test' => false, 'external_partner' => 'fireberry', 'expires_at' => now()->addDays(30),
        'partner_connection_id' => $this->connection->id,
    ]);

    $this->travel(9)->days();
    $this->artisan('fireberry:trial-recaps')->assertSuccessful();
    $this->artisan('fireberry:trial-recaps')->assertSuccessful();

    Mail::assertSent(FireberryTrialRecapMail::class, 1);
    Mail::assertSent(FireberryTrialRecapMail::class, fn ($mail) => $mail->stage === 'day10' && $mail->stats['sent'] === 1);

    $this->travel(3)->days();
    $this->artisan('fireberry:trial-recaps')->assertSuccessful();
    Mail::assertSent(FireberryTrialRecapMail::class, fn ($mail) => $mail->stage === 'day13');

    expect($trial->fresh()->recap_10_sent_at)->not->toBeNull()
        ->and($trial->fresh()->recap_13_sent_at)->not->toBeNull();
});

it('says when the trial ended, once', function () {
    PartnerTrialService::make()->start($this->connection);

    $this->travel(15)->days();
    $this->artisan('fireberry:trial-recaps')->assertSuccessful();
    $this->artisan('fireberry:trial-recaps')->assertSuccessful();

    Mail::assertSent(FireberryTrialRecapMail::class, 1);
    Mail::assertSent(FireberryTrialRecapMail::class, fn ($mail) => $mail->stage === 'ended');
});

it('purges a fill link\'s opening values after the retention window, and keeps the record', function () {
    $form = $this->createForm($this->owner, $this->workspace, ['visibility' => 'public']);
    $link = FillLink::query()->create([
        'form_id' => $form->id, 'workspace_id' => $this->workspace->id, 'token_hash' => 'h2', 'status' => 'completed',
        'channel' => 'sms', 'prefill' => ['fb-id-number' => ['params' => [['fb-id-number', '333333333']]]],
        'recipient_phone' => '+972522222222', 'external_partner' => 'fireberry', 'expires_at' => now()->addDays(30),
    ]);

    $this->travel(31)->days();
    $this->artisan('fireberry:prune')->assertSuccessful();

    $fresh = $link->fresh();
    expect($fresh)->not->toBeNull()
        ->and($fresh->prefill)->toBeNull()
        ->and($fresh->recipient_phone)->toBeNull()
        ->and($fresh->prefill_purged_at)->not->toBeNull()
        ->and($fresh->status)->toBe('completed');
});
