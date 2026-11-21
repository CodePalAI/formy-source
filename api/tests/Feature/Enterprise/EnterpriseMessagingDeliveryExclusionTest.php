<?php

use App\Jobs\Signing\PublishSigningReminder;
use App\Mail\BulkSend\BulkFillInvitationMail;
use App\Mail\Forms\SigningInvitationMail;
use App\Models\BulkSend;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\SigningReminderPublication;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Forms\Submissions\SigningFlowOperations;
use App\Services\BulkSend\BulkSendService;
use App\Services\Signing\SigningFlowService;
use App\Services\Signing\SigningNotifier;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\NativeSigningCancellation;
use Tests\Support\EnterpriseFixtures;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'messaging.driver' => 'twilio',
        'messaging.channels.sms.driver' => null,
        'messaging.channels.whatsapp.driver' => null,
        'messaging.twilio.account_sid' => 'AC'.str_repeat('1', 32),
        'messaging.twilio.auth_token' => 'NOT_A_REAL_TOKEN',
        'messaging.twilio.sms_from' => '+15551111111',
        'messaging.twilio.whatsapp_from' => '+15551111111',
        'mail.default' => 'smtp',
        'mail.mailers.smtp.host' => 'smtp.example.test',
    ]);
    NativeSigningCancellation::advanceFixtureConfiguration();
    Mail::fake();
    Queue::fake();
    Http::preventStrayRequests();
    Http::fake();
    $this->owner = $this->createProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $customer = EnterpriseFixtures::customer();
    $contract = app(EnterpriseContractLifecycle::class)->draft($customer, [
        'features' => ['sms' => false, 'whatsapp' => false],
        'quotas' => ['messages' => 100],
    ]);
    // Model an active new-style term without exercising provisioning readiness.
    $contract->forceFill([
        'status' => EnterpriseContract::STATUS_ACTIVE,
        'readiness_version' => EnterpriseContract::READINESS_VERSION,
        'starts_at' => now()->subDays(10),
        'ends_at' => now()->addYear(),
        'activated_at' => now()->subDays(10),
    ])->save();
    EnterpriseFixtures::link($customer, $this->workspace);
    $this->workspace->flush();
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'visibility' => 'public',
        'properties' => [['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient']],
    ]);
});

function excludedDeliveryParticipant(string $channel)
{
    $form = test()->form;
    $form->update(['signing_flow_enabled' => true]);
    FormSigningStep::factory()->forForm($form)->create([
        'action' => FormSigningStep::ACTION_APPROVE,
        'assigned_email' => 'signer@example.test',
        'assigned_phone' => '0522345678',
        'delivery_channel' => $channel,
    ]);
    $submission = $form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => ['email_field' => 'respondent@example.test'],
    ]);
    $participants = SigningFlowService::make()->initiate($submission, $form->fresh());
    SigningNotifier::make()->inviteGroup($participants, $form->fresh());

    return $participants[0]->fresh();
}

it('keeps signing invitations on email without calling an excluded phone provider', function (string $channel) {
    $participant = excludedDeliveryParticipant($channel);

    expect($participant->meta['delivery']['error_code'])->toBe('channel_unavailable')
        ->and($participant->meta['delivery']['fell_back_to_email'])->toBeTrue()
        ->and($participant->invited_at)->not->toBeNull();
    Mail::assertQueued(SigningInvitationMail::class, fn ($mail) => $mail->hasTo('signer@example.test'));
    Http::assertNothingSent();
})->with(['sms', 'whatsapp']);

it('refuses the native reminder phone publication while preserving its email publication', function (string $channel) {
    $participant = excludedDeliveryParticipant($channel);
    $submission = $participant->submission()->firstOrFail();
    $form = $this->form->fresh();
    $result = app(SigningFlowOperations::class)->remind(
        $this->owner,
        $form,
        $submission->id,
        $form->definition_revision,
        $submission->submission_revision,
    );
    $phone = SigningReminderPublication::where('submission_id', $submission->id)->where('channel', $channel)->sole();
    $email = SigningReminderPublication::where('submission_id', $submission->id)->where('channel', 'email')->sole();

    expect($result['reminded'])->toBe(1)
        ->and($phone->state)->toBe(SigningReminderPublication::REFUSED)
        ->and($phone->outcome['error_code'])->toBe('channel_unavailable')
        ->and($email->state)->toBe(SigningReminderPublication::PENDING);
    Queue::assertPushed(PublishSigningReminder::class, fn ($job) => $job->publicationUuid === $email->uuid);
    Http::assertNothingSent();
})->with(['sms', 'whatsapp']);

it('delivers bulk fill invitations by email when SMS is excluded', function () {
    $service = BulkSendService::make();
    $form = $this->form->fresh();
    $batch = $service->prepare(
        $form,
        [['email' => 'recipient@example.test', 'name' => 'Recipient', 'phone' => '0522345678']],
        'Email fallback',
        $this->owner,
        $form->definition_revision,
        BulkSend::MODE_FILL,
        deliveryChannel: BulkSend::DELIVERY_SMS,
    );
    $batch->forceFill(['delivery_channel' => BulkSend::DELIVERY_SMS])->save();
    $batch = $service->dispatch($this->owner, $batch);

    expect($batch->status)->toBe(BulkSend::STATUS_COMPLETED)
        ->and($batch->sent_count)->toBe(1)
        ->and($batch->recipients()->sole()->phone_delivery['accepted'])->toBeFalse();
    Mail::assertQueued(BulkFillInvitationMail::class, fn ($mail) => $mail->hasTo('recipient@example.test'));
    Http::assertNothingSent();
});
