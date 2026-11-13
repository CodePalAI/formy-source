<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signing\SigningFlowService;
use App\Services\Signing\SigningNotifier;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Delivering a signing invitation over WhatsApp / SMS
|--------------------------------------------------------------------------
|
| In Israel the recipient answers WhatsApp and lets email sit, so this is
| frequently the difference between a chain that moves and one that stalls on
| a manager who never knew a document was waiting.
|
| The rule that governs every test here: the message is a notification, the
| email is the record. Email therefore goes out on every channel, and any
| messaging failure degrades the notification rather than the invitation.
| Trading a stalled chain for a chain nobody can evidence is not an
| improvement.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'messaging.driver' => 'log',
    ]);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace);
    $this->form->update(['signing_flow_enabled' => true]);

    Mail::fake();
});

function channelStep(array $overrides = []): FormSigningStep
{
    return FormSigningStep::factory()
        ->forForm(test()->form)
        ->create(array_merge([
            'action' => FormSigningStep::ACTION_SIGN,
            'assigned_email' => 'manager@example.com',
            'assigned_name' => 'דנה',
        ], $overrides));
}

function channelSubmission(array $data = ['q' => 'answer']): FormSubmission
{
    return test()->form->submissions()->create([
        'data' => $data,
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
}

it('defaults every existing step to email so nothing changes underneath anyone', function () {
    // The column was added to live rows. A default that silently moved
    // existing chains onto a channel their owner never chose would be a
    // migration that changes behaviour.
    expect(channelStep()->delivery_channel)->toBe(FormSigningStep::CHANNEL_EMAIL);
});

it('snapshots the channel and number onto the participant', function () {
    // Snapshotted like every other rule a participant carries: editing the
    // form mid-chain must not redirect a message already in flight.
    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone' => '0522345678',
    ]);

    SigningFlowService::make()->initiate(channelSubmission(), $this->form->fresh());

    $participant = FormSubmissionParticipant::where('email', 'manager@example.com')->first();

    expect($participant->delivery_channel)->toBe(FormSigningStep::CHANNEL_WHATSAPP)
        // Normalised on the way in, so the provider never sees 052-234-5678.
        ->and($participant->phone)->toBe('+972522345678');
});

it('takes the number from a form answer when the step asks it to', function () {
    // The phone equivalent of from_field assignment: the respondent supplies
    // their own manager's number.
    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone_field_id' => 'phone_q',
    ]);

    SigningFlowService::make()->initiate(channelSubmission([
        'q' => 'answer',
        'phone_q' => '052-234-5678',
    ]), $this->form->fresh());

    expect(FormSubmissionParticipant::first()->phone)->toBe('+972522345678');
});

it('sends the email as well as the message, always', function () {
    // The message can be deleted, or land on a replaced handset. The mail is
    // the durable copy, and the address is what the audit trail, the identity
    // OTP and the outcome announcement all key on.
    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone' => '0522345678',
    ]);

    $submission = channelSubmission();
    SigningFlowService::make()->initiate($submission, $this->form->fresh());
    SigningNotifier::make()->inviteGroup(
        FormSubmissionParticipant::where('form_submission_id', $submission->id)->get()->all(),
        $this->form->fresh(),
    );

    Mail::assertQueued(\App\Mail\Forms\SigningInvitationMail::class);
});

it('records what happened to the message so "invited" is not ambiguous', function () {
    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone' => '0522345678',
    ]);

    $submission = channelSubmission();
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    $participants = FormSubmissionParticipant::where('form_submission_id', $submission->id)->get()->all();
    SigningNotifier::make()->inviteGroup($participants, $this->form->fresh());

    $delivery = FormSubmissionParticipant::where('email', 'manager@example.com')->first()->meta['delivery'] ?? null;

    expect($delivery)->not->toBeNull()
        ->and($delivery['channel'])->toBe('sms')
        ->and($delivery['delivered'])->toBeTrue()
        // Never the full number: an audit trail gets exported in disputes.
        ->and($delivery['to'])->not->toContain('522345');
});

it('still invites, and says why, when the chosen channel has no number', function () {
    // Owner picked WhatsApp and supplied nothing. The invitation must not
    // fail — but "invited" would otherwise look identical to a delivered
    // message, and the owner would never learn their choice did nothing.
    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone' => null,
    ]);

    $submission = channelSubmission();
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    $participants = FormSubmissionParticipant::where('form_submission_id', $submission->id)->get()->all();
    $sent = SigningNotifier::make()->inviteGroup($participants, $this->form->fresh());

    $participant = FormSubmissionParticipant::where('email', 'manager@example.com')->first();

    expect($sent)->toBeGreaterThan(0)
        ->and($participant->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED)
        ->and($participant->meta['delivery']['error_code'])->toBe('missing_phone')
        ->and($participant->meta['delivery']['fell_back_to_email'])->toBeTrue();

    Mail::assertQueued(\App\Mail\Forms\SigningInvitationMail::class);
});

it('drops a landline to email rather than reporting it notified', function () {
    // A number that is valid but cannot receive SMS is the dangerous case:
    // it looks like a successful send right up until nobody replies.
    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone' => '03-6100000',
    ]);

    $submission = channelSubmission();
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    // Rejected at resolution, so it never even reaches the participant row.
    expect(FormSubmissionParticipant::where('email', 'manager@example.com')->first()->phone)->toBeNull();
});

it('keeps a landline for a WhatsApp step', function () {
    // Same number, different channel, opposite outcome. WhatsApp Business runs
    // on plenty of office lines, and this is the case that used to be lost.
    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone' => '03-6100000',
    ]);

    $submission = channelSubmission();
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    expect(FormSubmissionParticipant::where('email', 'manager@example.com')->first()->phone)
        ->toBe('+97236100000');
});

it('does not let a provider outage stop the chain', function () {
    // The invitation is already away by email. A messaging failure must
    // degrade the notification, never the flow.
    config([
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'AC123',
        'messaging.twilio.auth_token' => 'secret',
        'messaging.twilio.sms_from' => '+15550000000',
    ]);

    Http::fake(['api.twilio.com/*' => Http::response(['message' => 'boom'], 500)]);

    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone' => '0522345678',
    ]);

    $submission = channelSubmission();
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    $participants = FormSubmissionParticipant::where('form_submission_id', $submission->id)->get()->all();
    $sent = SigningNotifier::make()->inviteGroup($participants, $this->form->fresh());

    $participant = FormSubmissionParticipant::where('email', 'manager@example.com')->first();

    expect($sent)->toBeGreaterThan(0)
        ->and($participant->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED)
        ->and($participant->meta['delivery']['delivered'])->toBeFalse();

    Mail::assertQueued(\App\Mail\Forms\SigningInvitationMail::class);
});

it('writes the message in the recipient language, not the workspace one', function () {
    // Someone who receives an English SMS about a legal document is being
    // asked to trust a link they cannot read.
    config(['messaging.driver' => 'log']);

    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone' => '0522345678',
        'assigned_locale' => 'he',
    ]);

    $submission = channelSubmission();
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    expect(FormSubmissionParticipant::where('email', 'manager@example.com')->first()->locale)->toBe('he');

    // The body itself is asserted through the translation layer rather than
    // the log, so a missing Hebrew key fails here rather than silently
    // rendering the key name to a recipient.
    expect(trans('messages.signing.message.invitation_sign', [
        'name' => 'דנה',
        'document' => 'הסכם',
        'sender' => 'formy',
        'url' => 'https://example.com',
    ], 'he'))->toContain('חתימתך')
        ->and(trans('messages.signing.message.invitation_sign', [], 'he'))
        ->not->toBe('messages.signing.message.invitation_sign');
});

it('addresses a copy recipient as a copy, not as a signer', function () {
    // Mirrors the subject-line choice in SigningInvitationMail. Telling a CC
    // their signature is requested contradicts the page they then land on.
    foreach (['he', 'en'] as $locale) {
        expect(trans('messages.signing.message.invitation_copy', [], $locale))
            ->not->toBe('messages.signing.message.invitation_copy');
    }
});

/*
| Reminders
|
| The reminder sweep re-invites through the same SigningNotifier path, so it
| inherits the channel for free. That is worth a test rather than an
| assumption: "reminders go out over WhatsApp" is a claim the marketing guard
| will be asked to allow, and the last time a claim was allowed on inference
| the site spent three months contradicting itself.
*/

it('chases a late signer on the channel they were invited on', function () {
    config([
        'signing.reminders.after_hours' => 72,
        'signing.reminders.max_per_participant' => 3,
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'AC123',
        'messaging.twilio.auth_token' => 'secret',
        'messaging.twilio.whatsapp_from' => '+15551111111',
    ]);

    Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM1'], 201)]);

    channelStep([
        'action' => FormSigningStep::ACTION_APPROVE,
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone' => '0522345678',
    ]);

    $submission = channelSubmission();
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    SigningNotifier::make()->inviteGroup($due, $this->form->fresh());

    $invitations = Http::recorded()->count();

    $this->travel(80)->hours();
    $this->artisan('formy:process-signing-reminders');

    // A second WhatsApp went out, addressed to the same mobile.
    expect(Http::recorded()->count())->toBeGreaterThan($invitations);

    Http::assertSent(fn ($request) => $request['To'] === 'whatsapp:+972522345678');
});

/*
| Delivery must degrade, never break
|
| The email is queued before the message is attempted. Anything that escapes
| the messaging call therefore aborts an invitation whose email has already
| gone: the recipient holds a working link while the participant is never
| marked notified, so the chain waits forever on somebody who is looking at
| the document. That is strictly worse than no WhatsApp at all.
*/

it('survives a provider that throws instead of reporting failure', function () {
    config([
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'AC123',
        'messaging.twilio.auth_token' => 'secret',
        'messaging.twilio.sms_from' => '+15550000000',
    ]);

    // A driver that violates the contract. A future provider may well.
    Http::fake(function () {
        throw new RuntimeException('provider exploded');
    });

    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone' => '0522345678',
    ]);

    $submission = channelSubmission();
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    $participants = FormSubmissionParticipant::where('form_submission_id', $submission->id)->get()->all();
    $sent = SigningNotifier::make()->inviteGroup($participants, $this->form->fresh());

    $participant = FormSubmissionParticipant::where('email', 'manager@example.com')->first();

    expect($sent)->toBeGreaterThan(0)
        ->and($participant->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED)
        ->and($participant->meta['delivery']['error_code'])->toBe('delivery_exception')
        ->and($participant->meta['delivery']['fell_back_to_email'])->toBeTrue();

    Mail::assertQueued(\App\Mail\Forms\SigningInvitationMail::class);
});

it('still sends when a form title carries text the template encoder rejects', function () {
    config([
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'AC123',
        'messaging.twilio.auth_token' => 'secret',
        'messaging.twilio.whatsapp_from' => '+15551111111',
        'messaging.twilio.whatsapp_template_sid' => 'HX1',
    ]);

    Http::fake(['api.twilio.com/*' => Http::response(['sid' => 'SM1'], 201)]);

    channelStep([
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone' => '0522345678',
    ]);

    $submission = channelSubmission();
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    // Exercise notification encoding, not the authenticated JSON snapshot:
    // malformed text must never be captured as signing-time evidence.
    $this->form->forceFill(['title' => "חוזה \xB1\x31 שכירות"])->save();

    $participants = FormSubmissionParticipant::where('form_submission_id', $submission->id)->get()->all();

    // The message goes out without its template variables rather than the
    // whole invitation failing.
    expect(SigningNotifier::make()->inviteGroup($participants, $this->form->fresh()))
        ->toBeGreaterThan(0);

    Mail::assertQueued(\App\Mail\Forms\SigningInvitationMail::class);
});
