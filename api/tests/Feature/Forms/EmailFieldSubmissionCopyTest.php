<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Notifications\Forms\FormEmailNotification;
use App\Service\Forms\EmailFieldSubmissionCopyService;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;

beforeEach(function () {
    config([
        'app.self_hosted' => true,
        'formy.managed_mail_transport' => true,
    ]);
});

function submissionCopyEmailField(bool $required = true, string $name = 'Recipient email'): array
{
    return [
        'id' => 'recipient_email',
        'name' => $name,
        'type' => 'email',
        'required' => $required,
    ];
}

function submissionCopyMention(string $name = 'Recipient email'): string
{
    return '<span mention="true" mention-field-id="recipient_email" mention-field-name="' . $name
        . '" mention-fallback="" contenteditable="false" class="mention-item">' . $name . '</span>';
}

function createSubmissionCopyForm(object $test, string $tier = 'basic', bool $required = true): Form
{
    $user = $tier === 'free'
        ? $test->actingAsUser()
        : $test->actingAsTierUser($tier);
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'title' => 'Service report',
        'properties' => [submissionCopyEmailField($required)],
    ]);
}

it('enables one managed submission-copy integration idempotently', function () {
    $form = createSubmissionCopyForm($this);

    $firstResponse = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'managed')
        ->assertJsonPath('submission_copy.enabled', true)
        ->assertJsonPath('submission_copy.field_required', true);

    $secondResponse = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();

    expect($secondResponse->json('submission_copy.integration_id'))
        ->toBe($firstResponse->json('submission_copy.integration_id'));
    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(1);

    $integration = FormIntegration::where('form_id', $form->id)->firstOrFail();
    expect($integration->data->purpose)->toBe(EmailFieldSubmissionCopyService::PURPOSE)
        ->and($integration->data->recipient_field_id)->toBe('recipient_email')
        ->and($integration->data->send_to)->toContain('mention-field-id="recipient_email"')
        // The stored default is written in the locale the mail is rendered in,
        // not in whatever locale the owner happened to be browsing.
        ->and($integration->data->subject)->toBe(trans(
            'messages.notifications.submission_copy',
            ['form' => 'Service report'],
            config('formy.mail_locale')
        ))
        ->and($integration->data->email_content)->toContain('Service report');

    // A workspace the owner actually named is a better From than the product
    // name, so it is kept. The generic auto-provisioned label is not - see
    // "never uses an auto-provisioned workspace label as the sender name".
    expect($integration->data->sender_name)->toBe($form->workspace->name);

    // Enabling a *respondent* copy must not silently start attaching PDFs to
    // the owner's own notification email.
    expect($form->fresh()->pdf_settings)->toMatchArray([
        'enabled' => true,
        'attach_to_owner_email' => false,
        'attach_to_respondent_email' => true,
    ]);
});

it('rejects enabling field-recipient delivery on the Free plan', function () {
    $form = createSubmissionCopyForm($this, 'free');

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertForbidden()
        ->assertJsonPath('type', 'plan_limit')
        ->assertJsonPath('code', 'email_recipients')
        ->assertJsonPath('target_plan', 'lite');

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('rejects missing and non-email fields', function () {
    $form = createSubmissionCopyForm($this);
    $form->update([
        'properties' => array_merge($form->properties, [[
            'id' => 'plain_text',
            'name' => 'Plain text',
            'type' => 'text',
            'required' => false,
        ]]),
    ]);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'missing_field']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertUnprocessable()
        ->assertJsonValidationErrors(['field_id']);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'plain_text']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertUnprocessable()
        ->assertJsonValidationErrors(['field_id']);

    $this->getJson(
        route('open.forms.submission-copy.show', [$form, 'plain_text'])
    )->assertUnprocessable()
        ->assertJsonValidationErrors(['field_id']);
});

it('reports an unsaved client field as available but not yet persisted', function () {
    $form = createSubmissionCopyForm($this);

    $this->getJson(
        route('open.forms.submission-copy.show', [$form, 'new_email_field'])
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'off')
        ->assertJsonPath('submission_copy.enabled', false)
        ->assertJsonPath('submission_copy.field_persisted', false)
        ->assertJsonPath('submission_copy.can_enable', true);
});

it('uses an existing custom integration without creating a duplicate', function () {
    $form = createSubmissionCopyForm($this);
    $customIntegration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => [
            'send_to' => '<span mention="true" mention-field-id="recipient_email" mention-field-name="Recipient email" mention-fallback=""></span>',
            'sender_name' => 'Custom sender',
            'subject' => 'Custom subject',
            'email_content' => 'Custom body',
            'include_submission_data' => true,
        ],
    ]);

    $this->getJson(
        route('open.forms.submission-copy.show', [$form, 'recipient_email'])
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'custom')
        ->assertJsonPath('submission_copy.enabled', false)
        ->assertJsonPath('submission_copy.integration_id', $customIntegration->id);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'custom')
        ->assertJsonPath('submission_copy.enabled', true)
        ->assertJsonPath('submission_copy.integration_id', $customIntegration->id);

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(1);
    $customIntegration->refresh();
    expect($customIntegration->data->subject)->toBe('Custom subject')
        ->and($customIntegration->data->purpose ?? null)->toBeNull();
});

it('supports independent managed deliveries for multiple email fields', function () {
    $form = createSubmissionCopyForm($this);
    $form->update([
        'properties' => array_merge($form->properties, [[
            'id' => 'secondary_email',
            'name' => 'Secondary recipient',
            'type' => 'email',
            'required' => true,
        ]]),
    ]);

    foreach (['recipient_email', 'secondary_email'] as $fieldId) {
        $this->putJson(
            route('open.forms.submission-copy.update', [$form, $fieldId]),
            ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
        )->assertSuccessful()
            ->assertJsonPath('submission_copy.state', 'managed');
    }

    $integrations = FormIntegration::where('form_id', $form->id)
        ->where('integration_id', 'email')
        ->get();

    expect($integrations)->toHaveCount(2);
    expect($integrations->pluck('data.recipient_field_id')->sort()->values()->all())
        ->toBe(['recipient_email', 'secondary_email']);
});

it('disables only the managed integration and preserves other PDF channels', function () {
    $form = createSubmissionCopyForm($this);
    $enableResponse = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();
    $managedIntegrationId = $enableResponse->json('submission_copy.integration_id');

    $form->refresh()->update([
        'pdf_settings' => array_merge($form->fresh()->pdf_settings, [
            'show_on_thank_you' => true,
        ]),
    ]);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => false]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'off')
        ->assertJsonPath('submission_copy.enabled', false);

    expect(FormIntegration::find($managedIntegrationId))->toBeNull()
        ->and(FormIntegration::withTrashed()->findOrFail($managedIntegrationId)->trashed())->toBeTrue();
    expect($form->fresh()->pdf_settings)->toMatchArray([
        'enabled' => true,
        'attach_to_owner_email' => false,
        'attach_to_respondent_email' => false,
        'show_on_thank_you' => true,
    ]);
});

it('cleans up shortcut PDF settings when its integration is deleted from the integrations page', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->deleteJson(
        route('open.forms.integrations.destroy', [$form, $integrationId]),
        ['expected_revision' => $form->fresh()->definition_revision]
    )->assertSuccessful();

    expect(FormIntegration::find($integrationId))->toBeNull();
    expect($form->fresh()->pdf_settings)->toMatchArray([
        'enabled' => false,
        'attach_to_owner_email' => false,
        'attach_to_respondent_email' => false,
    ]);
});

it('reconciles a renamed field and disables delivery when its type changes', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $renamePayload = (new FormResource($form->fresh()))->toArray(request());
    $renamePayload['properties'][0]['name'] = 'Report recipient';
    $this->putJson(route('open.forms.update', $form), $renamePayload, ['If-Match' => $renamePayload['etag']])->assertSuccessful();

    $integration = FormIntegration::findOrFail($integrationId);
    expect($integration->data->send_to)->toContain('mention-field-name="Report recipient"')
        ->and($integration->data->send_to)->toContain('>Report recipient</span>');

    $typeChangePayload = (new FormResource($form->fresh()))->toArray(request());
    $typeChangePayload['properties'][0]['type'] = 'text';
    $this->putJson(route('open.forms.update', $form), $typeChangePayload, ['If-Match' => $typeChangePayload['etag']])->assertSuccessful();

    expect(FormIntegration::find($integrationId))->toBeNull()
        ->and(FormIntegration::withTrashed()->findOrFail($integrationId)->trashed())->toBeTrue();
});

it('keeps the notification alive for its other recipients when the linked field is deleted', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => submissionCopyMention() . '<br>office@arbel.example',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Custom subject',
            'email_content' => 'Custom body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    // Deleting the field used to delete the whole notification, silently
    // stopping mail to office@arbel.example along with it.
    $payload = (new FormResource($form->fresh()))->toArray(request());
    $payload['properties'] = [[
        'id' => 'notes',
        'name' => 'Notes',
        'type' => 'text',
        'required' => false,
    ]];
    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])->assertSuccessful();

    $integration = FormIntegration::findOrFail($integrationId);

    expect($integration->trashed())->toBeFalse()
        ->and($integration->data->send_to)->toBe('office@arbel.example')
        ->and($integration->data->purpose ?? null)->toBeNull()
        ->and($integration->data->recipient_field_id ?? null)->toBeNull()
        ->and($integration->data->subject)->toBe('Custom subject');
});

it('stops sending to the field without deleting the recipients added next to it', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => submissionCopyMention() . '<br>office@arbel.example',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Custom subject',
            'email_content' => 'Custom body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => false]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'off');

    $integration = FormIntegration::findOrFail($integrationId);

    expect($integration->trashed())->toBeFalse()
        ->and($integration->data->send_to)->toBe('office@arbel.example')
        ->and($integration->data->purpose ?? null)->toBeNull();
});

it('deletes the notification on disable when the field was its only recipient', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => false]
    )->assertSuccessful();

    expect(FormIntegration::find($integrationId))->toBeNull();
});

it('keeps managed recipient metadata server-owned during generic integration updates', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'inactive',
        'logic' => ['conditions' => []],
        'data' => [
            'send_to' => submissionCopyMention() . '<br>ops@example.com',
            'purpose' => 'forged',
            'recipient_field_id' => 'other_field',
            'sender_name' => 'Edited sender',
            'subject' => 'Edited subject',
            'email_content' => 'Edited body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $integration = FormIntegration::findOrFail($integrationId);
    // The pause toggle and the logic conditions belong to the owner; only the
    // link metadata is protected.
    expect($integration->status)->toBe(FormIntegration::STATUS_INACTIVE)
        ->and((array) $integration->logic)->toBe(['conditions' => []])
        ->and($integration->data->purpose)->toBe(EmailFieldSubmissionCopyService::PURPOSE)
        ->and($integration->data->recipient_field_id)->toBe('recipient_email')
        ->and($integration->data->send_to)->toContain('mention-field-id="recipient_email"')
        ->and($integration->data->send_to)->toContain('ops@example.com')
        ->and($integration->data->subject)->toBe('Edited subject');
});

it('lets owners add recipients next to the linked email field', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'logic' => null,
        'data' => [
            'send_to' => 'ops@example.com<br>' . submissionCopyMention(),
            'sender_name' => 'Sender',
            'subject' => 'Subject',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $this->getJson(route('open.forms.submission-copy.show', [$form, 'recipient_email']))
        ->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'managed');

    Notification::fake();
    $form->refresh();
    $this->postJson(route('forms.answer', $form->slug), [
        'recipient_email' => 'filler@example.com', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    Notification::assertSentTo(
        new AnonymousNotifiable(),
        FormEmailNotification::class,
        fn ($notification, $channels, $notifiable): bool => $notifiable->routes['mail'] === 'filler@example.com'
    );
    Notification::assertSentTo(
        new AnonymousNotifiable(),
        FormEmailNotification::class,
        fn ($notification, $channels, $notifiable): bool => $notifiable->routes['mail'] === 'ops@example.com'
    );
    Notification::assertSentTimes(FormEmailNotification::class, 2);
});

it('keeps the extra recipients when the linked field is renamed', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'logic' => null,
        'data' => [
            'send_to' => submissionCopyMention() . '<br>ops@example.com',
            'sender_name' => 'Sender',
            'subject' => 'Subject',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $renamePayload = (new FormResource($form->fresh()))->toArray(request());
    $renamePayload['properties'][0]['name'] = 'Report recipient';
    $this->putJson(route('open.forms.update', $form), $renamePayload, ['If-Match' => $renamePayload['etag']])->assertSuccessful();

    $integration = FormIntegration::findOrFail($integrationId);
    expect($integration->data->send_to)->toContain('mention-field-name="Report recipient"')
        ->and($integration->data->send_to)->toContain('ops@example.com');
});

it('unlinks the integration when the field mention is removed from the recipients', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'logic' => null,
        'data' => [
            'send_to' => 'ops@example.com',
            'sender_name' => 'Sender',
            'subject' => 'Subject',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $integration = FormIntegration::findOrFail($integrationId);
    expect($integration->data->purpose ?? null)->toBeNull()
        ->and($integration->data->recipient_field_id ?? null)->toBeNull()
        ->and($integration->data->send_to)->toBe('ops@example.com');

    $this->getJson(route('open.forms.submission-copy.show', [$form, 'recipient_email']))
        ->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'off');
});

it('strips forged managed metadata from manually created integrations', function () {
    $form = createSubmissionCopyForm($this);

    $response = $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'logic' => null,
        'data' => [
            'send_to' => 'fixed@example.com',
            'purpose' => EmailFieldSubmissionCopyService::PURPOSE,
            'recipient_field_id' => 'recipient_email',
            'sender_name' => 'Manual sender',
            'subject' => 'Manual subject',
            'email_content' => 'Manual body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $integration = FormIntegration::findOrFail($response->json('form_integration.id'));
    expect($integration->data->purpose ?? null)->toBeNull()
        ->and($integration->data->recipient_field_id ?? null)->toBeNull();
});

it('resolves the current field value independently for every submission', function () {
    $form = createSubmissionCopyForm($this);
    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();
    Notification::fake();
    $form->refresh();

    $this->postJson(route('forms.answer', $form->slug), [
        'recipient_email' => 'first@example.com', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $this->postJson(route('forms.answer', $form->slug), [
        'recipient_email' => 'second@example.com', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    Notification::assertSentTo(
        new AnonymousNotifiable(),
        FormEmailNotification::class,
        fn ($notification, $channels, $notifiable): bool => $notifiable->routes['mail'] === 'first@example.com'
    );
    Notification::assertSentTo(
        new AnonymousNotifiable(),
        FormEmailNotification::class,
        fn ($notification, $channels, $notifiable): bool => $notifiable->routes['mail'] === 'second@example.com'
    );
    Notification::assertSentTimes(FormEmailNotification::class, 2);
});

it('records a blank optional recipient as not sent rather than as a success', function () {
    $form = createSubmissionCopyForm($this, 'basic', false);
    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();
    Notification::fake();
    $form->refresh();

    $this->postJson(route('forms.answer', $form->slug), [
        'recipient_email' => '', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    Notification::assertNotSentTo(
        new AnonymousNotifiable(),
        FormEmailNotification::class
    );
    $integration = FormIntegration::where('form_id', $form->id)->firstOrFail();
    // A green "success" for a delivery that never happened is what makes "no
    // email arrived" impossible to diagnose.
    expect($integration->events()->count())->toBe(1)
        ->and($integration->events()->first()->status)
        ->toBe(FormIntegrationsEvent::STATUS_SKIPPED)
        ->and($integration->events()->first()->data->reason)
        ->toBe('no_valid_recipients');
});

it('lets owners pause the field-linked notification without unlinking it', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'inactive',
        'logic' => null,
        'data' => [
            'send_to' => submissionCopyMention(),
            'sender_name' => 'Sender',
            'subject' => 'Subject',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $integration = FormIntegration::findOrFail($integrationId);
    expect($integration->status)->toBe(FormIntegration::STATUS_INACTIVE)
        ->and($integration->data->purpose)->toBe(EmailFieldSubmissionCopyService::PURPOSE);

    $this->getJson(route('open.forms.submission-copy.show', [$form, 'recipient_email']))
        ->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'managed')
        ->assertJsonPath('submission_copy.paused', true)
        ->assertJsonPath('submission_copy.enabled', false)
        ->assertJsonPath('submission_copy.integration_id', $integrationId);

    Notification::fake();
    $form->refresh();
    $this->postJson(route('forms.answer', $form->slug), [
        'recipient_email' => 'filler@example.com', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    Notification::assertNothingSent();
});

it('keeps reconciling a paused field-linked notification instead of dropping it', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    FormIntegration::findOrFail($integrationId)
        ->update(['status' => FormIntegration::STATUS_INACTIVE]);

    $renamePayload = (new FormResource($form->fresh()))->toArray(request());
    $renamePayload['properties'][0]['name'] = 'Report recipient';
    $this->putJson(route('open.forms.update', $form), $renamePayload, ['If-Match' => $renamePayload['etag']])->assertSuccessful();

    $integration = FormIntegration::findOrFail($integrationId);
    expect($integration->status)->toBe(FormIntegration::STATUS_INACTIVE)
        ->and($integration->data->send_to)->toContain('mention-field-name="Report recipient"');

    // Re-enabling from the field panel reuses the paused integration.
    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.paused', false)
        ->assertJsonPath('submission_copy.integration_id', $integrationId);

    expect(FormIntegration::findOrFail($integrationId)->status)
        ->toBe(FormIntegration::STATUS_ACTIVE)
        ->and(FormIntegration::where('form_id', $form->id)->count())->toBe(1);
});

it('forbids readonly workspace members from configuring submission copies', function () {
    $form = createSubmissionCopyForm($this);
    $viewer = $this->createUser();
    $form->workspace->users()->attach($viewer, ['role' => 'readonly']);
    $this->actingAs($viewer, 'api');

    $this->getJson(route('open.forms.submission-copy.show', [$form, 'recipient_email']))
        ->assertForbidden();
    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertForbidden();
});

it('lists other email notifications the field could be added to', function () {
    $form = createSubmissionCopyForm($this);
    $existing = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => [
            'send_to' => 'office@arbel.example',
            'sender_name' => 'Arbel Systems',
            'subject' => 'New lead',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ]);

    $this->getJson(route('open.forms.submission-copy.show', [$form, 'recipient_email']))
        ->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'off')
        ->assertJsonPath('submission_copy.other_integrations.0.id', $existing->id)
        ->assertJsonPath('submission_copy.other_integrations.0.send_to', 'office@arbel.example')
        ->assertJsonCount(1, 'submission_copy.other_integrations');
});

it('adds the field to an existing notification instead of forking a second one', function () {
    $form = createSubmissionCopyForm($this);
    $existing = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_INACTIVE,
        'logic' => ['conditions' => ['operatorIdentifier' => 'and', 'children' => []], 'actions' => []],
        'data' => [
            'send_to' => 'office@arbel.example',
            'sender_name' => 'Arbel Systems',
            'subject' => 'New lead',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ]);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true, 'integration_id' => $existing->id]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.state', 'custom')
        ->assertJsonPath('submission_copy.integration_id', $existing->id)
        ->assertJsonPath('submission_copy.enabled', true);

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(1);

    $existing->refresh();
    expect($existing->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and($existing->data->send_to)->toContain('office@arbel.example')
        ->and($existing->data->send_to)->toContain('mention-field-id="recipient_email"')
        // The owner's notification stays theirs: not managed, logic intact.
        ->and($existing->data->purpose ?? null)->toBeNull()
        ->and($existing->data->subject)->toBe('New lead')
        ->and((array) $existing->logic)->not->toBe([]);
});

it('replaces a managed notification when the field is added to an existing one', function () {
    $form = createSubmissionCopyForm($this);
    $managedId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $existing = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => [
            'send_to' => 'office@arbel.example',
            'sender_name' => 'Arbel Systems',
            'subject' => 'New lead',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ]);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true, 'integration_id' => $existing->id]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.integration_id', $existing->id);

    expect(FormIntegration::find($managedId))->toBeNull()
        ->and(FormIntegration::findOrFail($existing->id)->data->send_to)
        ->toContain('mention-field-id="recipient_email"');
});

it('rejects attaching the field to a notification that no longer exists', function () {
    $form = createSubmissionCopyForm($this);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true, 'integration_id' => 999999]
    )->assertStatus(422)->assertJsonValidationErrors('integration_id');
});

it('pauses and resumes the linked notification from the field panel', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'paused' => true]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.paused', true)
        ->assertJsonPath('submission_copy.state', 'managed')
        ->assertJsonPath('submission_copy.integration_id', $integrationId);

    expect(FormIntegration::findOrFail($integrationId)->status)
        ->toBe(FormIntegration::STATUS_INACTIVE);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'paused' => false]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.paused', false)
        ->assertJsonPath('submission_copy.enabled', true);

    expect(FormIntegration::findOrFail($integrationId)->status)
        ->toBe(FormIntegration::STATUS_ACTIVE);
});

it('refuses to pause when no notification is linked to the field', function () {
    $form = createSubmissionCopyForm($this);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'paused' => true]
    )->assertStatus(422)->assertJsonValidationErrors('field_id');
});

it('reports the current recipients so the panel can list them', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => submissionCopyMention() . '<br>office@arbel.example',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Custom subject',
            'email_content' => 'Custom body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $sendTo = $this->getJson(route('open.forms.submission-copy.show', [$form, 'recipient_email']))
        ->assertSuccessful()
        ->assertJsonPath('submission_copy.pdf_ready', true)
        ->json('submission_copy.send_to');

    expect($sendTo)->toContain('office@arbel.example')
        ->and($sendTo)->toContain('mention-field-id="recipient_email"');
});

it('keeps logic conditions on a field-linked notification across a form save', function () {
    $form = createSubmissionCopyForm($this);
    $integrationId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $logic = [
        'conditions' => ['operatorIdentifier' => 'and', 'children' => []],
        'actions' => [],
    ];
    $this->putJson(route('open.forms.integrations.update', [$form, $integrationId]), [
        'integration_id' => 'email',
        'status' => 'active',
        'logic' => $logic,
        'data' => [
            'send_to' => submissionCopyMention(),
            'sender_name' => 'Arbel Systems',
            'subject' => 'Custom subject',
            'email_content' => 'Custom body',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    expect(json_decode(json_encode(FormIntegration::findOrFail($integrationId)->logic), true))
        ->toBe($logic);

    // Renaming the field reconciles the mention; the conditions must survive.
    $payload = (new FormResource($form->fresh()))->toArray(request());
    $payload['properties'][0]['name'] = 'Report recipient';
    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])->assertSuccessful();

    $integration = FormIntegration::findOrFail($integrationId);
    expect(json_decode(json_encode($integration->logic), true))->toBe($logic)
        ->and($integration->data->send_to)->toContain('mention-field-name="Report recipient"');
});

it('keeps reporting delivery and offers the off switch when PDF attachment is turned off', function () {
    $form = createSubmissionCopyForm($this);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();

    // The owner turns PDF copies off in form settings while the managed
    // integration keeps delivering.
    $settings = (array) $form->fresh()->pdf_settings;
    $settings['enabled'] = false;
    $form->refresh()->update(['pdf_settings' => $settings]);

    $status = $this->getJson(
        route('open.forms.submission-copy.show', [$form, 'recipient_email'])
    )->assertSuccessful()->json('submission_copy');

    expect($status['state'])->toBe('managed')
        ->and($status['sending'])->toBeTrue()
        ->and($status['pdf_ready'])->toBeFalse()
        ->and($status['enabled'])->toBeFalse()
        ->and($status['integration_id'])->not->toBeNull();
});

it('never rewrites subject and body the owner has edited', function () {
    $form = createSubmissionCopyForm($this);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();

    $integration = FormIntegration::where('form_id', $form->id)->firstOrFail();
    $data = (array) $integration->data;
    $data['subject'] = 'תודה שפנית אלינו';
    $integration->update(['data' => $data]);

    $form->refresh()->update(['title' => 'Annual audit']);
    app(EmailFieldSubmissionCopyService::class)->reconcile($form->fresh());

    $integration->refresh();
    expect($integration->data->subject)->toBe('תודה שפנית אלינו');
});

it('never uses an auto-provisioned workspace label as the sender name', function () {
    config(['app.name' => 'Formy']);

    $form = createSubmissionCopyForm($this);
    // Exactly what EnsureUserHasWorkspace / WorkspaceInviteService seed for a
    // user who signed up without an invite and never renamed anything.
    $form->workspace->update(['name' => 'סביבת העבודה שלי']);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();

    $integration = FormIntegration::where('form_id', $form->id)->firstOrFail();
    expect($integration->data->sender_name)->toBe('Formy')
        ->and($integration->data->sender_name)->not->toBe('סביבת העבודה שלי');
});

it('refreshes untouched subject and body when the form is renamed', function () {
    $form = createSubmissionCopyForm($this);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();

    $integration = FormIntegration::where('form_id', $form->id)->firstOrFail();
    expect($integration->data->subject)->toContain('Service report');

    $form->refresh()->update(['title' => 'Annual audit']);
    app(EmailFieldSubmissionCopyService::class)->reconcile($form->fresh());

    $integration->refresh();
    expect($integration->data->subject)->toContain('Annual audit')
        ->and($integration->data->subject)->not->toContain('Service report')
        ->and($integration->data->email_content)->toContain('Annual audit');
});

it('reports a plan downgrade as paused and still offers the off switch', function () {
    $form = createSubmissionCopyForm($this);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();

    $owner = $form->workspace->users()->first();
    $owner->subscriptions()->delete();
    $owner->flush();
    $form->workspace->flush();

    $status = $this->getJson(
        route('open.forms.submission-copy.show', [$form, 'recipient_email'])
    )->assertSuccessful()->json('submission_copy');

    expect($status['can_enable'])->toBeFalse()
        ->and($status['sending'])->toBeTrue()
        ->and($status['paused_by_plan'])->toBeTrue()
        ->and($status['integration_id'])->not->toBeNull();
});

it('refuses to attach a field to another field\'s managed notification', function () {
    // Attaching to a row the panel never offered used to succeed: it took this
    // field's mention while keeping the other field's link metadata, so neither
    // field's panel could describe or recover it.
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'title' => 'Service report',
        'properties' => [
            submissionCopyEmailField(),
            ['id' => 'second_email', 'name' => 'Manager email', 'type' => 'email', 'required' => true],
        ],
    ]);

    $managedId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'second_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true, 'integration_id' => $managedId]
    )->assertStatus(422)->assertJsonValidationErrors('integration_id');

    $managed = FormIntegration::findOrFail($managedId);

    expect($managed->data->recipient_field_id)->toBe('recipient_email')
        ->and($managed->data->send_to)->not->toContain('mention-field-id="second_email"');
});

it('never offers another field\'s managed notification as an attach candidate', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'title' => 'Service report',
        'properties' => [
            submissionCopyEmailField(),
            ['id' => 'second_email', 'name' => 'Manager email', 'type' => 'email', 'required' => true],
        ],
    ]);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful();

    $this->getJson(route('open.forms.submission-copy.show', [$form, 'second_email']))
        ->assertSuccessful()
        ->assertJsonPath('submission_copy.other_integrations', []);
});

it('pauses a hand-built notification instead of deleting the owner\'s work', function () {
    // Its subject and content are the owner's, and the shortcut did not create
    // it — so "stop sending" must not take it away for good.
    $form = createSubmissionCopyForm($this);
    $handBuilt = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => ['conditions' => []],
        'data' => [
            'send_to' => submissionCopyMention(),
            'sender_name' => 'Arbel Systems',
            'subject' => 'Thanks for your enquiry',
            'email_content' => '<p>A carefully written body</p>',
            'include_submission_data' => true,
        ],
    ]);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => false]
    )->assertSuccessful();

    $handBuilt->refresh();

    expect($handBuilt->trashed())->toBeFalse()
        ->and($handBuilt->status)->toBe(FormIntegration::STATUS_INACTIVE)
        ->and($handBuilt->data->subject)->toBe('Thanks for your enquiry')
        ->and($handBuilt->data->email_content)->toBe('<p>A carefully written body</p>')
        ->and($handBuilt->data->send_to)->toContain('mention-field-id="recipient_email"');
});

it('picks the paused hand-built notification back up when the shortcut is re-enabled', function () {
    $form = createSubmissionCopyForm($this);
    $handBuilt = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => [
            'send_to' => submissionCopyMention(),
            'sender_name' => 'Arbel Systems',
            'subject' => 'Thanks for your enquiry',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ]);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => false]
    )->assertSuccessful();

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.integration_id', $handBuilt->id)
        ->assertJsonPath('submission_copy.state', 'custom');

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(1)
        ->and(FormIntegration::findOrFail($handBuilt->id)->data->subject)
        ->toBe('Thanks for your enquiry');
});

it('keeps extra recipients when a duplicate managed notification is cleaned up', function () {
    $form = createSubmissionCopyForm($this);
    $primaryId = $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()->json('submission_copy.integration_id');

    $duplicate = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_INACTIVE,
        'logic' => [],
        'data' => [
            'purpose' => EmailFieldSubmissionCopyService::PURPOSE,
            'recipient_field_id' => 'recipient_email',
            'send_to' => submissionCopyMention() . '<br>escalations@arbel.example',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Body',
            'include_submission_data' => true,
        ],
    ]);

    $this->putJson(
        route('open.forms.submission-copy.update', [$form, 'recipient_email']),
        ['expected_revision' => $form->fresh()->definition_revision, 'enabled' => true]
    )->assertSuccessful()
        ->assertJsonPath('submission_copy.integration_id', $primaryId);

    $duplicate->refresh();

    expect($duplicate->trashed())->toBeFalse()
        ->and($duplicate->data->send_to)->toContain('escalations@arbel.example')
        ->and($duplicate->data->send_to)->not->toContain('mention-field-id="recipient_email"')
        ->and($duplicate->data->purpose ?? null)->toBeNull();
});
