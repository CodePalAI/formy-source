<?php

use App\Mail\Forms\SignerIdentityCodeMail;
use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Messaging\MessagingConsent;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\MetaTemplateFactory;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Signature\SignerIdentityVerifier;
use App\Services\Signing\SigningChainEvidence;
use App\Services\Signing\SigningNotifier;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

beforeEach(function () {
    app()->setLocale('he');
    config([
        'app.locale' => 'he',
        'formy.pricing_enabled' => true,
        'messaging.driver' => 'log',
        'messaging.channels.sms.driver' => 'micropay',
        'messaging.channels.sms.enabled' => true,
        'messaging.channels.sms.all_workspaces' => false,
        'messaging.channels.whatsapp.driver' => 'meta_cloud',
        'messaging.channels.whatsapp.enabled' => true,
        'messaging.micropay.api_token' => 'micropay-routing-fixture',
        'messaging.micropay.sender' => '0533531067',
        'messaging.micropay.sender_approved' => true,
        'messaging.meta.access_token' => 'meta-routing-fixture',
        'messaging.meta.app_secret' => 'meta-secret-fixture',
        'messaging.meta.verify_token' => 'meta-verify-fixture',
        'messaging.meta.app_id' => '123456',
        'messaging.meta.waba_id' => '223456',
        'messaging.meta.phone_number_id' => '323456',
        'messaging.meta.sender' => '+972533531067',
        'messaging.meta.sender_ready' => true,
        'messaging.meta.invitation_template' => 'formy_document_invitation',
        'messaging.meta.authentication_template' => 'formy_verification_code',
        'messaging.meta.template_language' => 'he',
        'messaging.meta.authentication_enabled' => false,
    ]);
    foreach (['free', 'lite', 'basic', 'pro', 'enterprise'] as $tier) {
        config([
            "plans.tiers.{$tier}.limits.messaging_credits_per_month" => 5,
            "plans.tiers.{$tier}.features.phone_delivery" => true,
        ]);
    }
    $this->owner = $this->createProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace);
    $this->phone = PhoneNumber::parse('0522345678');
    config(['messaging.pilot_workspace_ids' => [(string) $this->workspace->id]]);

    Http::preventStrayRequests();
    Http::fake([
        'www.micropay.co.il/*' => Http::response(['status' => 1, 'message' => 'OK', 'data' => ['taskId' => '987654']], 200),
        'graph.facebook.com/*' => Http::response(['messages' => [['id' => 'wamid.routing-fixture']]], 200),
    ]);
    Mail::fake();
});

function routingPilotMessage(string $channel): OutboundMessage
{
    return new OutboundMessage(
        to: test()->phone,
        channel: $channel,
        body: 'A document is available in Formy.',
        metaTemplate: $channel === 'whatsapp'
            ? MetaTemplateFactory::invitation([
                '1' => 'Recipient', '2' => 'Document', '3' => 'Formy', '4' => 'https://formy.co.il/signing/fixture',
            ], 'he')
            : null,
    );
}

function grantRoutingConsent(string $channel): void
{
    app(RecipientConsent::class)->grant(test()->workspace->id, test()->phone, $channel, 'Recorded test permission');
}

function routingPilotParticipant(): FormSubmissionParticipant
{
    $submission = test()->form->submissions()->create([
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
        'routing_status' => FormSubmission::ROUTING_IN_PROGRESS,
        'current_routing_order' => 0,
        'revision' => 1,
    ]);

    return $submission->participants()->create([
        'email' => 'signer@example.test',
        'name' => 'Recipient',
        'locale' => 'he',
        'action' => FormSigningStep::ACTION_SIGN,
        'routing_order' => 0,
        'revision' => 1,
        'delivery_channel' => 'whatsapp',
        'phone' => test()->phone->e164,
    ]);
}

it('routes each channel independently and distinguishes acceptance from delivery', function () {
    grantRoutingConsent('sms');
    grantRoutingConsent('whatsapp');
    $dispatcher = MessageDispatcher::make();

    $sms = $dispatcher->send(routingPilotMessage('sms'), $this->workspace->id);
    $whatsapp = $dispatcher->send(routingPilotMessage('whatsapp'), $this->workspace->id);

    expect($dispatcher->providerName())->toBe('mixed')
        ->and($sms->provider)->toBe('micropay')
        ->and($whatsapp->provider)->toBe('meta_cloud')
        ->and($sms->accepted)->toBeTrue()
        ->and($whatsapp->accepted)->toBeTrue()
        ->and($sms->delivered)->toBeFalse()
        ->and($whatsapp->delivered)->toBeFalse()
        ->and($whatsapp->deliveryId)->not->toBeNull();
    Http::assertSentCount(2);
    Http::assertSent(fn ($request) => str_contains($request->url(), 'graph.facebook.com')
        && $request['biz_opaque_callback_data'] === $whatsapp->deliveryId);
    expect(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(2);
});

it('can enable SMS without enabling WhatsApp', function () {
    config(['messaging.channels.whatsapp.enabled' => false]);
    grantRoutingConsent('sms');
    $dispatcher = MessageDispatcher::make();

    expect($dispatcher->send(routingPilotMessage('sms'), $this->workspace->id)->accepted)->toBeTrue()
        ->and($dispatcher->send(routingPilotMessage('whatsapp'), $this->workspace->id)->accepted)->toBeFalse();
    Http::assertSentCount(1);
});

it('does not confuse a simulated channel with the other live provider', function () {
    config(['messaging.channels.whatsapp.driver' => null]);

    $this->getJson('/content/feature-flags')->assertOk()
        ->assertJsonPath('messaging.sms', true)
        ->assertJsonPath('messaging.whatsapp', false)
        ->assertJsonPath('messaging.providers.sms', 'micropay')
        ->assertJsonPath('messaging.providers.whatsapp', 'log');
});

it('does not admit a workspace when the pilot list is empty', function () {
    grantRoutingConsent('sms');
    config(['messaging.pilot_workspace_ids' => []]);

    $result = MessageDispatcher::make()->send(routingPilotMessage('sms'), $this->workspace->id);

    expect($result->errorCode)->toBe('workspace_not_in_pilot')
        ->and(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(0);
    Http::assertNothingSent();
});

it('requires recorded permission for the exact workspace and channel', function () {
    grantRoutingConsent('whatsapp');

    $result = MessageDispatcher::make()->send(routingPilotMessage('sms'), $this->workspace->id);

    expect($result->errorCode)->toBe('consent_missing')
        ->and(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(0);
    Http::assertNothingSent();
});

it('releases SMS to eligible paid workspaces without opening WhatsApp or bypassing permission', function () {
    config([
        'messaging.channels.sms.all_workspaces' => true,
        'messaging.pilot_workspace_ids' => [],
    ]);
    $dispatcher = MessageDispatcher::make();

    expect($dispatcher->canDeliver('sms'))->toBeTrue()
        ->and($dispatcher->canDeliver('whatsapp'))->toBeFalse()
        ->and($dispatcher->send(routingPilotMessage('sms'), $this->workspace->id)->errorCode)->toBe('consent_missing');
    Http::assertNothingSent();

    grantRoutingConsent('sms');
    expect($dispatcher->send(routingPilotMessage('sms'), $this->workspace->id)->accepted)->toBeTrue()
        ->and(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(1);
    Http::assertSentCount(1);
});

it('never lets a Free workspace spend SMS when the all-workspaces release is enabled', function () {
    config([
        'messaging.channels.sms.all_workspaces' => true,
        'messaging.pilot_workspace_ids' => [],
        'plans.tiers.free.features.phone_delivery' => false,
        'plans.tiers.free.limits.messaging_credits_per_month' => 0,
    ]);
    $workspace = $this->createUserWorkspace($this->createUser());
    app(RecipientConsent::class)->grant($workspace->id, $this->phone, 'sms', 'Explicit recipient permission');

    $result = MessageDispatcher::make()->send(routingPilotMessage('sms'), $workspace->id);

    expect(PlanPolicy::tierForWorkspace($workspace))->toBe('free')
        ->and($result->accepted)->toBeFalse()
        ->and($result->errorCode)->toBe('quota_exceeded')
        ->and(PlanPolicy::messagingCreditsUsed($workspace))->toBe(0);
    Http::assertNothingSent();
});

it('honors a shared sender opt-out without making old grants valid again', function () {
    grantRoutingConsent('whatsapp');
    $otherWorkspace = $this->createUserWorkspace($this->owner);
    app(RecipientConsent::class)->grant($otherWorkspace->id, $this->phone, 'whatsapp', 'Other recorded permission');
    $this->travelTo(CarbonImmutable::parse('2026-09-09 10:00:00'));
    app(RecipientConsent::class)->recordOptOutHash(
        RecipientConsent::fingerprint($this->phone),
        'whatsapp',
        CarbonImmutable::now(),
    );

    expect(MessageDispatcher::make()->send(routingPilotMessage('whatsapp'), $this->workspace->id)->errorCode)
        ->toBe('recipient_opted_out');
    Http::assertNothingSent();

    $this->travel(1)->minutes();
    app(RecipientConsent::class)->grant($this->workspace->id, $this->phone, 'whatsapp', 'Fresh permission', restore: true);
    app(RecipientConsent::class)->recordOptOutHash(
        RecipientConsent::fingerprint($this->phone),
        'whatsapp',
        CarbonImmutable::now()->subMinute(),
    );

    expect(app(RecipientConsent::class)->blockedReason(routingPilotMessage('whatsapp'), $this->workspace->id))->toBeNull()
        ->and(MessagingConsent::where('workspace_id', $otherWorkspace->id)->first()->revoked_at)->not->toBeNull();
});

it('refunds a definitive rejection but retains an ambiguous request reservation', function () {
    grantRoutingConsent('sms');
    Http::swap(new Factory());
    Http::preventStrayRequests();
    Http::fake(['www.micropay.co.il/*' => Http::sequence()
        ->push(['status' => 0, 'data' => ['description' => 'Not approved']], 200)
        ->push(['unexpected' => 'body'], 200)]);

    $dispatcher = MessageDispatcher::make();
    expect($dispatcher->send(routingPilotMessage('sms'), $this->workspace->id)->accepted)->toBeFalse()
        ->and(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(0);
    $unknown = $dispatcher->send(routingPilotMessage('sms'), $this->workspace->id);

    expect($unknown->status)->toBe('unknown')
        ->and($unknown->retryable)->toBeFalse()
        ->and(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(1);
});

it('uses Micropay for signer OTP while the WhatsApp authentication policy gate stays closed', function () {
    grantRoutingConsent('sms');
    $result = app(SignerIdentityVerifier::class)->requestCode($this->form, 'signer@example.test', 'sms', $this->phone->e164);

    expect($result['channel'])->toBe('sms');
    Mail::assertNothingSent();
    Http::assertSentCount(1);
    $request = Http::recorded()[0][0];
    preg_match('/(?<!\d)\d{6}(?!\d)/', $request['msg'], $match);
    expect($match)->toHaveCount(1);
    $verified = app(SignerIdentityVerifier::class)->confirmCode($this->form, 'signer@example.test', $match[0]);
    expect($verified['channel'])->toBe('sms');
});

it('emails WhatsApp OTP without trying a utility template when authentication is disabled', function () {
    grantRoutingConsent('whatsapp');
    $result = app(SignerIdentityVerifier::class)->requestCode($this->form, 'signer@example.test', 'whatsapp', $this->phone->e164);

    expect($result['channel'])->toBe('email');
    Mail::assertSent(SignerIdentityCodeMail::class);
    Http::assertNothingSent();
});

it('does not send an invitation without an active signing flow', function () {
    grantRoutingConsent('whatsapp');
    $participant = routingPilotParticipant();
    FormSubmission::findOrFail($participant->form_submission_id)->update(['routing_status' => null]);

    expect(SigningNotifier::make()->inviteGroup([$participant], $this->form))->toBe(0);
    Mail::assertNothingQueued();
    Http::assertNothingSent();
});

it('keeps the invitation email while reporting Meta acceptance honestly', function () {
    grantRoutingConsent('whatsapp');
    $participant = routingPilotParticipant();

    SigningNotifier::make()->inviteGroup([$participant], $this->form);

    $delivery = $participant->fresh()->meta['delivery'];
    expect($delivery['accepted'])->toBeTrue()
        ->and($delivery['delivered'])->toBeFalse()
        ->and($delivery['status'])->toBe('accepted')
        ->and($delivery['fell_back_to_email'])->toBeFalse()
        ->and($delivery['delivery_id'])->not->toBeNull();
    Mail::assertQueued(SigningInvitationMail::class);
    Http::assertSentCount(1);
});

it('sends a phone invitation only after the business transaction commits', function () {
    grantRoutingConsent('whatsapp');
    DB::transaction(function () {
        $participant = routingPilotParticipant();

        expect(SigningNotifier::make()->inviteGroup([$participant], $this->form))->toBe(1);
        Http::assertNothingSent();
    });

    Http::assertSentCount(1);
    expect(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(1);
});

it('preserves signing evidence recorded while the phone provider is responding', function () {
    grantRoutingConsent('whatsapp');
    $participant = routingPilotParticipant();
    $transactionLevel = DB::transactionLevel();
    $verifiedAt = now()->toIso8601String();
    $consent = ['accepted' => true, 'disclosure_version' => 'v1'];

    Http::swap(new Factory());
    Http::preventStrayRequests();
    Http::fake(['graph.facebook.com/*' => function () use ($participant, $transactionLevel, $verifiedAt, $consent) {
        expect(DB::transactionLevel())->toBe($transactionLevel);

        DB::transaction(function () use ($participant, $verifiedAt, $consent) {
            $current = FormSubmissionParticipant::findOrFail($participant->id);
            $submission = FormSubmission::findOrFail($current->form_submission_id);
            $current->forceFill([
                'status' => FormSubmissionParticipant::STATUS_COMPLETED,
                'decision' => FormSubmissionParticipant::DECISION_APPROVED,
                'completed_at' => now(),
                'meta' => [
                    'identity_verified_at' => $verifiedAt,
                    'identity_method' => 'email',
                    'consent' => $consent,
                    'decided_ip' => '192.0.2.10',
                ],
            ])->save();
            SigningChainEvidence::seal($submission, $current);
        });

        return Http::response(['messages' => [['id' => 'wamid.concurrent-signing']]], 200);
    }]);

    DB::transaction(fn () => SigningNotifier::make()->inviteGroup([$participant], $this->form));

    $current = $participant->fresh();
    expect($current->status)->toBe(FormSubmissionParticipant::STATUS_COMPLETED)
        ->and($current->meta['identity_verified_at'] ?? null)->toBe($verifiedAt)
        ->and($current->meta['identity_method'] ?? null)->toBe('email')
        ->and($current->meta['consent'] ?? null)->toBe($consent)
        ->and($current->meta['decided_ip'] ?? null)->toBe('192.0.2.10')
        ->and($current->meta['delivery']['accepted'])->toBeTrue()
        ->and(SigningChainEvidence::verify(FormSubmission::findOrFail($current->form_submission_id))['intact'])->toBeTrue();
    Http::assertSentCount(1);
});

it('reports a deleted participant without failing an already committed invitation', function () {
    grantRoutingConsent('whatsapp');
    $participant = routingPilotParticipant();
    Log::spy();
    Http::swap(new Factory());
    Http::preventStrayRequests();
    Http::fake(['graph.facebook.com/*' => function () use ($participant) {
        FormSubmissionParticipant::findOrFail($participant->id)->delete();

        return Http::response(['messages' => [['id' => 'wamid.deleted-participant']]], 200);
    }]);

    expect(DB::transaction(fn () => SigningNotifier::make()->inviteGroup([$participant], $this->form)))->toBe(1);
    Log::shouldHaveReceived('warning')->with(
        'signing.delivery.audit_participant_missing',
        Mockery::on(fn (array $context) => $context['participant_id'] === $participant->id && filled($context['delivery_id'])),
    )->once();
    Http::assertSentCount(1);
});

it('does not send a phone invitation when its business transaction rolls back', function () {
    grantRoutingConsent('whatsapp');
    expect(function () {
        DB::transaction(function () {
            $participant = routingPilotParticipant();

            SigningNotifier::make()->inviteGroup([$participant], $this->form);
            throw new RuntimeException('Business transaction rolled back.');
        });
    })->toThrow(RuntimeException::class, 'Business transaction rolled back.');

    Http::assertNothingSent();
    expect(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(0);
});

it('does not send a template in the wrong recipient language', function () {
    expect(MetaTemplateFactory::invitation([
        '1' => 'Recipient', '2' => 'Document', '3' => 'Sender', '4' => 'https://formy.co.il',
    ], 'en'))->toBeNull();
});

it('rejects unknown drivers rather than pretending to send them', function () {
    config(['messaging.driver' => 'misspelled', 'messaging.channels.sms.driver' => null]);
    expect(fn () => MessageDispatcher::make())->toThrow(InvalidArgumentException::class);
});

it('records permissions through the operator command without storing raw phone numbers', function () {
    $this->artisan('formy:messaging-consent', [
        'workspace' => $this->workspace->id,
        'phone' => $this->phone->e164,
        '--channel' => 'sms',
        '--source' => 'Pilot consent reference',
    ])->assertSuccessful();

    $consent = MessagingConsent::firstOrFail();
    expect($consent->recipient_hash)->toBe(RecipientConsent::fingerprint($this->phone))
        ->and(json_encode($consent->toArray()))->not->toContain($this->phone->e164);

    $this->artisan('formy:messaging-consent', [
        'workspace' => $this->workspace->id, 'phone' => $this->phone->e164, '--channel' => 'sms', '--revoke' => true,
    ])->assertSuccessful();
    expect($consent->fresh()->revoked_at)->not->toBeNull();
});

it('inspects local readiness without making a provider request or revealing credentials', function () {
    $this->artisan('formy:messaging-status')
        ->expectsOutputToContain('Meta authentication template TTL confirmed')
        ->expectsOutputToContain('60 seconds')
        ->doesntExpectOutputToContain('meta-routing-fixture')
        ->doesntExpectOutputToContain('micropay-routing-fixture')
        ->assertSuccessful();
    Http::assertNothingSent();
});
