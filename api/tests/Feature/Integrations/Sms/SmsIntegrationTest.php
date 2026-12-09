<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\Integration\FormSmsNotificationRun;
use App\Models\Messaging\MessagingConsent;
use App\Models\Messaging\MessagingDelivery;
use App\Models\Messaging\MessagingSuppression;
use App\Notifications\Forms\FormEmailNotification;
use App\Service\Forms\FormIntegrationDuplicator;
use App\Service\Forms\FormPrefillSanitizer;
use App\Service\Integrations\Sms\SmsIntegrationSettings;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;

beforeEach(function () {
    config([
        'formy.pricing_enabled' => true,
        'messaging.channels.sms.driver' => 'micropay',
        'messaging.channels.sms.enabled' => true,
        'messaging.channels.sms.all_workspaces' => true,
        'messaging.channels.whatsapp.enabled' => false,
        'messaging.micropay.api_token' => 'sms-integration-test-fixture',
        'messaging.micropay.sender' => '0533531067',
        'messaging.micropay.sender_approved' => true,
        'messaging.pilot_workspace_ids' => [],
        'messaging.abuse.max_messages_per_workspace_per_hour' => 100,
    ]);
    Mail::fake();
    Notification::fake();
    smsFakeProvider();
    $this->owner = $this->createUserOnTier('lite');
    $this->actingAs($this->owner, 'api');
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'hidden' => false],
            ['id' => 'phone', 'name' => 'Mobile', 'type' => 'phone_number', 'hidden' => false],
            ['id' => 'consent', 'name' => 'I agree to receive a transactional SMS about this form submission.', 'type' => 'checkbox', 'hidden' => false, 'prefill' => false],
            ['id' => 'other', 'name' => 'Other checkbox', 'type' => 'checkbox', 'hidden' => false],
        ],
    ]);
});

function smsFakeProvider(?array $body = null, int $status = 200): void
{
    Http::swap(new Factory());
    Http::preventStrayRequests();
    $sequence = 123455;
    Http::fake([
        'www.micropay.co.il/extApi/scheduleSms.php' => function () use ($body, $status, &$sequence) {
            return Http::response($body ?? ['status' => 1, 'message' => 'OK', 'data' => ['taskId' => (string) ++$sequence]], $status);
        },
    ]);
}

function smsIntegrationPayload(array $data = []): array
{
    return [
        'integration_id' => 'sms', 'status' => 'active', 'logic' => null,
        'data' => array_merge([
            'recipient_mode' => 'fixed',
            'recipients' => ['0522345678'],
            'fixed_consent_confirmed' => true,
            'message' => 'Formy: A response was received.',
        ], $data),
    ];
}

function smsRespondentPayload(array $data = []): array
{
    return smsIntegrationPayload(array_merge([
        'recipient_mode' => 'respondent',
        'phone_field_id' => 'phone',
        'consent_field_id' => 'consent',
    ], $data));
}

function smsCreateIntegration(?array $payload = null): FormIntegration
{
    $id = test()->postJson(route('open.forms.integrations.create', test()->form), $payload ?? smsIntegrationPayload())
        ->assertSuccessful()->json('form_integration.id');

    return FormIntegration::findOrFail($id);
}

function smsSubmission(array $data = [], string $status = 'completed')
{
    return test()->form->submissions()->create([
        'status' => $status,
        'data' => array_merge(['name' => 'Dana', 'phone' => '0522345678', 'consent' => true], $data),
    ]);
}

function smsRun(FormIntegration $integration, $submission, ?array $eventData = null): void
{
    $event = new FormSubmitted(test()->form, $eventData ?? [...$submission->data, 'submission_id' => $submission->id]);
    // RefreshDatabase's outer transaction is not a business transaction.
    // Its testing manager executes these callbacks on this inner commit.
    DB::transaction(fn () => NotifyFormSubmission::getIntegrationHandler($event, $integration)->run());
}

it('registers the separate Lite SMS integration without a pilot visibility flag', function () {
    expect(FormIntegration::getIntegration('sms'))->toMatchArray([
        'required_tier' => 'lite', 'required_feature' => 'phone_delivery',
        'file_name' => 'SmsIntegration', 'duplication' => 'inactive',
    ])->not->toHaveKey('deployment_flag');
});

it('publishes SMS availability at the public feature-flags root and reflects an operator pause', function () {
    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()->assertJsonPath('integrations_configured.sms', true);
    config(['messaging.channels.sms.enabled' => false]);
    $this->getJson(route('content.feature-flags'))
        ->assertSuccessful()->assertJsonPath('integrations_configured.sms', false);
    Http::assertNothingSent();
});

it('allows paid configuration while paused without sending or replaying skipped responses', function (string $mode) {
    config(['messaging.channels.sms.enabled' => false]);
    $integration = smsCreateIntegration($mode === 'fixed' ? smsIntegrationPayload() : smsRespondentPayload());
    $submission = smsSubmission();
    smsRun($integration, $submission);
    expect($integration->events()->first()->data->reason)->toBe('sms_unavailable');
    Http::assertNothingSent();
    config(['messaging.channels.sms.enabled' => true]);
    smsRun($integration, $submission);
    Http::assertNothingSent();
    smsRun($integration, smsSubmission());
    Http::assertSentCount(1);
})->with(['fixed', 'respondent']);

it('lets every paying tier save and execute an attested SMS integration outside a pilot', function (string $tier) {
    $owner = $tier === 'enterprise' ? $this->createProUser() : $this->createUserOnTier($tier);
    $this->actingAs($owner, 'api');
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);
    $this->postJson(route('open.forms.integrations.create', $form), smsIntegrationPayload())->assertSuccessful();
    expect(MessagingConsent::where('workspace_id', $workspace->id)->count())->toBe(1);
    Http::assertNothingSent();
    DB::transaction(fn () => StoreFormSubmissionJob::dispatchSync($form, ['name' => 'Dana']));
    Http::assertSentCount(1);
    expect(MessagingDelivery::where('workspace_id', $workspace->id)->value('status'))->toBe('accepted');
})->with(['lite', 'basic', 'pro', 'enterprise']);

it('rejects Free on create update and enable even when provider and feature flags are on', function () {
    $integration = smsCreateIntegration();
    $this->owner->subscriptions()->delete();
    $this->owner->flush();
    $this->workspace->flush();
    expect(PlanPolicy::tierForWorkspace($this->workspace->fresh()))->toBe('free');
    config(['plans.tiers.free.features.phone_delivery' => true]);

    $this->postJson(route('open.forms.integrations.create', $this->form), smsIntegrationPayload())
        ->assertForbidden()->assertJsonPath('target_plan', 'lite');
    $this->putJson(route('open.forms.integrations.update', [$this->form, $integration->id]), smsIntegrationPayload())
        ->assertForbidden();
    $this->putJson(route('open.forms.integrations.status', [$this->form, $integration->id]), ['status' => 'active'])
        ->assertForbidden();
    $this->putJson(route('open.forms.integrations.status', [$this->form, $integration->id]), ['status' => 'inactive'])
        ->assertSuccessful();
    Http::assertNothingSent();
});

it('blocks execution after downgrade even with saved consent and an enabled provider', function () {
    $integration = smsCreateIntegration();
    $this->owner->subscriptions()->delete();
    $this->owner->flush();
    $this->workspace->flush();
    config(['plans.tiers.free.features.phone_delivery' => true]);
    smsRun($integration, smsSubmission());
    expect($integration->events()->latest('id')->first()->data->reason)->toBe('sms_plan_required');
    Http::assertNothingSent();
});

it('requires explicit consent on each fixed-recipient save', function ($confirmation) {
    $this->postJson(route('open.forms.integrations.create', $this->form), smsIntegrationPayload([
        'fixed_consent_confirmed' => $confirmation,
    ]))->assertUnprocessable()->assertJsonValidationErrors('data.fixed_consent_confirmed');
    expect(MessagingConsent::count())->toBe(0)->and(FormIntegration::count())->toBe(0);
})->with([null, false, 0, 'false']);

it('grants fixed permission only after an authorized save and normalizes unique recipients', function () {
    $integration = smsCreateIntegration(smsIntegrationPayload([
        'recipients' => "052-234-5678, +972522345678\n054-234-5678",
        'permission' => ['source' => 'untrusted-client-source'],
    ]));
    expect($integration->data->recipients)->toBe(['+972522345678', '+972542345678'])
        ->and($integration->data->permission->source)->toContain('sms-integration:fixed:')
        ->and((array) $integration->data)->not->toHaveKey('fixed_consent_confirmed')
        ->and(MessagingConsent::count())->toBe(2);
    expect(MessagingConsent::first()->source)->not->toContain('052', 'untrusted-client-source');
    Http::assertNothingSent();
});

it('does not grant permissions to a stranger or read-only collaborator', function (bool $collaborator) {
    $stranger = $this->createUser();
    if ($collaborator) {
        $stranger->workspaces()->attach($this->workspace, ['role' => 'readonly']);
    }
    $this->actingAs($stranger, 'api');
    $this->postJson(route('open.forms.integrations.create', $this->form), smsIntegrationPayload())->assertForbidden();
    expect(MessagingConsent::count())->toBe(0);
})->with([false, true]);

it('rejects malformed landline missing and excessive fixed recipients', function ($recipients) {
    $this->postJson(route('open.forms.integrations.create', $this->form), smsIntegrationPayload([
        'recipients' => $recipients,
    ]))->assertUnprocessable();
    expect(MessagingConsent::count())->toBe(0);
})->with([
    'missing' => [[]],
    'bad number' => [['not-a-phone']],
    'landline' => [['03-625-7777']],
    'too many' => [array_fill(0, 11, '0522345678')],
]);

it('rejects a customer-controlled SMS sender', function () {
    $this->postJson(route('open.forms.integrations.create', $this->form), smsIntegrationPayload(['from' => 'Customer']))
        ->assertUnprocessable()->assertJsonValidationErrors('data.from');
});

it('requires real configured phone and consent fields without granting respondent permission at save time', function () {
    $this->postJson(route('open.forms.integrations.create', $this->form), smsRespondentPayload(['phone_field_id' => '0522345678']))
        ->assertUnprocessable()->assertJsonValidationErrors('data.phone_field_id');
    $this->postJson(route('open.forms.integrations.create', $this->form), smsRespondentPayload(['phone_field_id' => 'name']))
        ->assertUnprocessable()->assertJsonValidationErrors('data.phone_field_id');
    $this->postJson(route('open.forms.integrations.create', $this->form), smsRespondentPayload(['consent_field_id' => 'other']))
        ->assertUnprocessable()->assertJsonValidationErrors('data.consent_field_id');
    smsCreateIntegration(smsRespondentPayload());
    expect(MessagingConsent::count())->toBe(0);
});

dataset('ineligible sms consent fields', [
    'hidden' => [['hidden' => true]],
    'hidden label' => [['hide_field_name' => true]],
    'prechecked' => [['prefill' => true]],
    'disabled' => [['disabled' => true]],
    'PDF only' => [['pdf_display_mode' => 'pdf_only']],
    'generic agreement' => [['name' => 'I agree']],
    'not an agreement' => [['name' => 'SMS sending status']],
    'disagreement' => [['name' => 'I disagree to SMS']],
    'negative consent' => [['name' => 'I do not consent to SMS']],
    'contracted refusal' => [['name' => "I don't agree to receive SMS"]],
    'withheld permission' => [['name' => 'I do not give permission to send me SMS']],
    'negated receipt' => [['name' => 'I agree not to receive SMS notifications']],
    'Hebrew negative consent' => [['name' => 'אני לא מסכים לקבל SMS']],
    'Hebrew withheld permission' => [['name' => 'אני לא נותן אישור לקבל SMS']],
    'ambiguous question' => [['name' => 'Do you agree to receive SMS?']],
    'withdrawal clause' => [['name' => 'I agree to receive a transactional SMS about this form submission. I withdraw that permission.']],
]);

it('rejects hidden prechecked disabled or non-consent checkbox configuration', function (array $changes) {
    $fields = $this->form->properties;
    $fields[2] = array_merge($fields[2], $changes);
    $this->form->update(['properties' => $fields]);
    $this->postJson(route('open.forms.integrations.create', $this->form), smsRespondentPayload())
        ->assertUnprocessable()->assertJsonValidationErrors('data.consent_field_id');
    expect(MessagingConsent::count())->toBe(0);
    Http::assertNothingSent();
})->with('ineligible sms consent fields');

it('does not grant or send after configured consent becomes a refusal or an invisible field', function (array $changes) {
    $integration = smsCreateIntegration(smsRespondentPayload());
    $fields = $this->form->properties;
    $fields[2] = array_merge($fields[2], $changes);
    $this->form->update(['properties' => $fields]);

    expect(fn () => app(SmsIntegrationSettings::class)->assertCanActivate($integration->fresh()))
        ->toThrow(\Illuminate\Validation\ValidationException::class);
    smsRun($integration, smsSubmission(['consent' => true]));

    expect(MessagingConsent::count())->toBe(0)
        ->and(MessagingDelivery::count())->toBe(0)
        ->and($integration->events()->first()->data->reason)->toBe('sms_configuration_invalid');
    Http::assertNothingSent();
})->with('ineligible sms consent fields');

it('accepts both approved declarations without relying on keyword co-occurrence', function () {
    $labels = json_decode(file_get_contents(resource_path('data/forms/sms-consent-labels.json')), true, flags: JSON_THROW_ON_ERROR);
    foreach ($labels as $label) {
        $fields = $this->form->properties;
        $fields[2]['name'] = $label;
        $fields[2]['pdf_display_mode'] = 'form_only';
        $this->form->update(['properties' => $fields]);
        smsRun(smsCreateIntegration(smsRespondentPayload()), smsSubmission());
    }
    Http::assertSentCount(2);
});

it('does not turn imported prefills into SMS consent', function ($value) {
    expect(FormPrefillSanitizer::clean($this->form, ['consent' => $value, 'other' => true]))
        ->toBe(['other' => true]);
    expect(FormPrefillSanitizer::unusableKeys($this->form, ['consent' => $value]))
        ->toBe(['consent']);
    expect(FormPrefillSanitizer::clean($this->form, ['consent' => false]))->toBe(['consent' => false]);
    expect(MessagingConsent::count())->toBe(0);
})->with([true, 1, '1', 'true']);

it('sends to fixed unique recipients using the shared sender and charges once per recipient', function () {
    $integration = smsCreateIntegration(smsIntegrationPayload(['recipients' => ['0522345678', '+972522345678', '0542345678']]));
    smsRun($integration, smsSubmission());
    Http::assertSentCount(2);
    Http::assertSent(fn ($request) => $request['from'] === '0533531067' && $request['list'] === '0522345678');
    expect(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(2)
        ->and(MessagingDelivery::count())->toBe(2)
        ->and(MessagingDelivery::first()->purpose)->toBe('form_notification')
        ->and(MessagingDelivery::first()->status)->toBe('accepted')
        ->and($integration->events()->first()->status)->toBe('accepted');
    Mail::assertNothingSent();
    Notification::assertNothingSent();
});

it('requires an affirmative value on this response even after an earlier grant', function ($value) {
    $integration = smsCreateIntegration(smsRespondentPayload());
    app(RecipientConsent::class)->grant($this->workspace->id, PhoneNumber::parse('0522345678'), 'sms', 'Earlier permission');
    smsRun($integration, smsSubmission(['consent' => $value]));
    Http::assertNothingSent();
    expect($integration->events()->first()->status)->toBe('skipped')
        ->and($integration->events()->first()->data->reason)->toBe('sms_consent_missing')
        ->and(MessagingConsent::first()->source)->toBe('Earlier permission');
})->with([false, null, 'false', 'yes', 0, [['unexpected' => true]]]);

it('grants respondent permission for a real affirmative completed response', function ($value) {
    $integration = smsCreateIntegration(smsRespondentPayload());
    smsRun($integration, smsSubmission(['consent' => $value]));
    Http::assertSentCount(1);
    expect(MessagingConsent::first()->source)->toContain('sms-submission:form:')
        ->and(MessagingConsent::first()->recipient_hash)->toBe(RecipientConsent::fingerprint(PhoneNumber::parse('0522345678')));
})->with([true, 1, '1']);

it('skips a missing consent answer and never accepts an arbitrary event destination', function () {
    $integration = smsCreateIntegration(smsRespondentPayload());
    $submission = smsSubmission();
    $data = $submission->data;
    unset($data['consent']);
    $submission->update(['data' => $data]);
    smsRun($integration, $submission, ['phone' => '0542345678', 'consent' => true, 'submission_id' => $submission->id]);
    expect(MessagingConsent::count())->toBe(0);
    Http::assertNothingSent();
});

it('skips malformed absent landline or changed respondent destinations', function ($phone) {
    $integration = smsCreateIntegration(smsRespondentPayload());
    smsRun($integration, smsSubmission(['phone' => $phone]));
    expect($integration->events()->first()->data->reason)->toBe('sms_invalid_phone')
        ->and(MessagingConsent::count())->toBe(0);
    Http::assertNothingSent();
})->with([null, '', 'not-a-phone', '03-625-7777', [['phone' => '0522345678']]]);

it('rejects a different event phone even when both event and persisted consent are affirmative', function () {
    $integration = smsCreateIntegration(smsRespondentPayload());
    $submission = smsSubmission();
    smsRun($integration, $submission, [...$submission->data, 'phone' => '0542345678', 'submission_id' => $submission->id]);
    expect($integration->events()->first()->data->reason)->toBe('sms_invalid_phone')
        ->and(MessagingConsent::count())->toBe(0);
    Http::assertNothingSent();
});

it('respects field visibility logic for submitted consent', function () {
    $fields = $this->form->properties;
    $fields[2]['logic'] = [
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [['identifier' => 'other', 'value' => ['operator' => 'is_checked', 'property_meta' => ['id' => 'other', 'type' => 'checkbox']]]],
        ],
        'actions' => ['hide-block'],
    ];
    $this->form->update(['properties' => $fields]);
    $integration = smsCreateIntegration(smsRespondentPayload());
    smsRun($integration, smsSubmission(['other' => true]));
    expect($integration->events()->first()->data->reason)->toBe('sms_consent_missing');
    Http::assertNothingSent();
});

it('never restores a global opt-out through either recipient mode', function (string $mode) {
    $phone = PhoneNumber::parse('0522345678');
    app(RecipientConsent::class)->recordOptOutHash(RecipientConsent::fingerprint($phone), 'sms', CarbonImmutable::now());
    $integration = smsCreateIntegration($mode === 'fixed' ? smsIntegrationPayload() : smsRespondentPayload());
    smsRun($integration, smsSubmission());
    expect($integration->events()->first()->data->reason)->toBe('sms_opted_out')
        ->and(MessagingSuppression::first()->cleared_at)->toBeNull();
    Http::assertNothingSent();
})->with(['fixed', 'respondent']);

it('does not regrant revoked fixed-recipient permission during execution', function () {
    $integration = smsCreateIntegration();
    app(RecipientConsent::class)->revoke($this->workspace->id, PhoneNumber::parse('0522345678'), 'sms');
    smsRun($integration, smsSubmission());
    expect(MessagingConsent::first()->revoked_at)->not->toBeNull()
        ->and($integration->events()->first()->status)->toBe('skipped');
    Http::assertNothingSent();
});

it('honors an operator-disabled rollout without granting respondent permission or sending', function () {
    $integration = smsCreateIntegration(smsRespondentPayload());
    config(['messaging.channels.sms.all_workspaces' => false]);
    smsRun($integration, smsSubmission());
    expect($integration->events()->first()->data->reason)->toBe('sms_unavailable')
        ->and(MessagingConsent::count())->toBe(0);
    Http::assertNothingSent();
});

it('honors integration conditions and active state', function () {
    $payload = smsIntegrationPayload();
    $payload['logic'] = [
        'operatorIdentifier' => 'and',
        'children' => [['identifier' => 'other', 'value' => ['operator' => 'is_checked', 'property_meta' => ['id' => 'other', 'type' => 'checkbox']]]],
    ];
    $integration = smsCreateIntegration($payload);
    smsRun($integration, smsSubmission(['other' => false]));
    expect($integration->events()->first()->data->reason)->toBe('conditions_not_met');
    $integration->update(['status' => 'inactive']);
    smsRun($integration, smsSubmission(['other' => true]));
    Http::assertNothingSent();
});

it('does not run on a partial foreign or missing submission', function () {
    $integration = smsCreateIntegration();
    smsRun($integration, smsSubmission([], 'partial'));
    smsRun($integration, smsSubmission(), ['submission_id' => PHP_INT_MAX]);
    $other = $this->createForm($this->owner, $this->workspace);
    $foreign = $other->submissions()->create(['data' => [], 'status' => 'completed']);
    smsRun($integration, $foreign);
    expect(FormSmsNotificationRun::count())->toBe(0);
    Http::assertNothingSent();
});

it('requires a fresh authorized save after duplicating even within the same workspace', function () {
    $source = smsCreateIntegration();
    $copy = $this->createForm($this->owner, $this->workspace, ['properties' => $this->form->properties]);
    app(FormIntegrationDuplicator::class)->duplicate($this->form, $copy);
    $integration = $copy->integrations()->first();
    expect($integration->status)->toBe('inactive')->and((array) $integration->data)->not->toHaveKey('permission');
    $this->putJson(route('open.forms.integrations.status', [$copy, $integration->id]), ['status' => 'active'])
        ->assertUnprocessable();
    expect($source->fresh()->status)->toBe('active')->and(MessagingConsent::count())->toBe(1);

    $this->putJson(route('open.forms.integrations.update', [$copy, $integration->id]), smsIntegrationPayload())
        ->assertSuccessful();
    DB::transaction(fn () => StoreFormSubmissionJob::dispatchSync($copy, ['name' => 'Dana']));
    Http::assertSentCount(1);
    expect($integration->fresh()->events()->first()->status)->toBe('accepted');
});

it('does not carry permissions into another workspace or infer them from raw configuration', function () {
    smsCreateIntegration();
    $otherWorkspace = $this->createUserWorkspace($this->owner);
    $otherForm = $this->createForm($this->owner, $otherWorkspace);
    app(FormIntegrationDuplicator::class)->duplicate($this->form, $otherForm);
    expect(MessagingConsent::where('workspace_id', $otherWorkspace->id)->count())->toBe(0);
    $raw = $this->form->integrations()->create([...smsIntegrationPayload(), 'logic' => []]);
    smsRun($raw, smsSubmission());
    expect($raw->events()->first()->data->reason)->toBe('sms_permission_required');
    Http::assertNothingSent();
});

it('respects monthly and hourly caps without cross-channel fallback', function (string $cap) {
    config([$cap === 'monthly' ? 'plans.tiers.lite.limits.messaging_credits_per_month' : 'messaging.abuse.max_messages_per_workspace_per_hour' => 1]);
    $integration = smsCreateIntegration(smsIntegrationPayload(['recipients' => ['0522345678', '0542345678']]));
    smsRun($integration, smsSubmission());
    Http::assertSentCount(1);
    $event = $integration->events()->first();
    expect($event->status)->toBe('error')
        ->and($event->data->accepted_count)->toBe(1)
        ->and($event->data->recipients[1]->reason)->toBe($cap === 'monthly' ? 'sms_quota_exceeded' : 'sms_rate_limited')
        ->and(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(1);
    Mail::assertNothingSent();
    Notification::assertNothingSent();
})->with(['monthly', 'hourly']);

it('records definitive failures and refunds only their credit', function () {
    smsFakeProvider(['status' => 0, 'message' => 'REJECTED']);
    $integration = smsCreateIntegration();
    $submission = smsSubmission();
    smsRun($integration, $submission);
    smsRun($integration, $submission);
    expect($integration->events()->first()->status)->toBe('error')
        ->and(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(0)
        ->and(MessagingDelivery::first()->status)->toBe('failed');
    Http::assertSentCount(1);
    Mail::assertNothingSent();
});

it('records ambiguous outcomes and never retries or refunds them', function () {
    smsFakeProvider(['unexpected' => 'response']);
    $integration = smsCreateIntegration();
    $submission = smsSubmission();
    smsRun($integration, $submission);
    smsRun($integration, $submission);
    expect($integration->events()->first()->status)->toBe('unknown')
        ->and(PlanPolicy::messagingCreditsUsed($this->workspace))->toBe(1)
        ->and(MessagingDelivery::first()->status)->toBe('unknown');
    Http::assertSentCount(1);
    Mail::assertNothingSent();
});

it('durably deduplicates repeated events including after history cleanup and settings changes', function () {
    $integration = smsCreateIntegration();
    $submission = smsSubmission();
    smsRun($integration, $submission);
    $integration->events()->delete();
    $this->putJson(route('open.forms.integrations.update', [$this->form, $integration->id]), smsIntegrationPayload([
        'recipients' => ['0542345678'],
    ]))->assertSuccessful();
    smsRun($integration->fresh(), $submission);
    Http::assertSentCount(1);
    expect(FormSmsNotificationRun::count())->toBe(1)->and(MessagingDelivery::count())->toBe(1);
});

it('does not reclaim an interrupted run with an unknown outcome', function () {
    $integration = smsCreateIntegration();
    $submission = smsSubmission();
    FormSmsNotificationRun::create([
        'workspace_id' => $this->workspace->id, 'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id, 'status' => 'unknown',
    ]);
    smsRun($integration, $submission);
    Http::assertNothingSent();
});

it('sends only after commit and never after a business transaction rolls back', function () {
    $integration = smsCreateIntegration();
    $submission = smsSubmission();
    DB::beginTransaction();
    NotifyFormSubmission::getIntegrationHandler(
        new FormSubmitted($this->form, [...$submission->data, 'submission_id' => $submission->id]),
        $integration,
    )->run();
    Http::assertNothingSent();
    expect(FormSmsNotificationRun::count())->toBe(0);
    DB::rollBack();
    DB::transaction(fn () => null);
    Http::assertNothingSent();
    smsRun($integration, $submission);
    Http::assertSentCount(1);
});

it('uses the real completed submission pipeline without sending an extra email', function () {
    smsCreateIntegration(smsRespondentPayload());
    DB::transaction(fn () => StoreFormSubmissionJob::dispatchSync($this->form, ['name' => 'Dana', 'phone' => '+972522345678', 'consent' => false]));
    DB::transaction(fn () => StoreFormSubmissionJob::dispatchSync($this->form, ['name' => 'Dana', 'phone' => '+972522345678', 'consent' => true]));
    Http::assertSentCount(1);
    expect(FormSmsNotificationRun::count())->toBe(2);
    Mail::assertNothingSent();
});

it('continues the configured email integration independently of SMS failure and replay', function () {
    $sms = smsCreateIntegration();
    smsFakeProvider(['status' => 0, 'message' => 'REJECTED']);
    $this->postJson(route('open.forms.integrations.create', $this->form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => $this->owner->email,
            'sender_name' => 'Formy',
            'subject' => 'New response',
            'email_content' => 'A response was received.',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();
    DB::transaction(fn () => StoreFormSubmissionJob::dispatchSync($this->form, ['name' => 'Dana']));
    Notification::assertSentOnDemand(FormEmailNotification::class);
    Notification::assertCount(1);
    expect($sms->events()->first()->status)->toBe('error');
    $submission = $this->form->submissions()->first();
    DB::transaction(fn () => app(NotifyFormSubmission::class)->handle(new FormSubmitted(
        $this->form->fresh(),
        [...$submission->data, 'submission_id' => $submission->id],
    )));
    Http::assertSentCount(1);
    expect(FormSmsNotificationRun::count())->toBe(1);
});

it('exposes safe honest SMS outcomes in the existing event-history API', function (string $status) {
    smsFakeProvider(match ($status) {
        'error' => ['status' => 0, 'message' => 'REJECTED'],
        'unknown' => ['unexpected' => 'response'],
        default => null,
    });
    $integration = smsCreateIntegration(smsIntegrationPayload(['message' => 'Private code 987654 https://example.test/?token=secret']));
    smsRun($integration, smsSubmission());
    $response = $this->getJson(route('open.forms.integrations.events', [$this->form, $integration->id]))
        ->assertSuccessful()
        ->assertJsonPath('0.status', $status)
        ->assertJsonPath('0.data.recipient_count', 1)
        ->assertJsonPath('0.data.recipients.0.status', $status);
    expect($response->getContent())->not->toContain('0522345678', '+972522345678', '987654', 'token=secret');
})->with(['accepted', 'error', 'unknown']);

it('preserves plain text field mentions and rejects a final message over 1000 UTF8 characters', function () {
    $message = 'Hello <span mention="true" mention-field-id="name">Name</span>: https://example.test/receipt?code=123456&amp;ref=abc';
    $integration = smsCreateIntegration(smsIntegrationPayload(['message' => $message]));
    smsRun($integration, smsSubmission(['name' => 'Dana']));
    Http::assertSent(fn ($request) => $request['msg'] === 'Hello Dana: https://example.test/receipt?code=123456&ref=abc');
    smsRun($integration, smsSubmission(['name' => str_repeat('א', 1001)]));
    Http::assertSentCount(1);
    expect($integration->events()->latest('id')->first()->status)->toBe('error')
        ->and($integration->events()->latest('id')->first()->data->reason)->toBe('sms_message_invalid');
});

it('accepts exactly 1000 Unicode characters and rejects 1001 on save', function () {
    $integration = smsCreateIntegration(smsIntegrationPayload(['message' => str_repeat('א', 1000)]));
    smsRun($integration, smsSubmission());
    Http::assertSent(fn ($request) => mb_strlen($request['msg'], 'UTF-8') === 1000);
    $this->postJson(route('open.forms.integrations.create', $this->form), smsIntegrationPayload(['message' => str_repeat('א', 1001)]))
        ->assertUnprocessable()->assertJsonValidationErrors('data.message');
});

it('does not persist SMS bodies numbers codes links or exception text in diagnostics', function () {
    $sensitive = 'Code 789012 https://example.test/private?token=secret-fixture';
    $integration = smsCreateIntegration(smsIntegrationPayload(['message' => $sensitive]));
    Http::swap(new Factory());
    Http::preventStrayRequests();
    Http::fake(fn () => throw new RuntimeException($sensitive . ' 0522345678'));
    Log::spy();
    smsRun($integration, smsSubmission());
    $diagnostics = FormIntegrationsEvent::all()->toJson() . FormSmsNotificationRun::all()->toJson() . MessagingDelivery::all()->toJson();
    expect($diagnostics)->not->toContain('789012', 'secret-fixture', '0522345678', '+972522345678')
        ->and($integration->events()->first()->status)->toBe('unknown');
    Log::shouldHaveReceived('error')->with('Integration failed', Mockery::on(
        fn ($context) => $context['reason'] === 'sms_integration_exception' && ! str_contains(json_encode($context), 'secret-fixture')
    ))->once();
});

it('admits notification purpose on SMS only without expanding WhatsApp purposes', function () {
    $phone = PhoneNumber::parse('0522345678');
    $message = new OutboundMessage(to: $phone, channel: 'whatsapp', body: 'Notification', purpose: OutboundMessage::PURPOSE_FORM_NOTIFICATION);
    expect(fn () => app(DeliveryLedger::class)->begin($message, 'micropay', $this->workspace->id))
        ->toThrow(InvalidArgumentException::class);
});
